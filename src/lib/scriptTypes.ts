export type ScriptType =
  | 'p2pk'
  | 'p2pkh'
  | 'p2sh-p2wpkh'
  | 'p2wpkh'
  | 'p2tr'
  | 'p2pk-u'
  | 'p2pkh-u'
  | 'p2wsh-multi'
  | 'p2sh-p2wsh-multi'
  | 'p2sh-multi'
  | 'p2sh'
  | 'p2wsh';

export type MultisigScriptType = Extract<ScriptType, `${string}-multi`>;

/** Pasted addresses that only show a script's hash: what is behind them is unknown until they are spent from. */
export type HashedScriptType = 'p2sh' | 'p2wsh';

export interface ScriptTypeDef {
  id: ScriptType;
  label: string;
  short: string;
  bip: string;
  /**
   * How the public key becomes visible on-chain.
   * - output: the key is in the locking script itself — exposed as soon as coins arrive
   * - spend:  only a hash is on-chain; the key is revealed in the scriptSig / witness when spent
   */
  exposure: 'output' | 'spend';
  description: string;
  advanced?: boolean;
  /** built from every cosigner key of a multisig descriptor; never offered for single-key scans */
  multisig?: boolean;
  /** a pasted address whose script is unknown; never derived from a key */
  hashedScript?: boolean;
}

export const SCRIPT_TYPES: Record<ScriptType, ScriptTypeDef> = {
  p2pk: {
    id: 'p2pk',
    label: 'Pay to Public Key',
    short: 'P2PK',
    bip: 'bare',
    exposure: 'output',
    description: 'Legacy bare public-key output. The public key sits in the output script, so it leaks the moment funds arrive.',
  },
  p2pkh: {
    id: 'p2pkh',
    label: 'Legacy',
    short: 'P2PKH',
    bip: 'BIP44',
    exposure: 'spend',
    description: 'Addresses starting with 1 / m / n. Only a hash is on-chain until the first spend reveals the public key.',
  },
  'p2sh-p2wpkh': {
    id: 'p2sh-p2wpkh',
    label: 'Nested SegWit',
    short: 'P2SH-P2WPKH',
    bip: 'BIP49',
    exposure: 'spend',
    description: 'Addresses starting with 3 / 2. The public key is revealed in the witness when spent.',
  },
  p2wpkh: {
    id: 'p2wpkh',
    label: 'Native SegWit',
    short: 'P2WPKH',
    bip: 'BIP84',
    exposure: 'spend',
    description: 'Addresses starting with bc1q / tb1q. The public key is revealed in the witness when spent.',
  },
  p2tr: {
    id: 'p2tr',
    label: 'Taproot',
    short: 'P2TR',
    bip: 'BIP86',
    exposure: 'output',
    description: 'Addresses starting with bc1p / tb1p. The (tweaked) public key is the address itself, so it is visible as soon as funds arrive.',
  },
  'p2pk-u': {
    id: 'p2pk-u',
    label: 'P2PK uncompressed',
    short: 'P2PK·u',
    bip: 'bare',
    exposure: 'output',
    description: 'Bare output with the uncompressed form of the key (2009–2012 era software).',
    advanced: true,
  },
  'p2pkh-u': {
    id: 'p2pkh-u',
    label: 'Legacy uncompressed',
    short: 'P2PKH·u',
    bip: 'pre-BIP32',
    exposure: 'spend',
    description: 'Legacy address hashed from the uncompressed key (very old wallets).',
    advanced: true,
  },
  'p2wsh-multi': {
    id: 'p2wsh-multi',
    label: 'Native SegWit multisig',
    short: 'P2WSH',
    bip: 'BIP48',
    exposure: 'spend',
    description: 'Multisig addresses starting with bc1q / tb1q (longer than single-key ones). Only a hash of the script is on-chain until the first spend reveals every cosigner key.',
    multisig: true,
  },
  'p2sh-p2wsh-multi': {
    id: 'p2sh-p2wsh-multi',
    label: 'Nested SegWit multisig',
    short: 'P2SH-P2WSH',
    bip: 'BIP48',
    exposure: 'spend',
    description: 'Multisig addresses starting with 3 / 2. The first spend reveals every cosigner key.',
    multisig: true,
  },
  'p2sh-multi': {
    id: 'p2sh-multi',
    label: 'Legacy multisig',
    short: 'P2SH',
    bip: 'BIP45',
    exposure: 'spend',
    description: 'Legacy multisig addresses starting with 3 / 2. The first spend reveals every cosigner key.',
    multisig: true,
  },
  p2sh: {
    id: 'p2sh',
    label: 'Script hash',
    short: 'P2SH',
    bip: 'BIP16',
    exposure: 'spend',
    description: 'Pasted addresses starting with 3 / 2. They can be nested SegWit, multisig or another script; the first spend shows which.',
    hashedScript: true,
  },
  p2wsh: {
    id: 'p2wsh',
    label: 'SegWit script hash',
    short: 'P2WSH',
    bip: 'BIP141',
    exposure: 'spend',
    description: 'Pasted long bc1q / tb1q addresses, usually multisig. The first spend reveals the script and its keys.',
    hashedScript: true,
  },
};

/** Multisig types come from the pasted descriptor, so they are not in SCRIPT_ORDER. */
export const isMultisigType = (t: ScriptType): t is MultisigScriptType => SCRIPT_TYPES[t].multisig === true;

export const SCRIPT_ORDER: ScriptType[] = ['p2wpkh', 'p2tr', 'p2sh-p2wpkh', 'p2pkh', 'p2pk', 'p2pkh-u', 'p2pk-u'];
