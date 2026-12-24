import { Fragment, memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Tabs } from '@base-ui/react/tabs';
import { Virtuoso } from 'react-virtuoso';
import type { Risk } from '../lib/analysis';
import type { HistoryItem } from '../lib/backends/types';
import { formatBtc, pluralize } from '../lib/format';
import { NETWORKS } from '../lib/networks';
import { exposedKey, type Row } from '../lib/report';
import { SCRIPT_TYPES } from '../lib/scriptTypes';
import { getBackend, useScan } from '../state/scan';
import { useSettings } from '../state/settings';
import { CopyButton, Icon, MiddleTruncate, RiskBadge } from './ui';

type Filter = 'all' | 'danger' | 'reused' | 'clean';

const matches = (f: Filter, r: Row) =>
  f === 'all' ||
  (f === 'danger' && r.analysis.risk === 'danger') ||
  (f === 'reused' && r.analysis.reused) ||
  (f === 'clean' && r.analysis.risk === 'clean');

export function Results({ rows }: { rows: Row[] }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim().toLowerCase());
  const [open, setOpen] = useState<Set<string>>(new Set());

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: rows.length, danger: 0, reused: 0, clean: 0 };
    for (const r of rows) for (const f of ['danger', 'reused', 'clean'] as const) if (matches(f, r)) c[f]++;
    return c;
  }, [rows]);

  const visible = useMemo(
    () =>
      rows.filter(
        (r) =>
          matches(filter, r) &&
          (!query || r.address.toLowerCase().includes(query) || r.path.includes(query) || r.publicKey.includes(query)),
      ),
    [rows, filter, query],
  );

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section>
      <div className="section-head">
        <h2>Addresses that ever held funds</h2>
        <span className="faint num" style={{ fontSize: 12.5 }}>
          sorted by risk, then balance
        </span>
      </div>
      <div className="toolbar">
        <Tabs.Root value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <Tabs.List className="tabs">
            {(
              [
                ['all', 'All'],
                ['danger', 'In danger'],
                ['reused', 'Reused'],
                ['clean', 'Clean'],
              ] as const
            ).map(([v, label]) => (
              <Tabs.Tab key={v} value={v} className="tab">
                {label} <span className="count">{counts[v]}</span>
              </Tabs.Tab>
            ))}
            <Tabs.Indicator className="tab-indicator" />
          </Tabs.List>
        </Tabs.Root>
        <input
          className="search"
          placeholder="Filter by address, path or key"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          spellCheck={false}
        />
      </div>

      <div className="list">
        <div className="list-head">
          <span>Status</span>
          <span>Type</span>
          <span>Address</span>
          <span className="r">Txs</span>
          <span className="r">Received</span>
          <span className="r">Balance</span>
          <span />
        </div>
        {visible.length === 0 ? (
          <div className="empty">
            {rows.length === 0 ? 'Addresses with on-chain activity will appear here as they are found.' : 'Nothing matches this filter.'}
          </div>
        ) : (
          <Virtuoso
            useWindowScroll
            data={visible}
            computeItemKey={(_, r) => r.branchId + r.index}
            increaseViewportBy={400}
            itemContent={(_, r) => {
              const id = r.branchId + r.index;
              return <AddressRow row={r} open={open.has(id)} onToggle={() => toggle(id)} />;
            }}
          />
        )}
      </div>
    </section>
  );
}

const RISK_FOR_FILTER: Record<Risk, string> = { danger: 'danger', latent: 'latent', reused: 'reused', clean: 'clean' };

const AddressRow = memo(function AddressRow({ row: r, open, onToggle }: { row: Row; open: boolean; onToggle: () => void }) {
  const unit = useSettings((s) => s.unit);
  const network = useScan((s) => s.network);
  const def = SCRIPT_TYPES[r.scriptType];
  const explorer = NETWORKS[network].explorer;
  const exposed = exposedKey(r);
  const link = r.hasAddressFormat ? `${explorer}/address/${r.address}` : null;

  return (
    <div className="row" data-risk={RISK_FOR_FILTER[r.analysis.risk]} data-open={open}>
      <div
        className="row-main"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        <RiskBadge risk={r.analysis.risk} />
        <span className="type-tag">
          {def.short}
          {r.path && <small className="mono">{r.path}</small>}
        </span>
        <span className="row-addr">
          <MiddleTruncate className="mono" text={r.address} />
          <small>{r.analysis.headline}</small>
        </span>
        <span className="r num">{r.stats.txCount.toLocaleString('en-US')}</span>
        <span className="r num" title={`Received ${r.stats.fundedTxoCount} outputs, spent ${r.stats.spentTxoCount}`}>
          {r.stats.fundedTxoCount}×
        </span>
        <span className="r num mono" style={{ color: r.stats.balance > 0 ? 'var(--text)' : 'var(--text-3)' }}>
          {formatBtc(r.stats.balance, unit)}
        </span>
        <span className="row-actions">
          <CopyButton value={r.address} label={r.hasAddressFormat ? 'Copy address' : 'Copy script key'} />
          {r.analysis.keyRevealed && exposed && (
            <CopyButton value={exposed} label={r.publicKeys ? 'Copy cosigner public keys' : 'Copy public key'} icon="key" />
          )}
          <Icon.chevron />
        </span>
      </div>
      {open && <RowDetail r={r} exposed={exposed} link={link} explorer={explorer} unit={unit} />}
    </div>
  );
});

function RowDetail({
  r,
  exposed,
  link,
  explorer,
  unit,
}: {
  r: Row;
  exposed: string;
  link: string | null;
  explorer: string;
  unit: 'btc' | 'sats';
}) {
  const [hist, setHist] = useState<HistoryItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const def = SCRIPT_TYPES[r.scriptType];
  useEffect(() => {
    const b = getBackend();
    if (!b) return;
    const ac = new AbortController();
    b.history(r, ac.signal)
      .then(setHist)
      .catch((e) => !ac.signal.aborted && setErr(e instanceof Error ? e.message : String(e)));
    return () => ac.abort();
  }, [r]);

  return (
    <div className="row-detail">
      <p className="detail-text" style={{ margin: 0 }}>
        {r.analysis.detail}
      </p>
      <dl className="kv">
        {r.hasAddressFormat && (
          <>
            <dt>Address</dt>
            <dd className="mono">{r.address}</dd>
            <CopyButton value={r.address} label="Copy address" />
          </>
        )}
        {r.publicKeys ? (
          <>
            {r.publicKeys.map((k, i) => (
              <Fragment key={k}>
                <dt>{`Cosigner key ${i + 1}`}</dt>
                <dd className="mono">{k}</dd>
                <CopyButton value={k} label={`Copy cosigner key ${i + 1}`} icon="key" />
              </Fragment>
            ))}
            <dt>Multisig script</dt>
            <dd className="mono">{r.multisigScript}</dd>
            <CopyButton value={r.multisigScript!} label="Copy multisig script" />
          </>
        ) : (r.scriptType === 'p2tr' ? r.taprootInternalKey : r.publicKey) ? (
          <>
            <dt>{r.scriptType === 'p2tr' ? 'Internal key' : 'Public key'}</dt>
            <dd className="mono">{r.scriptType === 'p2tr' ? r.taprootInternalKey : r.publicKey}</dd>
            <CopyButton value={r.scriptType === 'p2tr' ? r.taprootInternalKey! : r.publicKey} label="Copy public key" icon="key" />
          </>
        ) : null}
        {r.scriptType === 'p2tr' && (
          <>
            <dt>Output key (on-chain)</dt>
            <dd className="mono">{exposed}</dd>
            <CopyButton value={exposed} label="Copy output key" icon="key" />
          </>
        )}
        <dt>scriptPubKey</dt>
        <dd className="mono">{r.scriptPubKey}</dd>
        <CopyButton value={r.scriptPubKey} label="Copy script" />
        <dt>{r.publicKeys ? 'Keys on-chain' : 'Key on-chain'}</dt>
        <dd>
          {r.analysis.revealedBy === 'output'
            ? 'Yes — part of the output script'
            : r.analysis.revealedBy === 'spend'
              ? `Yes — ${r.publicKeys ? 'all of them, ' : ''}revealed by ${pluralize(r.stats.spentTxoCount, 'spend')}`
              : r.publicKeys
                ? 'No — only a hash of the multisig script is public'
                : def.hashedScript
                  ? 'No — only a hash of its script is public'
                  : 'No — only its hash is public'}
        </dd>
        <span />
        <dt>Activity</dt>
        <dd className="num">
          {pluralize(r.stats.txCount, 'transaction')}, received {formatBtc(r.stats.fundedSum, unit)} in{' '}
          {pluralize(r.stats.fundedTxoCount, 'output')}, spent {r.stats.spentTxoCount}
          {r.stats.mempoolTxCount > 0 && ` · ${r.stats.mempoolTxCount} unconfirmed`}
          {r.stats.partial && ' · history truncated, counts are lower bounds'}
        </dd>
        <span />
      </dl>
      <div className="history">
        {link && (
          <a href={link} target="_blank" rel="noreferrer">
            Open in explorer <Icon.external />
          </a>
        )}
        {err && <span className="input-error">{err}</span>}
        {!hist && !err && <span className="faint">Loading transactions…</span>}
        {hist?.slice(0, 40).map((h) => (
          <a key={h.txid} href={`${explorer}/tx/${h.txid}`} target="_blank" rel="noreferrer" className="mono" title={h.txid}>
            {h.txid.slice(0, 8)}…
            {h.height ? <span className="faint"> #{h.height}</span> : <span className="faint"> mempool</span>}
          </a>
        ))}
        {hist && hist.length > 40 && <span className="faint">+{hist.length - 40} more</span>}
      </div>
    </div>
  );
}
