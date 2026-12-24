import type { Backend, AddressStats } from './backends/types';
import { isAbort } from './backends/limiter';
import type { DerivedAddress, Deriver } from './derive';
import type { ScriptType } from './scriptTypes';

export interface BranchSpec {
  scriptType: ScriptType;
  /** non-hardened path below the xpub, before the address index (e.g. [0] for receive) */
  prefix: number[];
}

export type BranchStatus = 'queued' | 'scanning' | 'done' | 'error' | 'stopped';

export interface BranchState {
  id: string;
  spec: BranchSpec;
  /** next index to derive */
  next: number;
  /** consecutive unused addresses at the end of what's been scanned */
  unusedRun: number;
  scanned: number;
  used: number;
  /** highest index that had activity */
  lastUsed: number;
  status: BranchStatus;
  error?: string;
  /** pasted addresses of one type: checked once each, with no derivation and no gap limit */
  addresses?: DerivedAddress[];
}

export interface FoundAddress extends DerivedAddress {
  branchId: string;
  stats: AddressStats;
}

export const branchId = (s: BranchSpec) => `${s.scriptType}|${s.prefix.join('/')}`;

/** "0/*" -> [0], "*" -> [], "3/1/*" -> [3, 1]. Hardened steps are rejected: they can't be derived from an xpub. */
export function parseTemplate(t: string): number[] {
  const parts = t.trim().replace(/^m\//, '').split('/').filter(Boolean);
  if (parts.length === 0 || parts[parts.length - 1] !== '*') throw new Error('Path must end in /* (e.g. 0/*)');
  return parts.slice(0, -1).map((p) => {
    if (/['hH]$/.test(p)) throw new Error('Hardened steps cannot be derived from an xpub');
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n >= 0x80000000) throw new Error(`Invalid path step "${p}"`);
    return n;
  });
}

export const templateOf = (prefix: number[]) => (prefix.length ? prefix.join('/') + '/*' : '*');

export function newBranch(spec: BranchSpec): BranchState {
  return {
    id: branchId(spec),
    spec,
    next: 0,
    unusedRun: 0,
    scanned: 0,
    used: 0,
    lastUsed: -1,
    status: 'queued',
  };
}

/** One branch per script type, in the order the types first appear. */
export function addressBranches(addresses: DerivedAddress[]): BranchState[] {
  const byType = new Map<ScriptType, DerivedAddress[]>();
  for (const a of addresses) byType.set(a.scriptType, [...(byType.get(a.scriptType) ?? []), a]);
  return [...byType].map(([scriptType, list]) => ({
    ...newBranch({ scriptType, prefix: [] }),
    id: `${scriptType}|pasted`,
    addresses: list,
  }));
}

/** What a branch covers, for people: a path such as 0/*, or "pasted" for a list of addresses. */
export const branchLabel = (b: BranchState) => (b.addresses ? 'pasted' : templateOf(b.spec.prefix));

/** How many more addresses to look up before the branch is done, as far as is known now. */
const remaining = (b: BranchState, gap: number) => (b.addresses ? b.addresses.length - b.next : gap - b.unusedRun);

export interface ScanHooks {
  onAddress(a: FoundAddress): void;
  onBranch(b: BranchState): void;
  onQuery(): void;
}

const BATCH = 10;

/**
 * Walks each branch until `gap` consecutive unused addresses are seen, or to the end of a pasted list.
 * Branches run concurrently; the backend's own limiter bounds request concurrency.
 * Branch state is mutated in place and reported through hooks, so a stopped
 * scan can be resumed (or the gap raised) without rescanning.
 */
export async function scanBranches(
  branches: BranchState[],
  /** may be null when every branch is a list of pasted addresses */
  deriver: Deriver | null,
  backend: Backend,
  gap: number,
  hooks: ScanHooks,
  signal: AbortSignal,
): Promise<void> {
  await Promise.all(
    branches.map(async (b) => {
      if (remaining(b, gap) <= 0) {
        b.status = 'done';
        hooks.onBranch(b);
        return;
      }
      b.status = 'scanning';
      b.error = undefined;
      hooks.onBranch(b);
      try {
        while (remaining(b, gap) > 0) {
          if (signal.aborted) throw signal.reason;
          const size = Math.min(BATCH, remaining(b, gap));
          const start = b.next;
          const derived = b.addresses
            ? b.addresses.slice(start, start + size)
            : Array.from({ length: size }, (_, k) => deriver!.derive(b.spec.scriptType, b.spec.prefix, start + k));
          const results = await Promise.all(
            derived.map((d) =>
              backend.stats(d, signal).then((s) => {
                hooks.onQuery();
                return s;
              }),
            ),
          );
          for (let k = 0; k < size; k++) {
            const s = results[k];
            b.scanned++;
            if (s.txCount > 0) {
              b.used++;
              b.unusedRun = 0;
              b.lastUsed = derived[k].index;
              hooks.onAddress({ ...derived[k], branchId: b.id, stats: s });
            } else {
              b.unusedRun++;
            }
          }
          b.next = start + size;
          hooks.onBranch(b);
        }
        b.status = 'done';
      } catch (e) {
        if (isAbort(e) || signal.aborted) {
          b.status = 'stopped';
        } else {
          b.status = 'error';
          b.error = e instanceof Error ? e.message : String(e);
        }
      }
      hooks.onBranch(b);
    }),
  );
}
