import { Dialog } from '@base-ui/react/dialog';
import { formatBtc, duration, pluralize } from '../lib/format';
import { NETWORKS } from '../lib/networks';
import { ADDRESS_SCOPE, download, exposedKey, toCSV, toJSON, toMarkdown, verdict, type ReportInput } from '../lib/report';
import { branchLabel } from '../lib/scanner';
import { SCRIPT_TYPES } from '../lib/scriptTypes';
import { CopyButton, Icon, MiddleTruncate, RiskBadge } from './ui';

export function ReportDialog({
  open,
  onOpenChange,
  input,
  unit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  input: ReportInput | null;
  unit: 'btc' | 'sats';
}) {
  if (!input) return null;
  const s = input.summary;
  const v = verdict(s, !input.xpub);
  const flagged = input.rows.filter((r) => r.analysis.risk !== 'clean');
  const stamp = new Date(input.finishedAt ?? Date.now()).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const base = `keyhole-report-${input.xpub?.fingerprint ?? 'addresses'}-${stamp}`;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup className="dialog dialog-wide">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="dialog-title">Scan report</Dialog.Title>
              <Dialog.Description className="dialog-desc meta-line">
                {input.xpub ? (
                  <span>
                    {input.xpub.prefix} · {input.xpub.multisig ? 'wallet id' : 'fingerprint'}{' '}
                    <span className="mono">{input.xpub.fingerprint}</span>
                  </span>
                ) : (
                  <span>Pasted addresses</span>
                )}
                <span>{NETWORKS[input.network].label}</span>
                <span>{input.backendLabel}</span>
                {input.xpub && <span>gap {input.gap}</span>}
                <span>
                  {pluralize(s.scanned, 'address', 'addresses')} in {duration(input.elapsedMs)}
                </span>
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-icon" aria-label="Close">
              <Icon.x />
            </Dialog.Close>
          </div>

          <div className="dialog-body">
            <div className="verdict" data-tone={v.tone}>
              <h3>{v.title}</h3>
              <p>{v.body}</p>
            </div>
            {!input.xpub && <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>{ADDRESS_SCOPE}</p>}

            <div className="report-grid">
              <div>
                <div className="l">With activity</div>
                <div className="v">{s.used}</div>
                <div className="s">of {s.scanned.toLocaleString('en-US')} checked</div>
              </div>
              <div>
                <div className="l">Reused</div>
                <div className="v" style={{ color: s.reused ? 'var(--reuse)' : undefined }}>
                  {s.reused}
                </div>
                <div className="s">
                  {s.latent > 0 ? `${s.latent} still funded, exposed by the next spend` : 'received more than once'}
                </div>
              </div>
              <div>
                <div className="l">In danger</div>
                <div className="v" style={{ color: s.danger ? 'var(--danger)' : undefined }}>
                  {s.danger}
                </div>
                <div className="s">funded with an exposed key</div>
              </div>
              <div>
                <div className="l">At risk</div>
                <div className="v" style={{ color: s.dangerBalance ? 'var(--danger)' : undefined }}>
                  {formatBtc(s.dangerBalance, unit).replace(/ (BTC|sat)$/, '')}
                  <small>{unit === 'btc' ? 'BTC' : 'sat'}</small>
                </div>
                <div className="s">of {formatBtc(s.totalBalance, unit)} found</div>
              </div>
            </div>

            {flagged.length > 0 && (
              <div>
                <h4 className="report-h">Flagged addresses</h4>
                <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th>{input.xpub ? 'Type · path' : 'Type'}</th>
                      <th>Address</th>
                      <th className="r">Received</th>
                      <th className="r">Balance</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {flagged.slice(0, 100).map((r) => (
                      <tr key={r.branchId + r.index}>
                        <td>
                          <RiskBadge risk={r.analysis.risk} />
                        </td>
                        <td>
                          {SCRIPT_TYPES[r.scriptType].short} <span className="mono faint">{r.path}</span>
                        </td>
                        <td className="td-addr">
                          <MiddleTruncate className="mono" text={r.address} />
                        </td>
                        <td className="r">{r.stats.fundedTxoCount}×</td>
                        <td className="r mono">{formatBtc(r.stats.balance, unit)}</td>
                        <td className="r">
                          {r.analysis.keyRevealed && exposedKey(r) && (
                            <CopyButton
                              value={exposedKey(r)}
                              label={r.publicKeys ? 'Copy cosigner public keys' : 'Copy public key'}
                              icon="key"
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                {flagged.length > 100 && (
                  <p className="faint" style={{ fontSize: 12 }}>
                    + {pluralize(flagged.length - 100, 'more address', 'more addresses')} in the exported report.
                  </p>
                )}
              </div>
            )}

            {s.byType.length > 0 && (
              <div>
                <h4 className="report-h">By script type</h4>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th className="r">Used</th>
                      <th className="r">Reused</th>
                      <th className="r">In danger</th>
                      <th className="r">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.byType.map((t) => (
                      <tr key={t.type}>
                        <td>
                          {SCRIPT_TYPES[t.type].label} <span className="faint">{SCRIPT_TYPES[t.type].short}</span>
                        </td>
                        <td className="r">{t.used}</td>
                        <td className="r">{t.reused}</td>
                        <td className="r">{t.danger}</td>
                        <td className="r mono">{formatBtc(t.balance, unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div>
              <h4 className="report-h">{input.xpub ? 'Paths scanned' : 'Addresses checked'}</h4>
              <div className="meta-line">
                {input.branches.map((b) => (
                  <span key={b.id}>
                    {SCRIPT_TYPES[b.spec.scriptType].short} <span className="mono">{branchLabel(b)}</span>{' '}
                    {b.scanned}
                    {b.used ? ` (${b.used} used)` : ''}
                    {b.status === 'error' ? ' · failed' : b.status === 'stopped' ? ' · stopped' : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="dialog-foot">
            <div className="grp">
              <button type="button" className="btn" onClick={() => download(`${base}.md`, toMarkdown(input), 'text/markdown')}>
                Markdown
              </button>
              <button type="button" className="btn" onClick={() => download(`${base}.csv`, toCSV(input.rows), 'text/csv')}>
                CSV
              </button>
              <button type="button" className="btn" onClick={() => download(`${base}.json`, toJSON(input), 'application/json')}>
                JSON
              </button>
              <CopyButton value={toMarkdown(input)} label="Copy report" className="btn" text="Copy" />
            </div>
            <Dialog.Close className="btn btn-primary">Done</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
