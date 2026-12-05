import { describe, expect, it } from 'vitest';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import { analyze } from '../src/lib/analysis';
import { verdict, type Summary } from '../src/lib/report';
import { Deriver } from '../src/lib/derive';
import { NETWORKS } from '../src/lib/networks';
import { EMPTY_STATS, type AddressStats } from '../src/lib/backends/types';
import { parseTemplate, templateOf } from '../src/lib/scanner';

const root = HDKey.fromMasterSeed(mnemonicToSeedSync('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'));
const d = new Deriver(root.derive("m/84'/0'/0'"), NETWORKS.mainnet.btc);
const st = (p: Partial<AddressStats>): AddressStats => ({ ...EMPTY_STATS, txCount: 1, fundedTxoCount: 1, ...p });
const opts = { taprootExposed: true };

describe('risk classification', () => {
  const wpkh = d.derive('p2wpkh', [0], 0);
  it('single receive, unspent → clean, key hidden', () => {
    const a = analyze(wpkh, st({ balance: 1000, fundedSum: 1000 }), opts);
    expect(a.risk).toBe('clean');
    expect(a.keyRevealed).toBe(false);
  });
  it('received once, spent → clean, key revealed but nothing left', () => {
    const a = analyze(wpkh, st({ txCount: 2, spentTxoCount: 1 }), opts);
    expect(a.risk).toBe('clean');
    expect(a.revealedBy).toBe('spend');
  });
  it('reused, empty → reused', () => {
    expect(analyze(wpkh, st({ txCount: 4, fundedTxoCount: 2, spentTxoCount: 2 }), opts).risk).toBe('reused');
  });
  it('reused, funded, never spent → latent', () => {
    expect(analyze(wpkh, st({ txCount: 2, fundedTxoCount: 2, balance: 500 }), opts).risk).toBe('latent');
  });
  it('spent and still funded → danger', () => {
    const a = analyze(wpkh, st({ txCount: 3, fundedTxoCount: 2, spentTxoCount: 1, balance: 500 }), opts);
    expect(a.risk).toBe('danger');
    expect(a.revealedBy).toBe('spend');
  });
  it('funded P2PK is in danger by its output alone', () => {
    const a = analyze(d.derive('p2pk', [0], 0), st({ balance: 1 }), opts);
    expect(a.risk).toBe('danger');
    expect(a.revealedBy).toBe('output');
  });
  it('funded taproot follows the taprootExposed setting', () => {
    const tr = d.derive('p2tr', [0], 0);
    expect(analyze(tr, st({ balance: 1 }), opts).risk).toBe('danger');
    expect(analyze(tr, st({ balance: 1 }), { taprootExposed: false }).risk).toBe('clean');
  });
});

describe('risk explanations', () => {
  const wpkh = d.derive('p2wpkh', [0], 0);
  const tr = d.derive('p2tr', [0], 0);
  it('reused and empty says the key is on-chain, not that nothing is exposed', () => {
    const a = analyze(wpkh, st({ txCount: 4, fundedTxoCount: 2, spentTxoCount: 2 }), opts);
    expect(a.keyRevealed).toBe(true);
    expect(a.detail).toMatch(/public key is on-chain/);
  });
  it('never claims a Taproot key is hidden when the Taproot setting is off', () => {
    const off = { taprootExposed: false };
    expect(analyze(tr, st({ balance: 1 }), off).detail).not.toMatch(/hidden|not on-chain/);
    expect(analyze(tr, st({ fundedTxoCount: 2, balance: 1 }), off).detail).not.toMatch(/hidden|not on-chain/);
  });
  const sum = (p: Partial<Summary>): Summary => ({
    used: 1, reused: 0, danger: 0, latent: 0, revealed: 0, totalBalance: 0, dangerBalance: 0, latentBalance: 0,
    scanned: 20, byType: [], counts: { danger: 0, latent: 0, reused: 0, clean: 0 }, ...p,
  });
  it('reused verdict explains the exposed key', () => {
    const v = verdict(sum({ reused: 2 }));
    expect(v.body).toMatch(/public keys are already on-chain/);
    expect(v.body).not.toMatch(/Nothing is exposed/);
  });
  it('danger verdict steers Taproot coins to a hashed type', () => {
    const tr = verdict(sum({ danger: 1, byType: [{ type: 'p2tr', used: 1, reused: 0, danger: 1, balance: 1 }] }));
    expect(tr.body).toMatch(/bc1q/);
    const wpkh = verdict(sum({ danger: 1, byType: [{ type: 'p2wpkh', used: 1, reused: 1, danger: 1, balance: 1 }] }));
    expect(wpkh.body).not.toMatch(/bc1q/);
  });
});

describe('path templates', () => {
  it('parses and formats', () => {
    expect(parseTemplate('0/*')).toEqual([0]);
    expect(parseTemplate('*')).toEqual([]);
    expect(parseTemplate('m/2/5/*')).toEqual([2, 5]);
    expect(templateOf([1, 0])).toBe('1/0/*');
    expect(() => parseTemplate("0'/*")).toThrow();
    expect(() => parseTemplate('0/1')).toThrow();
  });
});
