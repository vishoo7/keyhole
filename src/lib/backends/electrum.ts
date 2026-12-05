import { hex } from '@scure/base';
import { RawTx } from '@scure/btc-signer';
import { sha256 } from '@noble/hashes/sha2.js';
import type { DerivedAddress } from '../derive';
import { HAS_ELECTRUM_BRIDGE, isDirectElectrum } from '../networks';
import { Limiter } from './limiter';
import { BackendError, EMPTY_STATS, type AddressStats, type Backend, type HistoryItem } from './types';

/** Above this many transactions per address we stop downloading raw transactions and report lower bounds. */
const MAX_TX_FETCH = 400;

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

export interface ElectrumTarget {
  /** host:port or a full ws:// / wss:// URL */
  server: string;
  tls: boolean;
}

/**
 * Reads an Electrum server address the way people copy it: host:port, with an optional tcp:// or
 * ssl:// (tls://) prefix, or Electrum's host:port:t / host:port:s suffix. A prefix or suffix sets TLS
 * and overrides the toggle.
 */
export function parseElectrumServer(server: string, tls: boolean): { host: string; port: string; tls: boolean } {
  let s = server.trim();
  const pre = s.match(/^(tcp|ssl|tls):\/\//i);
  if (pre) {
    tls = pre[1].toLowerCase() !== 'tcp';
    s = s.slice(pre[0].length);
  }
  const suf = s.match(/:(\d+):([ts])$/i);
  if (suf) {
    tls = suf[2].toLowerCase() === 's';
    s = s.slice(0, -2);
  }
  s = s.replace(/\/+$/, '');
  const m = s.match(/^\[?([a-zA-Z0-9.\-:]+?)\]?:(\d+)$/);
  if (!m) {
    throw new BackendError(
      'Electrum server must look like host:port, for example electrum.blockstream.info:50002 or youraddress.onion:50001',
    );
  }
  return { host: m[1], port: m[2], tls };
}

/** Builds the WebSocket URL: direct for ws(s):// servers, otherwise through the local TCP bridge. */
export function electrumSocketUrl(t: ElectrumTarget): string {
  if (isDirectElectrum(t.server)) return t.server.trim();
  if (!HAS_ELECTRUM_BRIDGE) {
    throw new BackendError(
      'This hosted version can only reach Electrum servers with a wss:// address. Use one of those, switch to mempool / Esplora, or run Keyhole locally to use host:port servers, including .onion addresses.',
    );
  }
  const { host, port, tls } = parseElectrumServer(t.server, t.tls);
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const q = new URLSearchParams({ host, port, tls: tls ? '1' : '0' });
  return `${proto}://${location.host}/electrum?${q}`;
}

/**
 * Electrum protocol client over WebSocket (JSON-RPC 2.0, one message per frame).
 * Browsers cannot open raw TCP sockets, so plain host:port servers go through the
 * bridge bundled with the dev/preview server; Fulcrum servers with WebSocket
 * enabled can be used directly via ws:// or wss://.
 */
export class ElectrumBackend implements Backend {
  readonly kind = 'electrum';
  readonly label: string;
  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private txCache = new Map<string, Promise<ReturnType<typeof RawTx.decode>>>();
  private limiter: Limiter;
  private ping: ReturnType<typeof setInterval> | undefined;
  private closedReason: string | null = null;

  constructor(
    private target: ElectrumTarget,
    concurrency: number,
  ) {
    this.label = target.server;
    // Electrum servers pipeline happily; allow more in-flight requests than for REST.
    this.limiter = new Limiter(Math.max(concurrency * 4, 8));
  }

  private connect(signal: AbortSignal): Promise<void> {
    const url = electrumSocketUrl(this.target);
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      const fail = (msg: string) => {
        this.closedReason = msg;
        for (const p of this.pending.values()) p.reject(new BackendError(msg, true));
        this.pending.clear();
        reject(new BackendError(msg));
      };
      const onAbort = () => ws.close();
      signal.addEventListener('abort', onAbort, { once: true });
      ws.onopen = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      ws.onerror = () => fail(`Could not connect to ${this.target.server}`);
      ws.onclose = (ev) => {
        clearInterval(this.ping);
        fail(ev.reason || `Connection to ${this.target.server} closed`);
      };
      ws.onmessage = (ev) => {
        let msg: { id?: number; result?: unknown; error?: { message?: string } | string };
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.id == null) return; // subscription notifications are ignored
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          const m = typeof msg.error === 'string' ? msg.error : (msg.error.message ?? JSON.stringify(msg.error));
          p.reject(new BackendError(m));
        } else p.resolve(msg.result);
      };
    });
  }

  private call<T>(method: string, params: unknown[], signal?: AbortSignal): Promise<T> {
    return this.limiter.run(
      () =>
        new Promise<T>((resolve, reject) => {
          if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            return reject(new BackendError(this.closedReason ?? 'Electrum connection is not open'));
          }
          const id = this.nextId++;
          this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
          this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
        }),
      signal,
    );
  }

  async init(signal: AbortSignal): Promise<number> {
    await this.connect(signal);
    await this.call('server.version', ['keyhole', '1.4']);
    const tip = await this.call<{ height: number }>('blockchain.headers.subscribe', []);
    this.ping = setInterval(() => this.call('server.ping', []).catch(() => {}), 50_000);
    return tip.height;
  }

  async genesis(_signal?: AbortSignal): Promise<string | null> {
    const f = await this.call<{ genesis_hash?: string }>('server.features', []).catch(() => null);
    if (f?.genesis_hash) return f.genesis_hash;
    // some servers (mempool's electrs) omit genesis_hash — hash block header 0 ourselves
    const header = await this.call<string>('blockchain.block.header', [0]).catch(() => null);
    if (!header) return null;
    return hex.encode(sha256(sha256(hex.decode(header))).reverse());
  }

  private getTx(txid: string, signal: AbortSignal) {
    let p = this.txCache.get(txid);
    if (!p) {
      p = this.call<string>('blockchain.transaction.get', [txid, false], signal).then((h) =>
        RawTx.decode(hex.decode(h)),
      );
      p.catch(() => this.txCache.delete(txid));
      this.txCache.set(txid, p);
    }
    return p;
  }

  async stats(a: DerivedAddress, signal: AbortSignal): Promise<AddressStats> {
    const sh = a.electrumScripthash;
    const hist = await this.call<{ tx_hash: string; height: number }[]>(
      'blockchain.scripthash.get_history',
      [sh],
      signal,
    );
    if (hist.length === 0) return { ...EMPTY_STATS };

    const bal = await this.call<{ confirmed: number; unconfirmed: number }>(
      'blockchain.scripthash.get_balance',
      [sh],
      signal,
    );
    const mempoolTxCount = hist.filter((h) => h.height <= 0).length;
    const partial = hist.length > MAX_TX_FETCH;
    const subset = partial ? hist.slice(-MAX_TX_FETCH) : hist;

    // Electrum only gives tx ids, so download the transactions and count outputs/spends ourselves.
    const txs = await Promise.all(subset.map((h) => this.getTx(h.tx_hash, signal).then((tx) => ({ txid: h.tx_hash, tx }))));
    const script = a.scriptPubKey;
    const funded = new Map<string, number>();
    for (const { txid, tx } of txs) {
      tx.outputs.forEach((o, vout) => {
        if (hex.encode(o.script) === script) funded.set(`${txid}:${vout}`, Number(o.amount));
      });
    }
    let spentTxoCount = 0;
    let spentSum = 0;
    for (const { tx } of txs) {
      for (const i of tx.inputs) {
        const v = funded.get(`${hex.encode(i.txid)}:${i.index}`);
        if (v !== undefined) {
          spentTxoCount++;
          spentSum += v;
        }
      }
    }
    let fundedSum = 0;
    for (const v of funded.values()) fundedSum += v;
    const balance = bal.confirmed + bal.unconfirmed;
    if (partial) {
      // We only know the newest transactions. Something had to be spent if history is that long.
      spentTxoCount = Math.max(spentTxoCount, 1);
      fundedSum = Math.max(fundedSum, balance + spentSum);
    }
    return {
      txCount: hist.length,
      fundedTxoCount: Math.max(funded.size, partial ? 3 : 0),
      spentTxoCount,
      fundedSum,
      spentSum: partial ? fundedSum - balance : spentSum,
      balance,
      mempoolTxCount,
      partial,
    };
  }

  async history(a: DerivedAddress, signal: AbortSignal): Promise<HistoryItem[]> {
    const hist = await this.call<{ tx_hash: string; height: number }[]>(
      'blockchain.scripthash.get_history',
      [a.electrumScripthash],
      signal,
    );
    return hist
      .map((h) => ({ txid: h.tx_hash, height: h.height > 0 ? h.height : null, time: null }))
      .reverse();
  }

  close() {
    clearInterval(this.ping);
    this.closedReason = 'closed';
    this.ws?.close();
    this.ws = null;
  }
}
