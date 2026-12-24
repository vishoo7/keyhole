import { create } from 'zustand';
import { toast } from 'sonner';
import { Deriver } from '../lib/derive';
import { NETWORKS, type NetworkId } from '../lib/networks';
import { parseXpub, type ParsedXpub } from '../lib/xpub';
import { addressesMatch, looksLikeAddresses, parseAddresses, type ParsedAddresses } from '../lib/addresses';
import type { Backend } from '../lib/backends/types';
import { EsploraBackend } from '../lib/backends/esplora';
import { ElectrumBackend } from '../lib/backends/electrum';
import { checkServer } from '../lib/backends/check';
import { isAbort } from '../lib/backends/limiter';
import {
  addressBranches,
  branchId,
  newBranch,
  parseTemplate,
  scanBranches,
  type BranchSpec,
  type BranchState,
  type FoundAddress,
} from '../lib/scanner';
import type { ScriptType } from '../lib/scriptTypes';
import { clampGap, useSettings, type Settings } from './settings';

export type Phase = 'idle' | 'connecting' | 'scanning' | 'done' | 'stopped' | 'error';

export interface ScanState {
  phase: Phase;
  error: string | null;
  /** null when pasted addresses are being checked */
  xpub: ParsedXpub | null;
  network: NetworkId;
  backendLabel: string;
  backendKind: Settings['backend'];
  tip: number | null;
  gap: number;
  branches: Record<string, BranchState>;
  branchOrder: string[];
  found: FoundAddress[];
  queries: number;
  /** accumulated scan time across continue runs */
  elapsedMs: number;
  runStartedAt: number | null;
  finishedAt: number | null;
  throttledAt: number | null;
  reportOpen: boolean;
  runs: number;
}

const initial: ScanState = {
  phase: 'idle',
  error: null,
  xpub: null,
  network: 'mainnet',
  backendLabel: '',
  backendKind: 'esplora',
  tip: null,
  gap: 10,
  branches: {},
  branchOrder: [],
  found: [],
  queries: 0,
  elapsedMs: 0,
  runStartedAt: null,
  finishedAt: null,
  throttledAt: null,
  reportOpen: false,
  runs: 0,
};

export const useScan = create<ScanState>()(() => initial);

// ---- controller (module scope, not React state) ----

let abort: AbortController | null = null;
let backend: Backend | null = null;
let deriver: Deriver | null = null;

export function makeBackend(s: Settings, network: NetworkId, onThrottle: () => void): Backend {
  if (s.backend === 'electrum') return new ElectrumBackend(s.electrum[network], s.concurrency);
  return new EsploraBackend(s.esploraUrl[network], s.concurrency, onThrottle);
}

function specsFor(types: ScriptType[], templates: string[]): BranchSpec[] {
  const out: BranchSpec[] = [];
  for (const t of templates) {
    const prefix = parseTemplate(t);
    for (const scriptType of types) out.push({ scriptType, prefix });
  }
  return out;
}

/** Batches the flood of scanner callbacks into ~10 store updates per second. */
function makeFlusher(isCurrent: () => boolean) {
  let foundBuf: FoundAddress[] = [];
  let dirty = new Set<BranchState>();
  let q = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    if (!isCurrent()) return;
    const s = useScan.getState();
    const branches = { ...s.branches };
    for (const b of dirty) branches[b.id] = { ...b };
    useScan.setState({
      branches,
      found: foundBuf.length ? [...s.found, ...foundBuf] : s.found,
      queries: s.queries + q,
    });
    foundBuf = [];
    dirty = new Set();
    q = 0;
  };
  const schedule = () => {
    if (!timer) timer = setTimeout(flush, 100);
  };
  return {
    hooks: {
      onAddress: (a: FoundAddress) => {
        foundBuf.push(a);
        schedule();
      },
      onBranch: (b: BranchState) => {
        dirty.add(b);
        schedule();
      },
      onQuery: () => {
        q++;
        schedule();
      },
    },
    flushNow: () => {
      if (timer) clearTimeout(timer);
      flush();
    },
  };
}

async function run(branchIds: string[]) {
  const st = useScan.getState();
  const settings = useSettings.getState();
  const controller = new AbortController();
  abort = controller;
  const signal = controller.signal;
  // A reset or a newer scan replaces `abort`; from then on this run must not touch the store.
  const isCurrent = () => abort === controller;
  useScan.setState({ phase: 'connecting', error: null, runStartedAt: Date.now(), finishedAt: null, throttledAt: null });

  try {
    backend?.close();
    backend = makeBackend(settings, st.network, () => useScan.setState({ throttledAt: Date.now() }));
    useScan.setState({ backendLabel: backend.label, backendKind: backend.kind });
    const { tip } = await checkServer(backend, st.network, signal);
    if (!isCurrent()) return;
    useScan.setState({ tip, phase: 'scanning', runs: useScan.getState().runs + 1 });

    // live branch objects: the scanner mutates these; the flusher copies them into the store
    const live = branchIds.map((id) => ({ ...useScan.getState().branches[id] }));
    const { hooks, flushNow } = makeFlusher(isCurrent);
    await scanBranches(live, deriver, backend, useScan.getState().gap, hooks, signal);
    flushNow();
    if (!isCurrent()) return;

    const after = useScan.getState();
    const now = Date.now();
    const elapsedMs = after.elapsedMs + (now - (after.runStartedAt ?? now));
    if (signal.aborted) {
      useScan.setState({ phase: 'stopped', elapsedMs, runStartedAt: null, finishedAt: now });
      return;
    }
    const failed = Object.values(after.branches).filter((b) => b.status === 'error');
    useScan.setState({
      phase: 'done',
      elapsedMs,
      runStartedAt: null,
      finishedAt: now,
      reportOpen: true,
      error: failed.length
        ? after.xpub
          ? `${failed.length} path${failed.length > 1 ? 's' : ''} failed: ${failed[0].error}. Continue the scan to retry.`
          : `Some addresses could not be checked: ${failed[0].error}. Continue to retry them.`
        : null,
    });
  } catch (e) {
    if (!isCurrent()) return;
    const now = Date.now();
    const s = useScan.getState();
    const elapsedMs = s.elapsedMs + (now - (s.runStartedAt ?? now));
    if (isAbort(e) || signal.aborted) {
      useScan.setState({ phase: 'stopped', elapsedMs, runStartedAt: null });
      return;
    }
    const msg = e instanceof Error ? e.message : String(e);
    useScan.setState({ phase: 'error', error: msg, elapsedMs, runStartedAt: null });
    toast.error('Scan failed', { description: msg });
  }
}

export interface ValidatedInput {
  xpub: ParsedXpub | null;
  addresses: ParsedAddresses | null;
  error: string | null;
}

/** Reads what was pasted: a key or descriptor, or one or more addresses. */
export function validateInput(input: string): ValidatedInput {
  try {
    return looksLikeAddresses(input)
      ? { xpub: null, addresses: parseAddresses(input), error: null }
      : { xpub: parseXpub(input), addresses: null, error: null };
  } catch (e) {
    return { xpub: null, addresses: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Checks pasted addresses, once each. */
export function startAddressCheck(input: string) {
  const { network } = useSettings.getState();
  const parsed = parseAddresses(input);
  if (!addressesMatch(parsed, NETWORKS[network])) {
    throw new Error(`These addresses are not on ${NETWORKS[network].label}. Switch the network in settings.`);
  }
  abort?.abort();
  deriver = null;
  const list = addressBranches(parsed.addresses);
  const order = list.map((b) => b.id);
  useScan.setState({ ...initial, network, branches: Object.fromEntries(list.map((b) => [b.id, b])), branchOrder: order });
  void run(order);
}

/** Resumes an address check that was stopped or failed; addresses already checked are skipped. */
export function continueAddressCheck() {
  const s = useScan.getState();
  const toRun = s.branchOrder.filter((id) => s.branches[id].status !== 'done');
  if (s.xpub || toRun.length === 0) return;
  useScan.setState({ reportOpen: false });
  void run(toRun);
}

export function startScan(input: string) {
  const settings = useSettings.getState();
  const xpub = parseXpub(input);
  const net = NETWORKS[settings.network];
  if ((xpub.family === 'test') !== net.isTest) {
    throw new Error(
      xpub.family === 'test'
        ? `This is a test-network key (${xpub.prefix}). Switch the network to a testnet in settings.`
        : `This is a mainnet key (${xpub.prefix}). Switch the network to Mainnet in settings.`,
    );
  }
  abort?.abort();
  const ms = xpub.multisig;
  deriver = ms ? new Deriver(ms.cosigners.map((c) => c.hdkey), net.btc, ms) : new Deriver(xpub.hdkey, net.btc);

  // A multisig descriptor fixes the script type. Otherwise put the type the key's prefix points at
  // first so its results show up first.
  const types = ms
    ? [ms.scriptType]
    : [...settings.scriptTypes].sort((a, b) => Number(b === xpub.hint) - Number(a === xpub.hint));
  const branches: Record<string, BranchState> = {};
  const order: string[] = [];
  for (const spec of specsFor(types, settings.paths)) {
    const b = newBranch(spec);
    if (!branches[b.id]) order.push(b.id);
    branches[b.id] = b;
  }
  useScan.setState({
    ...initial,
    xpub,
    network: settings.network,
    gap: clampGap(settings.gap),
    branches,
    branchOrder: order,
  });
  void run(order);
}

export function stopScan() {
  abort?.abort(new DOMException('Stopped', 'AbortError'));
}

export interface ContinueOptions {
  gap: number;
  templates: string[];
  scriptTypes: ScriptType[];
}

/** Raises the gap and/or adds derivation paths, then resumes every branch that isn't finished. */
export function continueScan(opts: ContinueOptions) {
  const s = useScan.getState();
  if (!s.xpub || !deriver) return;
  const gap = clampGap(opts.gap);
  const branches = { ...s.branches };
  const order = [...s.branchOrder];
  const types = s.xpub.multisig ? [s.xpub.multisig.scriptType] : opts.scriptTypes;
  for (const spec of specsFor(types, opts.templates)) {
    const id = branchId(spec);
    if (!branches[id]) {
      branches[id] = newBranch(spec);
      order.push(id);
    }
  }
  const toRun = order.filter((id) => {
    const b = branches[id];
    return b.status !== 'done' || b.unusedRun < gap;
  });
  if (toRun.length === 0) {
    toast('Nothing new to scan', { description: 'Every path has already reached this gap limit.' });
    return;
  }
  useScan.setState({ branches, branchOrder: order, gap, reportOpen: false });
  void run(toRun);
}

export function resetScan() {
  abort?.abort();
  abort = null;
  backend?.close();
  backend = null;
  deriver = null;
  useScan.setState(initial);
}

export function getBackend(): Backend | null {
  return backend;
}
