import { describe, expect, it } from 'vitest';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import { base58check, bech32, hex } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { buildMultisigAddress, Deriver } from '../src/lib/derive';
import { NETWORKS } from '../src/lib/networks';
import { analyze } from '../src/lib/analysis';
import { EMPTY_STATS } from '../src/lib/backends/types';
import { descriptorChecksum, parseXpub, XpubError } from '../src/lib/xpub';

// Public test seed only. Three cosigners: BIP48 P2WSH accounts 0', 1' and 2' of the same seed.
const seed = mnemonicToSeedSync('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
const master = HDKey.fromMasterSeed(seed);
const fp = master.fingerprint.toString(16).padStart(8, '0');
const accounts = [0, 1, 2].map((a) => master.derive(`m/48'/0'/${a}'/2'`));
const keyExpr = (a: number, tail = '/<0;1>/*') => `[${fp}/48h/0h/${a}h/2h]${accounts[a].publicExtendedKey}${tail}`;
const desc = (wrap: (inner: string) => string, sorted = true, tail?: string) =>
  wrap(`${sorted ? 'sortedmulti' : 'multi'}(2,${[0, 1, 2].map((a) => keyExpr(a, tail)).join(',')})`);
const btc = NETWORKS.mainnet.btc;
const b58 = base58check(sha256);

/** OP_m <keys> OP_n OP_CHECKMULTISIG, assembled by hand. */
function multisigScript(m: number, keys: Uint8Array[]): Uint8Array {
  const parts = [Uint8Array.of(0x50 + m), ...keys.flatMap((k) => [Uint8Array.of(k.length), k]), Uint8Array.of(0x50 + keys.length, 0xae)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.length));
  return out;
}
const hash160 = (b: Uint8Array) => ripemd160(sha256(b));
const p2shAddr = (redeem: Uint8Array) => b58.encode(Uint8Array.of(0x05, ...hash160(redeem)));
const p2wshAddr = (ws: Uint8Array) => bech32.encode('bc', [0, ...bech32.toWords(sha256(ws))]);
const sortKeys = (ks: Uint8Array[]) => [...ks].sort((a, b) => (hex.encode(a) < hex.encode(b) ? -1 : 1));
const childKeys = (chain: number, i: number) => accounts.map((a) => a.deriveChild(chain).deriveChild(i).publicKey!);

describe('multisig descriptors', () => {
  it('parses a Sparrow-style wsh(sortedmulti) descriptor with checksum', () => {
    const body = desc((x) => `wsh(${x})`);
    const x = parseXpub(`${body}#${descriptorChecksum(body)}`);
    expect(x.multisig).toMatchObject({ m: 2, sorted: true, scriptType: 'p2wsh-multi' });
    expect(x.multisig!.cosigners.map((c) => c.originFingerprint)).toEqual([fp, fp, fp]);
    expect(x.prefix).toBe('2-of-3 multisig');
  });

  it('accepts line breaks, apostrophe paths and the older /0/* form', () => {
    const body = desc((x) => `wsh(${x})`, true, '/0/*').replace(/(\d)h/g, "$1'").replace(/,/g, ',\n');
    expect(parseXpub(body).multisig!.cosigners).toHaveLength(3);
  });

  it('derives the same P2WSH addresses as a hand-built script', () => {
    const x = parseXpub(desc((d) => `wsh(${d})`));
    const d = new Deriver(x.multisig!.cosigners.map((c) => c.hdkey), btc, x.multisig);
    for (const [chain, i] of [[0, 0], [0, 7], [1, 3]]) {
      const ws = multisigScript(2, sortKeys(childKeys(chain, i)));
      const got = d.derive('p2wsh-multi', [chain], i);
      expect(got.address).toBe(p2wshAddr(ws));
      expect(got.multisigScript).toBe(hex.encode(ws));
      expect(got.publicKeys).toEqual(sortKeys(childKeys(chain, i)).map((k) => hex.encode(k)));
    }
  });

  it('derives nested P2SH-P2WSH and legacy P2SH addresses, and keeps multi() key order', () => {
    const keys = childKeys(0, 0);
    const nested = parseXpub(desc((d) => `sh(wsh(${d}))`));
    const dn = new Deriver(nested.multisig!.cosigners.map((c) => c.hdkey), btc, nested.multisig);
    const ws = multisigScript(2, sortKeys(keys));
    expect(dn.derive('p2sh-p2wsh-multi', [0], 0).address).toBe(p2shAddr(Uint8Array.of(0x00, 0x20, ...sha256(ws))));

    const legacy = parseXpub(desc((d) => `sh(${d})`, false));
    expect(legacy.multisig!.sorted).toBe(false);
    const dl = new Deriver(legacy.multisig!.cosigners.map((c) => c.hdkey), btc, legacy.multisig);
    expect(dl.derive('p2sh-multi', [0], 0).address).toBe(p2shAddr(multisigScript(2, keys)));
  });

  it('matches the BIP67 test vector for sorted 2-of-2 P2SH', () => {
    const keys = [
      '02ff12471208c14bd580709cb2358d98975247d8765f92bc25eab3b2763ed605f8',
      '02fe6f0a5a297eb38c391581c4413e084773ea23954d93f7753db7dc0adc188b2f',
    ].map((k) => hex.decode(k));
    const a = buildMultisigAddress('p2sh-multi', { m: 2, sorted: true }, keys, btc, '0/0', 0);
    expect(a.address).toBe('39bgKC7RFbpoCRbtD5KEdkYKtNyhpsNa3Z');
  });

  it('rejects mistakes that would scan the wrong addresses', () => {
    const body = desc((x) => `wsh(${x})`);
    expect(() => parseXpub(`${body}#qqqqqqqq`)).toThrow(/checksum/);
    expect(() => parseXpub(body.replace('sortedmulti(2,', 'sortedmulti(4,'))).toThrow(XpubError);
    expect(() => parseXpub(`tr(${keyExpr(0)},sortedmulti_a(2,${keyExpr(1)},${keyExpr(2)}))`)).toThrow(/Taproot multisig/);
    expect(() => parseXpub(`wsh(sortedmulti(2,${keyExpr(0)},${keyExpr(0)}))`)).toThrow(/twice/);
  });

  it('points a lone Zpub at the full descriptor', () => {
    const payload = b58.decode(accounts[0].publicExtendedKey);
    const zpub = new Uint8Array(payload);
    new DataView(zpub.buffer).setUint32(0, 0x02aa7ed3);
    expect(() => parseXpub(b58.encode(zpub))).toThrow(/full descriptor/);
  });

  it('says every cosigner key is exposed', () => {
    const x = parseXpub(desc((d) => `wsh(${d})`));
    const d = new Deriver(x.multisig!.cosigners.map((c) => c.hdkey), btc, x.multisig);
    const a = analyze(
      d.derive('p2wsh-multi', [0], 0),
      { ...EMPTY_STATS, txCount: 3, fundedTxoCount: 2, spentTxoCount: 1, balance: 500 },
      { taprootExposed: true },
    );
    expect(a.risk).toBe('danger');
    expect(a.detail).toMatch(/every cosigner’s public key/);
    expect(a.detail).not.toMatch(/its public key/);
  });
});

it('BIP380 checksum example', () => {
  expect(descriptorChecksum('raw(deadbeef)')).toBe('89f8spxm');
});
