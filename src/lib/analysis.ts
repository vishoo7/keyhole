import type { AddressStats } from './backends/types';
import type { DerivedAddress } from './derive';
import { SCRIPT_TYPES } from './scriptTypes';

/**
 * danger  – public key is on-chain AND coins are still sitting behind it
 * latent  – reused and still funded, key not yet revealed: the next spend exposes the rest
 * reused  – received more than once, now empty: key usually on-chain, nothing behind it yet, but likely to be paid again
 * clean   – received once (if spent, its key is on-chain but nothing is behind it)
 */
export type Risk = 'danger' | 'latent' | 'reused' | 'clean';

export interface Analysis {
  reused: boolean;
  keyRevealed: boolean;
  revealedBy: 'output' | 'spend' | null;
  risk: Risk;
  headline: string;
  detail: string;
}

export interface AnalysisOptions {
  /** treat Taproot output keys as exposed public keys (quantum threat model) */
  taprootExposed: boolean;
}

export function analyze(a: DerivedAddress, s: AddressStats, opts: AnalysisOptions): Analysis {
  const def = SCRIPT_TYPES[a.scriptType];
  const reused = s.fundedTxoCount > 1;
  const outputExposed = def.exposure === 'output' && (a.scriptType !== 'p2tr' || opts.taprootExposed);
  const spendExposed = s.spentTxoCount > 0;
  const keyRevealed = outputExposed || spendExposed;
  const revealedBy = outputExposed ? 'output' : spendExposed ? 'spend' : null;
  const funded = s.balance > 0;

  // With the Taproot setting off, the output key is on-chain but deliberately not counted as exposure.
  const taprootOptOut = a.scriptType === 'p2tr' && !opts.taprootExposed;

  let risk: Risk;
  let headline: string;
  let detail: string;

  if (keyRevealed && funded) {
    risk = 'danger';
    headline = revealedBy === 'output' ? `Funded ${def.short} output — key public` : 'Funds behind a revealed public key';
    detail =
      revealedBy === 'output'
        ? `${def.short} puts the public key directly in the output, so anyone can see it while these coins remain. Move them to a fresh address of a hashed type, such as native SegWit (bc1q…).`
        : 'This address has already been spent from, which published its public key, and it still holds coins. Move the remaining balance to a fresh address that has never been spent from.';
  } else if (reused && funded) {
    risk = 'latent';
    headline = 'Reused and still funded';
    detail = taprootOptOut
      ? 'The address received several payments and still holds coins. Its Taproot output key is on-chain, which you have chosen not to count as exposed. Spend all of its coins together, and don\'t receive to it again.'
      : 'The address received several payments and still holds coins. Its public key is not on-chain yet, but the first spend reveals it. Spend all of its coins in the same transaction (your wallet’s coin control lets you select them) so nothing stays behind, and don\'t receive to it again.';
  } else if (reused) {
    risk = 'reused';
    headline = keyRevealed ? 'Reused, empty — key public' : 'Reused, empty';
    detail = keyRevealed
      ? 'Received more than once and spent, so its public key is on-chain. Nothing is at risk while it stays empty, but it has been paid repeatedly, so it may be paid again, and anything sent to it would be exposed. Stop sharing this address and replace it wherever it is saved.'
      : 'Received more than once and now empty. Anything sent to it again would be exposed once spent. Stop sharing this address and replace it wherever it is saved.';
  } else {
    risk = 'clean';
    headline = funded ? 'Single use, unspent' : 'Single use';
    detail = funded
      ? taprootOptOut
        ? 'Received once and not spent yet. Its Taproot output key is on-chain, which you have chosen not to count as exposed.'
        : 'Received once and not spent yet — the public key is still hidden behind a hash.'
      : 'Received once and spent. Its public key is on-chain but nothing is left behind it. Don\'t receive to this address again.';
  }

  if (def.multisig) {
    headline = forMultisig(headline);
    detail = forMultisig(detail);
  }
  return { reused, keyRevealed, revealedBy, risk, headline, detail };
}

/** A multisig address hides, and its first spend reveals, every cosigner key at once. */
const MULTISIG_WORDING: [string, string][] = [
  ['Funds behind a revealed public key', 'Funds behind revealed cosigner keys'],
  ['which published its public key', 'which published every cosigner’s public key'],
  ['Its public key is not on-chain yet, but the first spend reveals it.', 'Its cosigners’ public keys are not on-chain yet, but the first spend reveals all of them.'],
  ['so its public key is on-chain', 'so its cosigners’ public keys are on-chain'],
  ['the public key is still hidden behind a hash', 'the cosigners’ public keys are still hidden behind a hash'],
  ['Its public key is on-chain but nothing is left behind it.', 'Its cosigners’ public keys are on-chain but nothing is left behind them.'],
];

function forMultisig(text: string): string {
  for (const [from, to] of MULTISIG_WORDING) text = text.replace(from, to);
  return text;
}

export const RISK_ORDER: Record<Risk, number> = { danger: 0, latent: 1, reused: 2, clean: 3 };
