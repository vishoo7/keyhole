import { createBase58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2.js';
import { wordlist } from '@scure/bip39/wordlists/english.js';

/**
 * Recognises secrets that people sometimes paste where a public key belongs:
 * recovery phrases, WIF and raw hex private keys, and extended private keys.
 * Runs on every keystroke and paste, so it must never match a real public key,
 * descriptor or address.
 */

export type SecretKind = 'seed' | 'wif' | 'hex' | 'xprv';

const b58c = createBase58check(sha256);
const WORDS = new Set(wordlist);

/** Three recovery-phrase words already give away part of a seed; xpubs and descriptors never contain spaces. */
const MIN_SEED_WORDS = 3;

function looksLikeSeed(text: string): boolean {
  // Accept numbered lists ("1. abandon 2. ability") and comma separated words.
  const tokens = text
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((t) => t.replace(/^\d+[.):]?|[.):]$/g, ''))
    .filter(Boolean);
  if (tokens.length < MIN_SEED_WORDS) return false;
  const hits = tokens.filter((t) => WORDS.has(t)).length;
  return hits >= MIN_SEED_WORDS && hits / tokens.length >= 0.75;
}

/** Wallet Import Format: 0x80 (mainnet) or 0xef (test) + 32-byte key + optional 0x01 compression flag. */
function isWif(token: string): boolean {
  if (token.length < 51 || token.length > 52) return false;
  try {
    const raw = b58c.decode(token);
    return (raw[0] === 0x80 || raw[0] === 0xef) && (raw.length === 33 || (raw.length === 34 && raw[33] === 0x01));
  } catch {
    return false;
  }
}

/**
 * xprv / yprv / zprv / tprv / uprv / vprv and multisig variants, also while still being typed.
 * Only at the start of a token: "…xprv…" can occur by chance inside a real xpub.
 */
const XPRV = /(^|[\s(\[\]{},'":=])[xyztuvYZUV]prv[1-9A-HJ-NP-Za-km-z]{4,}/;

export function detectSecret(text: string): SecretKind | null {
  const input = text.trim();
  if (!input) return null;
  if (XPRV.test(input)) return 'xprv';
  if (looksLikeSeed(input)) return 'seed';
  // Check every base58 / hex run, so a key inside a descriptor such as wpkh(L…) is caught too.
  for (const run of input.match(/[1-9A-HJ-NP-Za-km-z]{51,52}/g) ?? []) {
    if (isWif(run)) return 'wif';
  }
  if (/(^|[^0-9a-f])(0x)?[0-9a-f]{64}($|[^0-9a-f])/i.test(input)) return 'hex';
  return null;
}

export const SECRET_LABEL: Record<SecretKind, string> = {
  seed: 'a recovery phrase',
  wif: 'a private key',
  hex: 'a private key',
  xprv: 'an extended private key',
};
