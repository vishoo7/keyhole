import { useEffect, useState } from 'react';
import NumberFlow from '@number-flow/react';
import { NETWORKS } from '../lib/networks';
import { branchLabel } from '../lib/scanner';
import { SCRIPT_TYPES } from '../lib/scriptTypes';
import { duration } from '../lib/format';
import { stopScan, useScan } from '../state/scan';
import { Icon } from './ui';

const PHASE_TEXT = {
  idle: '',
  connecting: 'Connecting',
  scanning: 'Scanning',
  done: 'Scan complete',
  stopped: 'Stopped',
  error: 'Failed',
} as const;

function useElapsed() {
  const elapsedMs = useScan((s) => s.elapsedMs);
  const runStartedAt = useScan((s) => s.runStartedAt);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!runStartedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [runStartedAt]);
  return elapsedMs + (runStartedAt ? Math.max(0, now - runStartedAt) : 0);
}

export function ScanProgress({ onReport }: { onReport: () => void }) {
  const phase = useScan((s) => s.phase);
  const error = useScan((s) => s.error);
  const branches = useScan((s) => s.branches);
  const order = useScan((s) => s.branchOrder);
  const gap = useScan((s) => s.gap);
  const found = useScan((s) => s.found.length);
  const queries = useScan((s) => s.queries);
  const tip = useScan((s) => s.tip);
  const network = useScan((s) => s.network);
  const backendLabel = useScan((s) => s.backendLabel);
  const throttledAt = useScan((s) => s.throttledAt);
  const elapsed = useElapsed();
  const [showPaths, setShowPaths] = useState(true);

  const list = order.map((id) => branches[id]);
  const scanned = list.reduce((n, b) => n + b.scanned, 0);
  const active = phase === 'scanning' || phase === 'connecting';
  const throttled = active && throttledAt != null && Date.now() - throttledAt < 8000;

  return (
    <div className="progress-card">
      <div className="progress-top">
        <span className="phase">
          <span className="dot" data-phase={phase} />
          {PHASE_TEXT[phase]}
        </span>
        <div className="progress-stats num">
          <span>
            <b>
              <NumberFlow value={scanned} />
            </b>{' '}
            checked
          </span>
          <span>
            <b>
              <NumberFlow value={found} />
            </b>{' '}
            with activity
          </span>
          <span className="faint">{duration(elapsed)}</span>
        </div>
        <div className="progress-buttons no-print">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowPaths((v) => !v)}>
            {showPaths ? 'Hide' : 'Show'} {list[0]?.addresses ? 'types' : 'paths'}
          </button>
          {active ? (
            <button type="button" className="btn btn-sm" onClick={stopScan}>
              Stop
            </button>
          ) : (
            <button type="button" className="btn btn-sm" onClick={onReport} disabled={phase === 'error' && found === 0}>
              <Icon.report /> Report
            </button>
          )}
        </div>
      </div>

      <div className="progress-meta faint" title={`${queries} requests`}>
        {NETWORKS[network].label} · {backendLabel}
        {tip ? ` · block ${tip.toLocaleString('en-US')}` : ''}
      </div>

      {throttled && (
        <div className="notice" data-tone="warn">
          <Icon.alert /> The server is rate limiting requests — slowing down and retrying automatically. Lower
          “Parallel requests” in settings or use your own server to go faster.
        </div>
      )}
      {error && (
        <div className="notice" data-tone="danger">
          <Icon.alert /> {error}
        </div>
      )}

      {showPaths && list.length > 0 && (
        <div className="branches">
          {list.map((b) => {
            const pct = b.status === 'done' ? 1 : Math.min(1, b.addresses ? b.next / b.addresses.length : b.unusedRun / gap);
            return (
              <div className="branch" key={b.id}>
                <span className="branch-name">
                  <b>{SCRIPT_TYPES[b.spec.scriptType].short}</b>
                  <span className="mono faint">{branchLabel(b)}</span>
                </span>
                <span className="num faint">
                  {b.used > 0 ? <span style={{ color: 'var(--text)' }}>{b.used} used · </span> : null}
                  {b.scanned}
                </span>
                <div className="bar" data-status={b.status} title={b.addresses ? `${b.next} of ${b.addresses.length} checked` : `${b.unusedRun}/${gap} unused in a row`}>
                  <i style={{ transform: `scaleX(${b.status === 'queued' ? 0 : Math.max(0.02, pct)})` }} />
                </div>
                {b.error && <span className="branch-err">{b.error}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
