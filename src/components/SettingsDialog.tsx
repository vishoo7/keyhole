import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Select } from '@base-ui/react/select';
import { electrumPresetsFor, HAS_ELECTRUM_BRIDGE, NETWORKS, NETWORK_ORDER, type NetworkId } from '../lib/networks';
import { SCRIPT_ORDER, SCRIPT_TYPES } from '../lib/scriptTypes';
import { clampGap, MAX_GAP, useSettings } from '../state/settings';
import { makeBackend, useScan } from '../state/scan';
import { testServer } from '../lib/backends/check';
import type { ElectrumTarget } from '../lib/backends/electrum';
import { addServer, removeServer, serverKey, serverTitle } from '../lib/savedServers';
import { Check, Icon, Toggle } from './ui';

export function NetworkSelect({ value, onChange }: { value: NetworkId; onChange: (n: NetworkId) => void }) {
  const items = Object.fromEntries(NETWORK_ORDER.map((n) => [n, NETWORKS[n].label]));
  return (
    <Select.Root items={items} value={value} onValueChange={(v) => v && onChange(v as NetworkId)}>
      <Select.Trigger className="select-trigger" aria-label="Network">
        <Select.Value />
        <Select.Icon className="select-icon">
          <Icon.down />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className="layer-popover" sideOffset={6} alignItemWithTrigger={false}>
          <Select.Popup className="select-popup">
            <Select.List>
              {NETWORK_ORDER.map((n) => (
                <Select.Item key={n} value={n} className="select-item">
                  <Select.ItemText>{NETWORKS[n].label}</Select.ItemText>
                  <small>{NETWORKS[n].isTest ? 'test' : 'real coins'}</small>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

/**
 * One settings row: label + hint on the left, the control on the right, optional
 * full-width content below. `inline` keeps small controls (switch, number) on the
 * right even on narrow screens; wide controls stack under the label instead.
 */
function Field({
  label,
  hint,
  control,
  inline,
  htmlFor,
  children,
}: {
  label: string;
  hint?: ReactNode;
  control?: ReactNode;
  inline?: boolean;
  htmlFor?: string;
  children?: ReactNode;
}) {
  return (
    <div className="field" data-inline={inline || undefined}>
      <div className="field-row">
        <div className="field-text">
          {htmlFor ? (
            <label className="field-title" htmlFor={htmlFor}>
              {label}
            </label>
          ) : (
            <span className="field-title">{label}</span>
          )}
          {hint && <p className="field-hint">{hint}</p>}
        </div>
        {control && <div className="field-control">{control}</div>}
      </div>
      {children && <div className="field-extra">{children}</div>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings-group">
      <h3 className="settings-group-title">{title}</h3>
      {children}
    </section>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          data-on={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PresetGrid({ children }: { children: ReactNode }) {
  return <div className="preset-grid">{children}</div>;
}

function Preset({ on, title, sub, onClick }: { on: boolean; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" className="preset-card" data-on={on} aria-pressed={on} onClick={onClick} title={sub}>
      <span className="preset-title">{title}</span>
      <span className="preset-sub mono">{sub}</span>
    </button>
  );
}

/** A server the user saved. Removing takes a second click, since an .onion address is hard to get back. */
function SavedServer({ target, on, onPick, onRemove }: { target: ElectrumTarget; on: boolean; onPick: () => void; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="saved-server">
      <Preset on={on} title={serverTitle(target.server)} sub={target.server} onClick={onPick} />
      <button
        type="button"
        className="btn btn-sm"
        aria-label={`${confirming ? 'Confirm removing' : 'Remove'} ${target.server}`}
        data-confirming={confirming || undefined}
        onClick={() => (confirming ? onRemove() : setConfirming(true))}
        onBlur={() => setConfirming(false)}
      >
        {confirming ? 'Confirm' : 'Remove'}
      </button>
    </div>
  );
}

type TestState = { kind: 'idle' | 'testing' | 'ok' | 'error'; text?: string };

/** Checks the selected server without looking up any address. Remount it (key) when the server changes. */
function ConnectionTest() {
  const [state, setState] = useState<TestState>({ kind: 'idle' });
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const test = async () => {
    const controller = new AbortController();
    running.current = controller;
    setState({ kind: 'testing' });
    let next: TestState;
    try {
      const s = useSettings.getState();
      const r = await testServer(makeBackend(s, s.network, () => {}), s.network, controller.signal);
      const height = `block ${r.tip.toLocaleString('en-US')}`;
      next = {
        kind: 'ok',
        text: r.networkVerified
          ? `Connected · ${NETWORKS[s.network].label} · ${height}`
          : `Connected · ${height}. The server didn’t say which network it is on.`,
      };
    } catch (e) {
      next = { kind: 'error', text: e instanceof Error ? e.message : String(e) };
    }
    if (!controller.signal.aborted) setState(next);
  };

  return (
    <div className="connection-test">
      <button type="button" className="btn" onClick={test} disabled={state.kind === 'testing'}>
        Test connection
      </button>
      <p className="connection-status" data-kind={state.kind} role="status">
        {state.kind === 'testing' ? 'Connecting…' : state.text}
      </p>
    </div>
  );
}

export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const st = useSettings();
  const scanning = useScan((s) => s.phase === 'scanning' || s.phase === 'connecting');
  const net = NETWORKS[st.network];
  const [gapDraft, setGapDraft] = useState<string | null>(null);
  const ids = { url: useId(), server: useId(), gap: useId(), conc: useId() };
  const electrum = st.electrum[st.network];
  const setElectrum = (patch: Partial<typeof electrum>) =>
    st.set({ electrum: { ...st.electrum, [st.network]: { ...electrum, ...patch } } });

  const saved = st.savedElectrum[st.network];
  const setSaved = (list: ElectrumTarget[]) => st.set({ savedElectrum: { ...st.savedElectrum, [st.network]: list } });
  const currentKey = serverKey(electrum);
  const isSaved = currentKey !== null && saved.some((s) => serverKey(s) === currentKey);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup className="dialog">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="dialog-title">Settings</Dialog.Title>
              <Dialog.Description className="dialog-desc">
                Saved in this browser. Changes apply to the next scan or continue.
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-icon" aria-label="Close">
              <Icon.x />
            </Dialog.Close>
          </div>

          <div className="dialog-body settings">
            <Group title="Connection">
              <Field
                label="Network"
                hint="Test networks use tpub / vpub keys and tb1 addresses."
                control={<NetworkSelect value={st.network} onChange={(network) => st.set({ network })} />}
              />

              <Field
                label="Data source"
                hint={
                  st.backend === 'esplora'
                    ? 'A mempool.space or Esplora REST API ending in /api. Your own instance must allow browser requests (CORS).'
                    : HAS_ELECTRUM_BRIDGE
                      ? 'host:port servers go through the bridge built into this app’s server, since browsers can’t open TCP sockets. wss:// URLs connect directly.'
                      : 'Browsers can’t open TCP sockets, so this hosted version only reaches servers with a wss:// address. Run Keyhole locally to use any host:port server.'
                }
                control={
                  <Segmented
                    label="Data source"
                    value={st.backend}
                    onChange={(backend) => st.set({ backend })}
                    options={[
                      { value: 'esplora', label: 'mempool / Esplora' },
                      { value: 'electrum', label: 'Electrum' },
                    ]}
                  />
                }
              >
                {st.backend === 'esplora' ? (
                  <>
                    <input
                      id={ids.url}
                      className="text-input mono"
                      value={st.esploraUrl[st.network]}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(e) => st.set({ esploraUrl: { ...st.esploraUrl, [st.network]: e.target.value } })}
                      aria-label="Esplora API URL"
                    />
                    <PresetGrid>
                      {net.esploraPresets.map((p) => (
                        <Preset
                          key={p.url}
                          on={st.esploraUrl[st.network] === p.url}
                          title={p.label}
                          sub={p.url.replace(/^https?:\/\//, '')}
                          onClick={() => st.set({ esploraUrl: { ...st.esploraUrl, [st.network]: p.url } })}
                        />
                      ))}
                    </PresetGrid>
                  </>
                ) : (
                  <>
                    <div className="input-group">
                      <input
                        id={ids.server}
                        className="text-input mono"
                        value={electrum.server}
                        spellCheck={false}
                        autoComplete="off"
                        placeholder={HAS_ELECTRUM_BRIDGE ? 'host:port or wss://host:port' : 'wss://host:port'}
                        onChange={(e) => setElectrum({ server: e.target.value })}
                        aria-label="Electrum server"
                      />
                      <Check
                        on={electrum.tls}
                        disabled={/^(wss?|tcp|ssl|tls):\/\/|:\d+:[ts]$/i.test(electrum.server.trim())}
                        title="Use the server's SSL/TLS port (usually 50002). Off for plain TCP (usually 50001), such as electrs on Umbrel or Start9."
                        onChange={(tls) => setElectrum({ tls })}
                      >
                        TLS
                      </Check>
                    </div>
                    <div className="saved-servers">
                      <div className="saved-servers-head">
                        <span className="field-hint">Your servers, saved only in this browser</span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={currentKey === null || isSaved}
                          onClick={() => setSaved(addServer(saved, electrum))}
                        >
                          {isSaved ? 'Saved' : 'Save this server'}
                        </button>
                      </div>
                      {saved.map((s) => (
                        <SavedServer
                          key={serverKey(s) ?? s.server}
                          target={s}
                          on={serverKey(s) === currentKey}
                          onPick={() => setElectrum(s)}
                          onRemove={() => setSaved(removeServer(saved, s))}
                        />
                      ))}
                    </div>
                    <PresetGrid>
                      {electrumPresetsFor(net).map((p) => (
                        <Preset
                          key={p.server}
                          on={electrum.server === p.server}
                          title={p.note ?? p.server}
                          sub={p.server}
                          onClick={() => setElectrum({ server: p.server, tls: p.tls })}
                        />
                      ))}
                    </PresetGrid>
                  </>
                )}
                <ConnectionTest
                  key={JSON.stringify([st.network, st.backend, st.backend === 'esplora' ? st.esploraUrl[st.network] : electrum])}
                />
              </Field>
            </Group>

            <Group title="Scan">
              <Field
                inline
                label="Gap limit"
                htmlFor={ids.gap}
                hint={`Stop a path after this many unused addresses in a row (1–${MAX_GAP}).`}
                control={
                  <input
                    id={ids.gap}
                    className="number-input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_GAP}
                    value={gapDraft ?? st.gap}
                    onChange={(e) => setGapDraft(e.target.value)}
                    onBlur={() => {
                      if (gapDraft != null) st.set({ gap: clampGap(Number(gapDraft)) });
                      setGapDraft(null);
                    }}
                  />
                }
              />

              <Field
                inline
                label="Parallel requests"
                htmlFor={ids.conc}
                hint="Public servers rate-limit hard. Keep 2–3 for mempool.space; your own node can take 16+."
                control={
                  <input
                    id={ids.conc}
                    className="number-input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={32}
                    value={st.concurrency}
                    onChange={(e) => st.set({ concurrency: Math.max(1, Math.min(32, Number(e.target.value) || 1)) })}
                  />
                }
              />

              <Field
                label="Script types to derive"
                hint="Every type is derived from the same keys, so coins sent to any format are found. Uncompressed variants only matter for very old wallets."
              >
                <div className="check-grid">
                  {SCRIPT_ORDER.map((t) => (
                    <Check
                      key={t}
                      on={st.scriptTypes.includes(t)}
                      title={SCRIPT_TYPES[t].description}
                      onChange={(on) =>
                        st.set({
                          scriptTypes: on
                            ? SCRIPT_ORDER.filter((x) => x === t || st.scriptTypes.includes(x))
                            : st.scriptTypes.filter((x) => x !== t),
                        })
                      }
                    >
                      {SCRIPT_TYPES[t].short}
                      <span className="faint check-aside">{SCRIPT_TYPES[t].bip}</span>
                    </Check>
                  ))}
                </div>
              </Field>
            </Group>

            <Group title="Results">
              <Field
                inline
                label="Count Taproot keys as exposed"
                hint="A Taproot address contains its (tweaked) public key, like P2PK. Turn off if you don’t consider that a risk."
                control={
                  <Toggle
                    label="Count Taproot keys as exposed"
                    checked={st.taprootExposed}
                    onChange={(taprootExposed) => st.set({ taprootExposed })}
                  />
                }
              />
              <Field
                inline
                label="Amounts in"
                control={
                  <Segmented
                    label="Amounts in"
                    value={st.unit}
                    onChange={(unit) => st.set({ unit })}
                    options={[
                      { value: 'btc', label: 'BTC' },
                      { value: 'sats', label: 'sats' },
                    ]}
                  />
                }
              />
            </Group>
          </div>

          <div className="dialog-foot">
            <button type="button" className="btn btn-ghost" onClick={() => st.reset()} disabled={scanning}>
              Reset to defaults
            </button>
            <Dialog.Close className="btn btn-primary">Done</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
