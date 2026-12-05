import { HDKey } from '@scure/bip32';
import { createBase58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import type { MultisigScriptType, ScriptType } from './scriptTypes';

const b58c = createBase58check(sha256);

type Family = 'main' | 'test';

interface VersionInfo {
  family: Family;
  hint: ScriptType | null;
  multisig?: boolean;
  label: string;
}

/** SLIP-132 public version bytes */
const PUB_VERSIONS: Record<number, VersionInfo> = {
  0x0488b21e: { family: 'main', hint: null, label: 'xpub' },
  0x049d7cb2: { family: 'main', hint: 'p2sh-p2wpkh', label: 'ypub' },
  0x04b24746: { family: 'main', hint: 'p2wpkh', label: 'zpub' },
  0x0295b43f: { family: 'main', hint: null, multisig: true, label: 'Ypub' },
  0x02aa7ed3: { family: 'main', hint: null, multisig: true, label: 'Zpub' },
  0x043587cf: { family: 'test', hint: null, label: 'tpub' },
  0x044a5262: { family: 'test', hint: 'p2sh-p2wpkh', label: 'upub' },
  0x045f1cf6: { family: 'test', hint: 'p2wpkh', label: 'vpub' },
  0x024289ef: { family: 'test', hint: null, multisig: true, label: 'Upub' },
  0x02575483: { family: 'test', hint: null, multisig: true, label: 'Vpub' },
};

const PRIV_VERSIONS = new Set([
  0x0488ade4, 0x049d7878, 0x04b2430c, 0x0295b005, 0x02aa7a99, 0x04358394, 0x044a4e28, 0x045f18bc, 0x024285b5,
  0x02575048,
]);

const STD = {
  main: { public: 0x0488b21e, private: 0x0488ade4 },
  test: { public: 0x043587cf, private: 0x04358394 },
};

export interface ParsedXpub {
  input: string;
  /** canonical xpub / tpub encoding */
  key: string;
  family: Family;
  /** prefix the user pasted (xpub, zpub, vpub, ...) */
  prefix: string;
  /** script type implied by the prefix or descriptor, if any */
  hint: ScriptType | null;
  depth: number;
  hdkey: HDKey;
  /** key origin from a descriptor / [fingerprint/path] prefix, e.g. "m/84'/0'/0'" */
  originPath: string | null;
  /** master-key fingerprint from a [fingerprint/path] key origin, as wallets show it */
  originFingerprint: string | null;
  fingerprint: string;
  /** set when the input was a multisig descriptor; the top-level fields then describe the first cosigner */
  multisig?: MultisigInfo;
}

export interface MultisigInfo {
  /** signatures required */
  m: number;
  /** sortedmulti (BIP67 key order) or multi (key order as written) */
  sorted: boolean;
  scriptType: MultisigScriptType;
  cosigners: ParsedXpub[];
}

export class XpubError extends Error {}

const DESCRIPTOR_HINT: [RegExp, ScriptType][] = [
  [/^sh\(\s*wpkh\(/i, 'p2sh-p2wpkh'],
  [/^wpkh\(/i, 'p2wpkh'],
  [/^pkh\(/i, 'p2pkh'],
  [/^tr\(/i, 'p2tr'],
  [/^pk\(/i, 'p2pk'],
];

/**
 * Accepts a bare extended public key, a [fp/path]xpub key expression, a single-key output descriptor,
 * or a multisig descriptor: wsh(sortedmulti(...)), sh(wsh(...)) or sh(...), with multi or sortedmulti.
 */
export function parseXpub(raw: string): ParsedXpub {
  const input = raw.trim();
  if (!input) throw new XpubError('Paste an extended public key to begin.');

  if (/(^|[\s(\],])[xyztuvYZUV]prv[1-9A-HJ-NP-Za-km-z]{20,}/.test(input)) {
    throw new XpubError('That is a private key. Never paste a private key into any website — use the matching public key (xpub/ypub/zpub) instead.');
  }

  if (/multi(_a)?\(/i.test(input)) return parseMultisig(input);

  let hint: ScriptType | null = null;
  for (const [re, t] of DESCRIPTOR_HINT) if (re.test(input)) hint = t;
  const k = parseKey(input, false);
  return { ...k, hint: hint ?? k.hint };
}

/** Finds the one extended public key in `input`, with its [fingerprint/path] origin if present. */
function parseKey(input: string, cosigner: boolean): ParsedXpub {
  const originMatch = input.match(/\[([0-9a-fA-F]{8})((?:\/[0-9]+['hH]?)*)\]/);
  const originPath = originMatch ? 'm' + originMatch[2].replace(/[hH]/g, "'") : null;

  const keyMatch = input.match(/[a-zA-Z]{4}[1-9A-HJ-NP-Za-km-z]{100,112}/);
  if (!keyMatch) throw new XpubError('Could not find an extended public key (xpub, ypub, zpub, tpub, upub or vpub) in the input.');
  const keyStr = keyMatch[0];

  let payload: Uint8Array;
  try {
    payload = b58c.decode(keyStr);
  } catch {
    throw new XpubError('Invalid checksum — the key looks mistyped or truncated.');
  }
  if (payload.length !== 78) throw new XpubError('Unexpected key length. Is this an extended public key?');

  const version = new DataView(payload.buffer, payload.byteOffset, 4).getUint32(0);
  if (PRIV_VERSIONS.has(version)) {
    throw new XpubError('That is a private key. Never paste a private key into any website — use the matching public key instead.');
  }
  const info = PUB_VERSIONS[version];
  if (!info) throw new XpubError(`Unknown key version 0x${version.toString(16).padStart(8, '0')}.`);
  if (info.multisig && !cosigner) {
    throw new XpubError(
      `${info.label} is one cosigner's key from a multisig wallet. On its own it can't find the wallet's addresses: paste the wallet's full descriptor instead, such as wsh(sortedmulti(2,…)). In Sparrow it's on the wallet's Settings tab.`,
    );
  }

  const normalized = new Uint8Array(payload);
  new DataView(normalized.buffer).setUint32(0, STD[info.family].public);
  const key = b58c.encode(normalized);
  const hdkey = HDKey.fromExtendedKey(key, STD[info.family]);

  return {
    input,
    key,
    family: info.family,
    prefix: info.label,
    hint: info.hint,
    depth: hdkey.depth,
    hdkey,
    originPath,
    originFingerprint: originMatch ? originMatch[1].toLowerCase() : null,
    fingerprint: hdkey.fingerprint.toString(16).padStart(8, '0'),
  };
}

const MULTISIG_WRAPPERS: [RegExp, MultisigScriptType][] = [
  [/^sh\(wsh\((sorted)?multi\((.*)\)\)\)$/i, 'p2sh-p2wsh-multi'],
  [/^wsh\((sorted)?multi\((.*)\)\)$/i, 'p2wsh-multi'],
  [/^sh\((sorted)?multi\((.*)\)\)$/i, 'p2sh-multi'],
];

function parseMultisig(input: string): ParsedXpub {
  const compact = input.replace(/\s+/g, '');
  const [body, checksum] = compact.split('#');
  if (checksum !== undefined) {
    // The checksum covers the descriptor as written; accept it with or without copied line breaks.
    const asWritten = input.split('#')[0].trim();
    if (descriptorChecksum(body) !== checksum && descriptorChecksum(asWritten) !== checksum) {
      throw new XpubError('The descriptor checksum (after #) does not match. It may have been mistyped or cut off: copy it again from your wallet.');
    }
  }
  if (/multi_a\(/i.test(body)) {
    throw new XpubError('Taproot multisig (multi_a) is not supported yet. Supported: wsh(sortedmulti(…)), sh(wsh(…)) and sh(…).');
  }
  let scriptType: MultisigScriptType | null = null;
  let sorted = false;
  let args = '';
  for (const [re, t] of MULTISIG_WRAPPERS) {
    const m = body.match(re);
    if (m) {
      scriptType = t;
      sorted = !!m[1];
      args = m[2];
      break;
    }
  }
  if (!scriptType) {
    throw new XpubError('Unsupported multisig descriptor. Supported: wsh(sortedmulti(…)), sh(wsh(…)) and sh(…), with multi or sortedmulti.');
  }

  const [threshold, ...keyExprs] = args.split(',');
  const m = Number(threshold);
  const n = keyExprs.length;
  if (!/^\d+$/.test(threshold) || m < 1 || m > n) throw new XpubError(`The threshold ${threshold} doesn't fit ${n} keys.`);
  if (n < 1 || n > 15) throw new XpubError('A multisig descriptor needs between 1 and 15 keys.');

  const cosigners = keyExprs.map((expr, i) => {
    if (/\/\*['hH]/.test(expr)) throw new XpubError(`Key ${i + 1} uses hardened address derivation, which can't be derived from public keys.`);
    if (!/\*$/.test(expr)) throw new XpubError(`Key ${i + 1} has no /* wildcard. Paste the descriptor for the whole wallet, ending in /<0;1>/* or /0/*.`);
    try {
      return parseKey(expr, true);
    } catch (e) {
      throw new XpubError(`Key ${i + 1}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  const family = cosigners[0].family;
  if (cosigners.some((c) => c.family !== family)) throw new XpubError('The descriptor mixes mainnet and test-network keys.');
  if (new Set(cosigners.map((c) => c.key)).size !== n) throw new XpubError('The same key appears twice in the descriptor.');

  const first = cosigners[0];
  const id = sha256(new TextEncoder().encode(cosigners.map((c) => c.key).sort().join(',')));
  return {
    ...first,
    input,
    prefix: `${m}-of-${n} multisig`,
    hint: scriptType,
    fingerprint: Array.from(id.slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join(''),
    multisig: { m, sorted, scriptType, cosigners },
  };
}

// BIP380 descriptor checksum
const INPUT_CHARSET = "0123456789()[],'/*abcdefgh@:$%{}IJKLMNOPQRSTUVWXYZ&+-.;<=>?!^_|~ijklmnopqrstuvwxyzABCDEFGH`#\"\\ ";
const CHECKSUM_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GEN = [0xf5dee51989n, 0xa9fdca3312n, 0x1bab10e32dn, 0x3706b1677an, 0x644d626ffdn];

function polymod(c: bigint, val: number): bigint {
  const c0 = c >> 35n;
  c = ((c & 0x7ffffffffn) << 5n) ^ BigInt(val);
  for (let i = 0; i < 5; i++) if ((c0 >> BigInt(i)) & 1n) c ^= GEN[i];
  return c;
}

/** Computes the 8-character checksum of a descriptor (without its #checksum). */
export function descriptorChecksum(desc: string): string | null {
  let c = 1n;
  let cls = 0;
  let clsCount = 0;
  for (const ch of desc) {
    const pos = INPUT_CHARSET.indexOf(ch);
    if (pos < 0) return null;
    c = polymod(c, pos & 31);
    cls = cls * 3 + (pos >> 5);
    if (++clsCount === 3) {
      c = polymod(c, cls);
      cls = 0;
      clsCount = 0;
    }
  }
  if (clsCount > 0) c = polymod(c, cls);
  for (let j = 0; j < 8; j++) c = polymod(c, 0);
  c ^= 1n;
  let out = '';
  for (let j = 0; j < 8; j++) out += CHECKSUM_CHARSET[Number((c >> BigInt(5 * (7 - j))) & 31n)];
  return out;
}

/** Best guess of the account path an xpub came from, for display only. */
export function describeOrigin(x: ParsedXpub, coinType: number): string {
  if (x.originPath) return x.originPath;
  if (x.depth === 3) {
    const purpose = x.hint === 'p2wpkh' ? 84 : x.hint === 'p2sh-p2wpkh' ? 49 : x.hint === 'p2tr' ? 86 : 44;
    const acct = x.hdkey.index >= 0x80000000 ? x.hdkey.index - 0x80000000 : x.hdkey.index;
    return `m/${purpose}'/${coinType}'/${acct}'`;
  }
  return `depth ${x.depth}`;
}
