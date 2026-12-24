import { describe, expect, it } from 'vitest';
import { HDKey } from '@scure/bip32';
import { mnemonicToSeedSync } from '@scure/bip39';
import { createBase58check, hex } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { detectSecret } from '../src/lib/secrets';

// Public BIP test mnemonic only. Every secret below is derived from it.
const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const root = HDKey.fromMasterSeed(mnemonicToSeedSync(MNEMONIC));
const acct = root.derive("m/84'/0'/0'");
const priv = acct.deriveChild(0).deriveChild(0).privateKey!;
const b58c = createBase58check(sha256);
const wif = (version: number, compressed: boolean) =>
  b58c.encode(Uint8Array.from([version, ...priv, ...(compressed ? [1] : [])]));

const ZPUB = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const VERSIONS = [
  { private: 0x0488ade4, public: 0x0488b21e }, // xpub
  { private: 0x049d7878, public: 0x049d7cb2 }, // ypub
  { private: 0x04b2430c, public: 0x04b24746 }, // zpub
  { private: 0x04358394, public: 0x043587cf }, // tpub
  { private: 0x045f18bc, public: 0x045f1cf6 }, // vpub
];

describe('detectSecret catches secrets', () => {
  it('recovery phrases, in any common layout', () => {
    expect(detectSecret(MNEMONIC)).toBe('seed');
    expect(detectSecret(MNEMONIC.toUpperCase())).toBe('seed');
    expect(detectSecret(MNEMONIC.split(' ').map((w, i) => `${i + 1}. ${w}`).join('\n'))).toBe('seed');
    expect(detectSecret(MNEMONIC.split(' ').join(', '))).toBe('seed');
  });

  it('a partial phrase while it is being typed', () => {
    expect(detectSecret('abandon ability able')).toBe('seed');
    expect(detectSecret('abandon ability')).toBeNull();
  });

  it('WIF private keys, mainnet and test, compressed and not', () => {
    expect(detectSecret(wif(0x80, true))).toBe('wif');
    expect(detectSecret(wif(0x80, false))).toBe('wif');
    expect(detectSecret(wif(0xef, true))).toBe('wif');
    expect(detectSecret(`wpkh(${wif(0x80, true)})`)).toBe('wif');
  });

  it('raw hex private keys', () => {
    expect(detectSecret(hex.encode(priv))).toBe('hex');
    expect(detectSecret(`0x${hex.encode(priv)}`)).toBe('hex');
  });

  it('extended private keys, also inside descriptors and while typing', () => {
    expect(detectSecret(acct.privateExtendedKey)).toBe('xprv');
    expect(detectSecret(`wpkh([73c5da0a/84h/0h/0h]${acct.privateExtendedKey}/0/*)`)).toBe('xprv');
    expect(detectSecret('xprv9s21')).toBe('xprv');
    expect(detectSecret('zprvAWgY')).toBe('xprv');
  });

  it('extended private keys inside wallet exports: after quotes, colons and equals signs', () => {
    const k = acct.privateExtendedKey;
    expect(detectSecret(`{"xprv": "${k}"}`)).toBe('xprv');
    expect(detectSecret(`'${k}'`)).toBe('xprv');
    expect(detectSecret(`73C5DA0A:${k}`)).toBe('xprv');
    expect(detectSecret(`master_key=${k}`)).toBe('xprv');
  });
});

describe('detectSecret leaves public data alone', () => {
  it('the example keys, descriptors and addresses', () => {
    expect(detectSecret(ZPUB)).toBeNull();
    expect(detectSecret(acct.publicExtendedKey)).toBeNull();
    expect(detectSecret(`wpkh([73c5da0a/84h/0h/0h]${acct.publicExtendedKey}/0/*)`)).toBeNull();
    expect(detectSecret(`sh(wpkh([73c5da0a/49h/0h/0h]${acct.publicExtendedKey}/<0;1>/*))`)).toBeNull();
    expect(detectSecret('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu')).toBeNull();
    expect(detectSecret(hex.encode(acct.deriveChild(0).deriveChild(0).publicKey!))).toBeNull();
    expect(detectSecret('')).toBeNull();
    expect(detectSecret('abandon')).toBeNull();
  });

  it('thousands of random public keys of every prefix', () => {
    for (let i = 0; i < 400; i++) {
      const v = VERSIONS[i % VERSIONS.length];
      const k = HDKey.fromMasterSeed(randomBytes(32), v).derive("m/84'/0'/0'");
      for (const key of [k.publicExtendedKey, k.deriveChild(i).publicExtendedKey]) {
        expect(detectSecret(key), key).toBeNull();
        expect(detectSecret(`wpkh([00000000/84h/0h/0h]${key}/0/*)`), key).toBeNull();
      }
    }
  });
});
