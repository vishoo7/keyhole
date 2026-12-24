import { analyze, RISK_ORDER, type Analysis, type AnalysisOptions, type Risk } from './analysis';
import { formatBtc, duration } from './format';
import { NETWORKS, type NetworkId } from './networks';
import type { BranchState, FoundAddress } from './scanner';
import { branchLabel } from './scanner';
import { SCRIPT_TYPES, type ScriptType } from './scriptTypes';
import type { ParsedXpub } from './xpub';

export interface Row extends FoundAddress {
  analysis: Analysis;
}

export function analyzeAll(found: FoundAddress[], opts: AnalysisOptions): Row[] {
  return found
    .map((f) => ({ ...f, analysis: analyze(f, f.stats, opts) }))
    .sort(
      (a, b) =>
        RISK_ORDER[a.analysis.risk] - RISK_ORDER[b.analysis.risk] ||
        b.stats.balance - a.stats.balance ||
        b.stats.fundedTxoCount - a.stats.fundedTxoCount,
    );
}

export interface Summary {
  used: number;
  reused: number;
  danger: number;
  latent: number;
  revealed: number;
  totalBalance: number;
  dangerBalance: number;
  latentBalance: number;
  scanned: number;
  byType: { type: ScriptType; used: number; reused: number; danger: number; balance: number }[];
  counts: Record<Risk, number>;
}

export function summarize(rows: Row[], branches: BranchState[]): Summary {
  const counts: Record<Risk, number> = { danger: 0, latent: 0, reused: 0, clean: 0 };
  const byTypeMap = new Map<ScriptType, Summary['byType'][number]>();
  let totalBalance = 0;
  let dangerBalance = 0;
  let latentBalance = 0;
  let revealed = 0;
  for (const r of rows) {
    counts[r.analysis.risk]++;
    totalBalance += r.stats.balance;
    if (r.analysis.risk === 'danger') dangerBalance += r.stats.balance;
    if (r.analysis.risk === 'latent') latentBalance += r.stats.balance;
    if (r.analysis.keyRevealed) revealed++;
    let t = byTypeMap.get(r.scriptType);
    if (!t) byTypeMap.set(r.scriptType, (t = { type: r.scriptType, used: 0, reused: 0, danger: 0, balance: 0 }));
    t.used++;
    if (r.analysis.reused) t.reused++;
    if (r.analysis.risk === 'danger') t.danger++;
    t.balance += r.stats.balance;
  }
  return {
    used: rows.length,
    reused: rows.filter((r) => r.analysis.reused).length,
    danger: counts.danger,
    latent: counts.latent,
    revealed,
    totalBalance,
    dangerBalance,
    latentBalance,
    scanned: branches.reduce((n, b) => n + b.scanned, 0),
    byType: [...byTypeMap.values()].sort((a, b) => b.used - a.used),
    counts,
  };
}

/** Shown with every result of an address check, since a clean result is easy to read as a clean wallet. */
export const ADDRESS_SCOPE =
  'Only the addresses you pasted were checked, not the rest of the wallet. The same public key could also be exposed through another address type. To check a whole wallet, scan its extended public key or descriptor.';

export interface ReportInput {
  /** null when pasted addresses were checked instead of a wallet */
  xpub: ParsedXpub | null;
  network: NetworkId;
  backendLabel: string;
  gap: number;
  elapsedMs: number;
  finishedAt: number | null;
  branches: BranchState[];
  rows: Row[];
  summary: Summary;
  taprootExposed: boolean;
}

/** `pasted`: the scan checked a list of addresses rather than a wallet */
export function verdict(s: Summary, pasted = false): { tone: 'danger' | 'warn' | 'ok' | 'empty'; title: string; body: string } {
  if (s.used === 0)
    return {
      tone: 'empty',
      title: 'No activity found',
      body: pasted
        ? `${s.scanned === 1 ? 'This address has' : 'These addresses have'} never received coins on this network, so no public key has been revealed by ${s.scanned === 1 ? 'it' : 'them'}.`
        : 'None of the scanned addresses have ever received coins. Check the network and derivation paths, or raise the gap limit.',
    };
  if (s.danger > 0) {
    // Taproot and P2PK show their key as soon as they are funded, so a fresh address of the same type is no fix.
    const outputTypes = s.byType.some((t) => t.danger > 0 && SCRIPT_TYPES[t.type].exposure === 'output');
    return {
      tone: 'danger',
      title: `${s.danger} ${s.danger === 1 ? 'address has' : 'addresses have'} funds behind an exposed public key`,
      body:
        'Anyone can see the public key for these coins, which is what a future quantum computer would need to steal them. ' +
        'Move them to fresh addresses that have never been spent from, spending every coin of an exposed address in the same transaction (select them with your wallet’s coin control).' +
        (outputTypes ? ' Taproot and P2PK addresses show their key as soon as they are funded, so move those coins to native SegWit (bc1q…).' : ''),
    };
  }
  if (s.latent > 0)
    return {
      tone: 'warn',
      title: `${s.latent} reused ${s.latent === 1 ? 'address still holds' : 'addresses still hold'} funds`,
      body: 'Nothing is exposed yet, but the first spend from a reused address reveals its public key while its other coins stay behind. Use your wallet’s coin control to spend all of an address’s coins in the same transaction, and stop receiving to it.',
    };
  if (s.reused > 0)
    return {
      tone: 'warn',
      title: `${s.reused} reused ${s.reused === 1 ? 'address' : 'addresses'}, no funds at risk`,
      body: `${s.reused === 1 ? 'It is' : 'They are'} empty, but ${s.reused === 1 ? 'its public key is' : 'their public keys are'} already on-chain and ${s.reused === 1 ? 'it has' : 'they have'} been paid more than once. Anything sent there again would be exposed, so stop sharing ${s.reused === 1 ? 'it' : 'them'} and replace ${s.reused === 1 ? 'it' : 'them'} wherever ${s.reused === 1 ? 'it is' : 'they are'} saved, such as exchange withdrawals or a donation page.`,
    };
  return {
    tone: 'ok',
    title: 'No funds behind exposed keys, no reuse',
    body: 'Every address with activity was used once, and no coins sit behind a public key that is on-chain. Keep receiving to fresh addresses.',
  };
}

export const RISK_LABEL: Record<Risk, string> = {
  danger: 'In danger',
  latent: 'Reused · funded',
  reused: 'Reused · empty',
  clean: 'Clean',
};

/** The public key(s) an address exposes once revealed; empty for a pasted address, except Taproot. */
export const exposedKey = (r: Row): string =>
  r.scriptType === 'p2tr' ? r.taprootOutputKey! : r.publicKeys ? r.publicKeys.join('\n') : r.publicKey;

export function toMarkdown(i: ReportInput): string {
  const v = verdict(i.summary, !i.xpub);
  const net = NETWORKS[i.network];
  const s = i.summary;
  const L: string[] = [];
  L.push(`# Keyhole report: exposed public keys and address reuse`, '');
  L.push(`**${v.title}.** ${v.body}`, '');
  if (!i.xpub) L.push(ADDRESS_SCOPE, '');
  L.push(`| | |`, `|---|---|`);
  const ms = i.xpub?.multisig;
  if (!i.xpub) {
    L.push(`| Checked | Pasted addresses |`);
  } else if (ms) {
    L.push(`| Wallet | ${ms.m}-of-${ms.cosigners.length} ${ms.sorted ? 'sortedmulti' : 'multi'}, ${SCRIPT_TYPES[ms.scriptType].label} (wallet id ${i.xpub.fingerprint}) |`);
    ms.cosigners.forEach((c, k) =>
      L.push(`| Cosigner ${k + 1} | \`${c.prefix}…${c.key.slice(-8)}\`${c.originFingerprint ? ` (master fingerprint ${c.originFingerprint})` : ''} |`),
    );
  } else {
    L.push(`| Key | \`${i.xpub.prefix}…${i.xpub.key.slice(-8)}\` (fingerprint ${i.xpub.fingerprint}) |`);
  }
  L.push(`| Network | ${net.label} |`);
  L.push(`| Backend | ${i.backendLabel} |`);
  if (i.xpub) L.push(`| Gap limit | ${i.gap} |`);
  L.push(`| Addresses checked | ${s.scanned.toLocaleString('en-US')} in ${duration(i.elapsedMs)} |`);
  L.push(`| Finished | ${i.finishedAt ? new Date(i.finishedAt).toISOString() : '—'} |`, '');
  L.push(`## Totals`, '');
  L.push(`- Addresses with activity: **${s.used}**`);
  L.push(`- Reused addresses: **${s.reused}**`);
  L.push(`- Funds behind an exposed key: **${s.danger}** addresses, **${formatBtc(s.dangerBalance)}**`);
  L.push(`- Reused & funded (key still hidden, exposed by the next spend): **${s.latent}** addresses, ${formatBtc(s.latentBalance)}`);
  L.push(`- Total balance found: ${formatBtc(s.totalBalance)}`, '');
  const flagged = i.rows.filter((r) => r.analysis.risk !== 'clean');
  if (flagged.length) {
    L.push(`## Flagged addresses`, '');
    L.push(`| Status | Type | Path | Address | Txs | Received | Balance | Exposed key |`);
    L.push(`|---|---|---|---|---:|---:|---:|---|`);
    for (const r of flagged) {
      L.push(
        `| ${RISK_LABEL[r.analysis.risk]} | ${SCRIPT_TYPES[r.scriptType].short} | ${r.path || '—'} | \`${r.address}\` | ${r.stats.txCount} | ${r.stats.fundedTxoCount}× | ${formatBtc(r.stats.balance)} | ${!r.analysis.keyRevealed ? '—' : exposedKey(r) ? '`' + exposedKey(r).replace(/\n/g, ' ') + '`' : 'yes, in the spending transaction'} |`,
      );
    }
    L.push('');
  }
  L.push(i.xpub ? `## Paths scanned` : `## Addresses checked`, '');
  L.push(`| Type | Path | Checked | Used | Last used | Status |`, `|---|---|---:|---:|---:|---|`);
  for (const b of i.branches) {
    L.push(
      `| ${SCRIPT_TYPES[b.spec.scriptType].short} | ${branchLabel(b)} | ${b.scanned} | ${b.used} | ${!b.addresses && b.lastUsed >= 0 ? b.lastUsed : '—'} | ${b.status}${b.error ? ` (${b.error})` : ''} |`,
    );
  }
  L.push('', `_Taproot output keys counted as exposed: ${i.taprootExposed ? 'yes' : 'no'}._`);
  return L.join('\n');
}

export function toCSV(rows: Row[]): string {
  const head = [
    'status', 'script_type', 'path', 'address', 'tx_count', 'received_count', 'spent_count',
    'received_sats', 'balance_sats', 'key_revealed', 'revealed_by', 'public_key', 'taproot_output_key',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      r.analysis.risk, r.scriptType, r.path, r.address, r.stats.txCount, r.stats.fundedTxoCount,
      r.stats.spentTxoCount, r.stats.fundedSum, r.stats.balance, r.analysis.keyRevealed,
      r.analysis.revealedBy ?? '', r.publicKey, r.taprootOutputKey ?? '',
    ].map(esc).join(','),
  );
  return [head.join(','), ...lines].join('\n');
}

export function toJSON(i: ReportInput): string {
  return JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      network: i.network,
      backend: i.backendLabel,
      gap: i.xpub ? i.gap : undefined,
      scope: i.xpub ? undefined : ADDRESS_SCOPE,
      key: !i.xpub
        ? undefined
        : i.xpub.multisig
        ? {
            multisig: true,
            threshold: i.xpub.multisig.m,
            sorted: i.xpub.multisig.sorted,
            scriptType: i.xpub.multisig.scriptType,
            walletId: i.xpub.fingerprint,
            cosigners: i.xpub.multisig.cosigners.map((c) => ({ fingerprint: c.originFingerprint, origin: c.originPath })),
          }
        : { prefix: i.xpub.prefix, fingerprint: i.xpub.fingerprint, origin: i.xpub.originPath },
      verdict: verdict(i.summary, !i.xpub),
      summary: i.summary,
      branches: i.branches.map(({ addresses, ...b }) => ({ ...b, path: addresses ? undefined : branchLabel(b), pasted: addresses?.length })),
      addresses: i.rows.map((r) => ({
        status: r.analysis.risk,
        scriptType: r.scriptType,
        path: r.path || undefined,
        address: r.address,
        stats: r.stats,
        keyRevealed: r.analysis.keyRevealed,
        revealedBy: r.analysis.revealedBy,
        publicKey: r.publicKeys ? undefined : r.publicKey || undefined,
        publicKeys: r.publicKeys,
        multisigScript: r.multisigScript,
        taprootOutputKey: r.taprootOutputKey,
      })),
    },
    null,
    2,
  );
}

export function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
