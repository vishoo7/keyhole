import { HDKey } from '@scure/bip32';
import { hex } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { _sortPubkeys, p2ms, p2pk, p2pkh, p2sh, p2tr, p2wpkh, p2wsh } from '@scure/btc-signer';
import type { BTC_NETWORK } from './networks';
import { isMultisigType, type HashedScriptType, type MultisigScriptType, type ScriptType } from './scriptTypes';

export interface DerivedAddress {
  scriptType: ScriptType;
  /** relative path below the xpub, e.g. "0/12"; empty for a pasted address */
  path: string;
  index: number;
  /** address string; for P2PK this is the hex public key (there is no address format) */
  address: string;
  hasAddressFormat: boolean;
  scriptPubKey: string;
  /** sha256(script) as used by Esplora */
  esploraScripthash: string;
  /** byte-reversed sha256(script) as used by Electrum */
  electrumScripthash: string;
  /**
   * compressed (or uncompressed, for the -u variants) ECDSA public key that unlocks the output;
   * for multisig, every cosigner key in script order, separated by spaces;
   * empty for a pasted address, which doesn't say what its key is
   */
  publicKey: string;
  /** multisig only: cosigner keys in the order the script lists them */
  publicKeys?: string[];
  /** multisig only: the multisig script, published as the witness or redeem script on the first spend */
  multisigScript?: string;
  /** Taproot only: x-only output key that appears in the address */
  taprootOutputKey?: string;
  /** Taproot only: x-only internal key (BIP86, no script tree); unknown for a pasted address */
  taprootInternalKey?: string;
}

export interface MultisigSpec {
  m: number;
  /** sortedmulti: order keys by BIP67 */
  sorted: boolean;
}

/**
 * Derives addresses below one xpub, or below every cosigner xpub of a multisig wallet,
 * caching intermediate chain keys.
 */
export class Deriver {
  private roots: HDKey[];
  private cache = new Map<string, HDKey>();
  constructor(
    root: HDKey | HDKey[],
    private net: BTC_NETWORK,
    private multisig?: MultisigSpec,
  ) {
    this.roots = Array.isArray(root) ? root : [root];
  }

  chainKey(prefix: number[], cosigner = 0): HDKey {
    const id = cosigner + ':' + prefix.join('/');
    let k = this.cache.get(id);
    if (!k) {
      k = this.roots[cosigner];
      for (const i of prefix) k = k.deriveChild(i);
      this.cache.set(id, k);
    }
    return k;
  }

  derive(scriptType: ScriptType, prefix: number[], index: number): DerivedAddress {
    const path = [...prefix, index].join('/');
    if (isMultisigType(scriptType)) {
      if (!this.multisig) throw new Error(`${scriptType} needs a multisig descriptor`);
      const pubs = this.roots.map((_, i) => this.chainKey(prefix, i).deriveChild(index).publicKey!);
      return buildMultisigAddress(scriptType, this.multisig, pubs, this.net, path, index);
    }
    if (scriptType === 'p2sh' || scriptType === 'p2wsh') throw new Error(`${scriptType} can't be derived from a key`);
    const child = this.chainKey(prefix).deriveChild(index);
    return buildAddress(scriptType, child.publicKey!, this.net, path, index);
  }
}

export function buildMultisigAddress(
  scriptType: MultisigScriptType,
  spec: MultisigSpec,
  pubs: Uint8Array[],
  net: BTC_NETWORK,
  path: string,
  index: number,
): DerivedAddress {
  const ordered = spec.sorted ? _sortPubkeys(pubs) : pubs;
  const ms = p2ms(spec.m, ordered);
  const p =
    scriptType === 'p2wsh-multi' ? p2wsh(ms, net) : scriptType === 'p2sh-p2wsh-multi' ? p2sh(p2wsh(ms, net), net) : p2sh(ms, net);
  const h = sha256(p.script);
  const publicKeys = ordered.map((k) => hex.encode(k));
  return {
    scriptType,
    path,
    index,
    address: p.address!,
    hasAddressFormat: true,
    scriptPubKey: hex.encode(p.script),
    esploraScripthash: hex.encode(h),
    electrumScripthash: hex.encode(h.slice().reverse()),
    publicKey: publicKeys.join(' '),
    publicKeys,
    multisigScript: hex.encode(ms.script),
  };
}

export function buildAddress(
  scriptType: Exclude<ScriptType, MultisigScriptType | HashedScriptType>,
  compressedPub: Uint8Array,
  net: BTC_NETWORK,
  path: string,
  index: number,
): DerivedAddress {
  let script: Uint8Array;
  let address: string;
  let hasAddressFormat = true;
  let publicKey = hex.encode(compressedPub);
  let taprootOutputKey: string | undefined;
  let taprootInternalKey: string | undefined;

  switch (scriptType) {
    case 'p2pk': {
      const p = p2pk(compressedPub, net);
      script = p.script;
      address = publicKey;
      hasAddressFormat = false;
      break;
    }
    case 'p2pk-u': {
      const u = uncompressed(compressedPub);
      publicKey = hex.encode(u);
      script = p2pk(u, net).script;
      address = publicKey;
      hasAddressFormat = false;
      break;
    }
    case 'p2pkh': {
      const p = p2pkh(compressedPub, net);
      script = p.script;
      address = p.address!;
      break;
    }
    case 'p2pkh-u': {
      const u = uncompressed(compressedPub);
      publicKey = hex.encode(u);
      const p = p2pkh(u, net);
      script = p.script;
      address = p.address!;
      break;
    }
    case 'p2sh-p2wpkh': {
      const p = p2sh(p2wpkh(compressedPub, net), net);
      script = p.script;
      address = p.address!;
      break;
    }
    case 'p2wpkh': {
      const p = p2wpkh(compressedPub, net);
      script = p.script;
      address = p.address!;
      break;
    }
    case 'p2tr': {
      const xOnly = compressedPub.slice(1);
      const p = p2tr(xOnly, undefined, net);
      script = p.script;
      address = p.address!;
      taprootOutputKey = hex.encode(p.tweakedPubkey);
      taprootInternalKey = hex.encode(xOnly);
      break;
    }
  }

  const h = sha256(script);
  return {
    scriptType,
    path,
    index,
    address,
    hasAddressFormat,
    scriptPubKey: hex.encode(script),
    esploraScripthash: hex.encode(h),
    electrumScripthash: hex.encode(h.slice().reverse()),
    publicKey,
    taprootOutputKey,
    taprootInternalKey,
  };
}

function uncompressed(pub: Uint8Array): Uint8Array {
  return secp256k1.Point.fromBytes(pub).toBytes(false);
}
