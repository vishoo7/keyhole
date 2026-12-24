import { useMemo, useRef, useState } from 'react';
import { Toaster } from 'sonner';
import NumberFlow from '@number-flow/react';
import { NETWORKS } from './lib/networks';
import { formatBtc } from './lib/format';
import { ADDRESS_SCOPE, analyzeAll, summarize, type ReportInput } from './lib/report';
import { continueAddressCheck, resetScan, useScan } from './state/scan';
import { useSettings } from './state/settings';
import { XpubForm } from './components/XpubForm';
import { ScanProgress } from './components/ScanProgress';
import { Results } from './components/Results';
import { ContinuePanel } from './components/ContinuePanel';
import { ReportDialog } from './components/ReportDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { Icon } from './components/ui';
import { LearnMore } from './components/LearnMore';
import { ThemeButton } from './components/ThemeButton';
import { GitHubWithHint } from './components/LocalHint';
import { useTheme } from './state/theme';

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [themeHint, setThemeHint] = useState<string | null>(null);
  const hintTimer = useRef<number | undefined>(undefined);
  const showThemeHint = (hint: string) => {
    setThemeHint(hint);
    clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setThemeHint(null), 1600);
  };
  const resolvedTheme = useTheme((s) => s.resolved);
  const network = useSettings((s) => s.network);
  const backend = useSettings((s) => s.backend);
  const unit = useSettings((s) => s.unit);
  const taprootExposed = useSettings((s) => s.taprootExposed);

  const phase = useScan((s) => s.phase);
  const found = useScan((s) => s.found);
  const branches = useScan((s) => s.branches);
  const order = useScan((s) => s.branchOrder);
  const xpub = useScan((s) => s.xpub);
  const reportOpen = useScan((s) => s.reportOpen);

  const rows = useMemo(() => analyzeAll(found, { taprootExposed }), [found, taprootExposed]);
  const branchList = useMemo(() => order.map((id) => branches[id]), [order, branches]);
  const summary = useMemo(() => summarize(rows, branchList), [rows, branchList]);

  const reportInput: ReportInput | null = useMemo(() => {
    const s = useScan.getState();
    if (s.phase === 'idle') return null;
    return {
      xpub,
      network: s.network,
      backendLabel: s.backendLabel,
      gap: s.gap,
      elapsedMs: s.elapsedMs,
      finishedAt: s.finishedAt,
      branches: branchList,
      rows,
      summary,
      taprootExposed,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xpub, rows, summary, branchList, taprootExposed, reportOpen, phase]);

  const started = phase !== 'idle';
  const finished = phase === 'done' || phase === 'stopped' || phase === 'error';
  const net = NETWORKS[network];
  const pasted = started && !xpub;
  const unfinished = branchList.some((b) => b.status !== 'done');

  return (
    <>
      <div className="shell">
        <header className="topbar">
          <div className="brand">
            <ThemeButton onChange={showThemeHint} />
            <button type="button" className="brand-name" onClick={() => { resetScan(); window.scrollTo({ top: 0 }); }}>
              Keyhole
            </button>
            <span className="brand-sub" key={themeHint ?? 'sub'} data-hint={themeHint ? true : undefined}>
              {themeHint ?? 'Bitcoin public key exposure scanner'}
            </span>
          </div>
          <div className="topbar-actions">
            {started && (
              <button
                type="button"
                className="net-pill"
                data-test={net.isTest}
                onClick={() => setSettingsOpen(true)}
                title="Change network and data source"
              >
                <span className="dot" />
                {net.label} · {backend === 'esplora' ? 'Esplora' : 'Electrum'}
              </button>
            )}
            {started && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={resetScan}>
                New scan
              </button>
            )}
            <button type="button" className="btn btn-sm btn-ghost" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
              <Icon.settings /> <span className="btn-label">Settings</span>
            </button>
            <GitHubWithHint show={!started} />
          </div>
        </header>

        {!started && (
          <div className="hero">
            <h1>Find coins sitting behind exposed public keys.</h1>
            <p>
              A large enough quantum computer could spend coins whose public key is visible on-chain. Paste your wallet's
              extended public key to find those coins, and the reused addresses that could expose more. You can also
              check single addresses.
            </p>
          </div>
        )}

        <div className={started ? 'section' : undefined}>
          <XpubForm landing={!started} onOpenSettings={() => setSettingsOpen(true)} />
        </div>

        {started && (
          <>
            <div className="section">
              <ScanProgress onReport={() => useScan.setState({ reportOpen: true })} />
            </div>

            <div className="stats">
              <div className="stat">
                <span className="stat-label">Addresses with activity</span>
                <span className="stat-value">
                  <NumberFlow value={summary.used} />
                </span>
                <span className="stat-sub">of {summary.scanned.toLocaleString('en-US')} checked</span>
              </div>
              <div className="stat" data-tone="warn" data-active={summary.reused > 0}>
                <span className="stat-label">Reused addresses</span>
                <span className="stat-value">
                  <NumberFlow value={summary.reused} />
                </span>
                <span className="stat-sub">
                  {summary.latent > 0 ? `${summary.latent} still funded, exposed by the next spend` : 'received more than once'}
                </span>
              </div>
              <div className="stat" data-tone="danger" data-active={summary.danger > 0}>
                <span className="stat-label">
                  <Icon.alert /> In danger
                </span>
                <span className="stat-value">
                  <NumberFlow value={summary.danger} />
                </span>
                <span className="stat-sub">funded with an exposed key</span>
              </div>
              <div className="stat" data-tone="danger" data-active={summary.dangerBalance > 0}>
                <span className="stat-label">Balance at risk</span>
                <span className="stat-value stat-value-amount">
                  <NumberFlow
                    value={unit === 'btc' ? summary.dangerBalance / 1e8 : summary.dangerBalance}
                    format={unit === 'btc' ? { minimumFractionDigits: 8, maximumFractionDigits: 8 } : undefined}
                  />
                  <small>{unit === 'btc' ? 'BTC' : 'sat'}</small>
                </span>
                <span className="stat-sub">of {formatBtc(summary.totalBalance, unit)} found</span>
              </div>
            </div>

            {pasted && (
              <div className="notice scope-note">
                <Icon.alert />
                <span>{ADDRESS_SCOPE}</span>
                {finished && unfinished && (
                  <button type="button" className="btn btn-sm" onClick={continueAddressCheck}>
                    Continue
                  </button>
                )}
              </div>
            )}

            <Results rows={rows} />

            {finished && xpub && <ContinuePanel key={useScan.getState().runs} />}
          </>
        )}

        <LearnMore />

        <footer className="footer">
          <Icon.shield />
          Runs locally in your browser.
        </footer>
      </div>

      <ReportDialog
        open={reportOpen}
        onOpenChange={(o) => useScan.setState({ reportOpen: o })}
        input={reportInput}
        unit={unit}
      />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      <Toaster position="bottom-right" richColors closeButton theme={resolvedTheme} />
    </>
  );
}
