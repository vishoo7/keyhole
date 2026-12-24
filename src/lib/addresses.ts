import { hex } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { Address, OutScript } from '@scure/btc-signer';
import type { DerivedAddress } from './derive';
import { NETWORKS, type NetworkDef } from './networks';
import type { ScriptType } from './scriptTypes';

/** Keeps a pasted list gentle on public servers. */
export const MAX_ADDRESSES = 500;

export class AddressError extends Error {}

export interface ParsedAddresses {
  family: 'main' | 'test';
  /**
   * Which bech32 prefix the list uses: tb (every public test network), bcrt (regtest) or null if it
   * has only base58 addresses, which look the same on all test networks.
   */
  testPrefix: 'tb' | 'bcrt' | null;
  addresses: DerivedAddress[];
}

const PREFIXES = [
  { btc: NETWORKS.mainnet.btc, family: 'main', testPrefix: null },
  { btc: NETWORKS.testnet.btc, family: 'test', testPrefix: 'tb' },
  { btc: NETWORKS.regtest.btc, family: 'test', testPrefix: 'bcrt' },
] as const;

const BECH32 = /^(bc|tb|bcrt)1/i;
const BASE58 = /^[123mn][1-9A-HJ-NP-Za-km-z]{24,35}$/;

/** Splits on spaces, commas, semicolons and line breaks; drops quotes and bitcoin: links around an address. */
function tokenize(text: string): string[] {
  return text
    .split(/[\s,;"']+/)
    .map((t) => t.replace(/^bitcoin:(\/\/)?/i, '').replace(/\?.*$/, ''))
    .filter(Boolean);
}

/** True when the input starts with something shaped like an address, even a mistyped one. */
export function looksLikeAddresses(text: string): boolean {
  const first = tokenize(text)[0];
  return first !== undefined && (BECH32.test(first) || BASE58.test(first));
}

const short = (t: string) => (t.length > 20 ? `${t.slice(0, 10)}…${t.slice(-6)}` : t);

function decode(token: string) {
  const isBech32 = BECH32.test(token);
  // bech32 may be all capitals (QR codes); mixed case is a typo, which the decoder rejects
  const address = isBech32 && token === token.toUpperCase() ? token.toLowerCase() : token;
  for (const p of PREFIXES) {
    if (isBech32 && !address.toLowerCase().startsWith(`${p.btc.bech32}1`)) continue;
    let out: ReturnType<ReturnType<typeof Address>['decode']>;
    try {
      out = Address(p.btc).decode(address);
    } catch {
      continue;
    }
    return { address, out, family: p.family, testPrefix: isBech32 ? p.testPrefix : null };
  }
  throw new AddressError(`“${short(token)}” is not a valid Bitcoin address. Check it for typos or missing characters.`);
}

const TYPES: Partial<Record<string, ScriptType>> = { pkh: 'p2pkh', sh: 'p2sh', wpkh: 'p2wpkh', wsh: 'p2wsh', tr: 'p2tr' };

/** Parses one address or a list. Duplicates are dropped; any invalid entry fails the whole list. */
export function parseAddresses(text: string): ParsedAddresses {
  const seen = new Set<string>();
  const addresses: DerivedAddress[] = [];
  let family: ParsedAddresses['family'] | null = null;
  let testPrefix: ParsedAddresses['testPrefix'] = null;

  for (const token of tokenize(text)) {
    const d = decode(token);
    if (seen.has(d.address)) continue;
    seen.add(d.address);
    if ((family && d.family !== family) || (testPrefix && d.testPrefix && d.testPrefix !== testPrefix)) {
      throw new AddressError('These addresses are from different networks. Check one network at a time.');
    }
    family = d.family;
    testPrefix ??= d.testPrefix;
    const scriptType = TYPES[d.out.type];
    if (!scriptType) throw new AddressError(`“${short(token)}” is an address type Keyhole doesn’t support.`);
    if (addresses.length === MAX_ADDRESSES) {
      throw new AddressError(`That is more than ${MAX_ADDRESSES} addresses. Check them in smaller groups.`);
    }
    const script = OutScript.encode(d.out);
    const h = sha256(script);
    addresses.push({
      scriptType,
      path: '',
      index: addresses.length,
      address: d.address,
      hasAddressFormat: true,
      scriptPubKey: hex.encode(script),
      esploraScripthash: hex.encode(h),
      electrumScripthash: hex.encode(h.slice().reverse()),
      publicKey: '',
      taprootOutputKey: d.out.type === 'tr' ? hex.encode(d.out.pubkey) : undefined,
    });
  }
  if (!family) throw new AddressError('Paste a Bitcoin address to begin.');
  return { family, testPrefix, addresses };
}

/** Whether the addresses can exist on `net`; tb1… covers every public test network. */
export function addressesMatch(a: ParsedAddresses, net: NetworkDef): boolean {
  if ((a.family === 'test') !== net.isTest) return false;
  return a.testPrefix === null || a.testPrefix === net.btc.bech32;
}
