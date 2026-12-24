import { describe, expect, it } from 'vitest';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import { addressesMatch, looksLikeAddresses, MAX_ADDRESSES, parseAddresses } from '../src/lib/addresses';
import { analyze } from '../src/lib/analysis';
import { EMPTY_STATS, type AddressStats, type Backend } from '../src/lib/backends/types';
import { Deriver } from '../src/lib/derive';
import { NETWORKS } from '../src/lib/networks';
import { ADDRESS_SCOPE, analyzeAll, summarize, toCSV, toJSON, toMarkdown, verdict, type ReportInput } from '../src/lib/report';
import { addressBranches, scanBranches, type FoundAddress } from '../src/lib/scanner';
import type { ScriptType } from '../src/lib/scriptTypes';

// Public test vectors only: the "abandon … about" mnemonic.
const root = HDKey.fromMasterSeed(mnemonicToSeedSync('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'));
const acct = root.derive("m/84'/0'/0'");
const main = new Deriver(acct, NETWORKS.mainnet.btc);
const addr = (t: ScriptType, i = 0, d = main) => d.derive(t, [0], i).address;
const many = (n: number) => Array.from({ length: n }, (_, i) => addr('p2wpkh', i));

describe('pasted addresses', () => {
  it('gives the same scripts as deriving them from the key', () => {
    for (const [derived, pasted] of [['p2pkh', 'p2pkh'], ['p2wpkh', 'p2wpkh'], ['p2tr', 'p2tr'], ['p2sh-p2wpkh', 'p2sh']] as const) {
      const d = main.derive(derived, [0], 3);
      const p = parseAddresses(d.address).addresses[0];
      expect(p.scriptType).toBe(pasted);
      for (const k of ['address', 'scriptPubKey', 'esploraScripthash', 'electrumScripthash', 'taprootOutputKey'] as const) expect(p[k]).toBe(d[k]);
      expect(p.publicKey).toBe('');
    }
    const multi = new Deriver([acct, root.derive("m/84'/0'/1'")], NETWORKS.mainnet.btc, { m: 2, sorted: true }).derive('p2wsh-multi', [0], 0);
    const p = parseAddresses(multi.address).addresses[0];
    expect([p.scriptType, p.scriptPubKey]).toEqual(['p2wsh', multi.scriptPubKey]);
  });
  it('reads lists, links and QR capitals, and drops duplicates', () => {
    const [a, b, c] = many(3);
    const r = parseAddresses(`${a}\n"${b}", bitcoin:${c}?amount=0.1;${a.toUpperCase()}`);
    expect(r.addresses.map((x) => x.address)).toEqual([a, b, c]);
    expect(r.addresses.map((x) => x.index)).toEqual([0, 1, 2]);
  });
  it('rejects typos anywhere in the list', () => {
    const [a, b] = many(2);
    const typo = b.slice(0, -1) + (b.endsWith('q') ? 'p' : 'q');
    expect(looksLikeAddresses(typo)).toBe(true);
    expect(() => parseAddresses(`${a} ${typo}`)).toThrow(/not a valid Bitcoin address/);
    expect(() => parseAddresses(`${a} hello`)).toThrow(/“hello”/);
    expect(() => parseAddresses(a.slice(0, 10) + a.slice(10).toUpperCase())).toThrow(/not a valid/);
  });
  it('limits the size of a list', () => {
    const list = many(MAX_ADDRESSES + 1);
    expect(parseAddresses(list.slice(1).join(' ')).addresses).toHaveLength(MAX_ADDRESSES);
    expect(() => parseAddresses(list.join(' '))).toThrow(/smaller groups/);
  });
  it('knows which networks an address can be on', () => {
    const test = new Deriver(acct, NETWORKS.testnet.btc);
    const reg = new Deriver(acct, NETWORKS.regtest.btc);
    const on = (t: string) => Object.values(NETWORKS).filter((n) => addressesMatch(parseAddresses(t), n)).map((n) => n.id);
    expect(on(addr('p2wpkh'))).toEqual(['mainnet']);
    expect(on(addr('p2wpkh', 0, test))).toEqual(['testnet', 'testnet4', 'signet', 'mutinynet']);
    expect(on(addr('p2wpkh', 0, reg))).toEqual(['regtest']);
    expect(on(addr('p2pkh', 0, test))).toHaveLength(5);
    expect(() => parseAddresses(`${addr('p2wpkh')} ${addr('p2wpkh', 0, test)}`)).toThrow(/different networks/);
    expect(() => parseAddresses(`${addr('p2pkh', 0, test)} ${addr('p2wpkh', 0, test)} ${addr('p2wpkh', 0, reg)}`)).toThrow(/different networks/);
  });
  it('does not mistake keys and descriptors for addresses', () => {
    for (const s of [acct.publicExtendedKey, `wpkh([73c5da0a/84h/0h/0h]${acct.publicExtendedKey}/0/*)`, '', 'hello']) expect(looksLikeAddresses(s)).toBe(false);
  });
});

const used: AddressStats = { ...EMPTY_STATS, txCount: 1, fundedTxoCount: 1, fundedSum: 5, balance: 5 };

describe('checking pasted addresses', () => {
  const backend = (stats: Backend['stats']): Backend => ({
    kind: 'esplora', label: 'fake', init: async () => 1, genesis: async () => null, history: async () => [], close() {}, stats,
  });
  it('looks up each one once, past any gap, and resumes after a failure', async () => {
    const list = parseAddresses([...many(35), addr('p2tr')].join(' ')).addresses;
    const branches = addressBranches(list);
    expect(branches.map((b) => [b.spec.scriptType, b.addresses!.length])).toEqual([['p2wpkh', 35], ['p2tr', 1]]);
    const calls: string[] = [];
    const found: FoundAddress[] = [];
    let broken = true;
    const be = backend(async (a) => {
      if (broken && a.index === 25) throw new Error('offline');
      calls.push(a.address);
      return a.index === 34 ? used : { ...EMPTY_STATS };
    });
    const run = () => scanBranches(branches, null, be, 1, { onAddress: (a) => found.push(a), onBranch() {}, onQuery() {} }, new AbortController().signal);
    await run();
    expect(branches.map((b) => b.status)).toEqual(['error', 'done']);
    broken = false;
    await run();
    expect(branches.every((b) => b.status === 'done')).toBe(true);
    expect(new Set(calls).size).toBe(36);
    expect(branches[0].scanned).toBe(35);
    expect(found.map((f) => f.index)).toEqual([34]);
  });
  it('does not claim to know what is behind a script hash', () => {
    const a = parseAddresses(addr('p2sh-p2wpkh')).addresses[0];
    const texts = [used, { ...used, spentTxoCount: 1 }, { ...used, fundedTxoCount: 2 }, { ...used, spentTxoCount: 1, balance: 0 }, { ...used, fundedTxoCount: 2, spentTxoCount: 2, balance: 0 }]
      .map((s) => analyze(a, s, { taprootExposed: true })).map((r) => `${r.headline} ${r.detail}`);
    for (const t of texts) expect(t).not.toMatch(/its public key|key public\b/i);
    expect(texts[1]).toMatch(/normally publishes every public key/);
  });
  it('reports the limits of the check, and no made-up path or key', () => {
    const parsed = parseAddresses(`${addr('p2wpkh')} ${addr('p2tr')}`).addresses;
    const branches = addressBranches(parsed);
    const rows = analyzeAll(parsed.map((a) => ({ ...a, branchId: `${a.scriptType}|pasted`, stats: { ...used, spentTxoCount: 1 } })), { taprootExposed: true });
    const summary = summarize(rows, branches);
    const input: ReportInput = { xpub: null, network: 'mainnet', backendLabel: 'fake', gap: 10, elapsedMs: 0, finishedAt: null, branches, rows, summary, taprootExposed: true };
    const md = toMarkdown(input);
    expect(md).toContain(ADDRESS_SCOPE);
    expect(md).toContain('yes, in the spending transaction');
    expect(md).toContain(parsed[1].taprootOutputKey);
    expect(md).not.toContain('Gap limit');
    const json = JSON.parse(toJSON(input));
    expect(json.scope).toBe(ADDRESS_SCOPE);
    expect(json.gap).toBeUndefined();
    expect(json.branches[0]).toMatchObject({ pasted: 1 });
    expect(json.addresses.every((a: object) => !('path' in a) && !('publicKey' in a))).toBe(true);
    expect(toCSV(rows).split('\n')).toHaveLength(3);
    expect(verdict({ ...summary, used: 0, scanned: 1 }, true).body).toMatch(/This address has never received coins/);
  });
});
