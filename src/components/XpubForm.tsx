import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { NETWORKS } from '../lib/networks';
import { SCRIPT_TYPES } from '../lib/scriptTypes';
import { describeOrigin } from '../lib/xpub';
import { detectSecret, SECRET_LABEL, type SecretKind } from '../lib/secrets';
import { addressesMatch, looksLikeAddresses } from '../lib/addresses';
import { pluralize } from '../lib/format';
import { startAddressCheck, startScan, useScan, validateInput } from '../state/scan';
import { useSettings } from '../state/settings';
import { NetworkSelect } from './SettingsDialog';
import { Icon } from './ui';
import { PrivacyDialog } from './PrivacyDialog';

/** BIP84 account keys of the public "abandon … about" test mnemonic — heavily reused by people testing wallets. */
const EXAMPLES = {
  main: 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs',
  test: 'vpub5Y6cjg78GGuNLsaPhmYsiw4gYX3HoQiRBiSwDaBXKUafCt9bNwWQiitDk5VZ5BVxYnQdwoTyXSs2JHRPAgjAvtbBrf8ZhDYe2jWAqvZVnsc',
};

export function XpubForm({ onOpenSettings, landing }: { onOpenSettings: () => void; landing: boolean }) {
  const [input, setInput] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** Set when a recovery phrase or private key was pasted or typed; the text itself is never kept. */
  const [blocked, setBlocked] = useState<SecretKind | null>(null);
  const network = useSettings((s) => s.network);
  const backend = useSettings((s) => s.backend);
  const setSettings = useSettings((s) => s.set);
  const phase = useScan((s) => s.phase);
  const busy = phase === 'scanning' || phase === 'connecting';
  const net = NETWORKS[network];

  const parsed = useMemo(() => (input.trim() ? validateInput(input) : null), [input]);
  const x = parsed?.xpub ?? null;
  const list = parsed?.addresses ?? null;
  const family = x?.family ?? list?.family;
  const mismatch = x ? (x.family === 'test') !== net.isTest : list ? !addressesMatch(list, net) : false;
  const ready = (x || list) && !mismatch;

  const changeInput = (value: string) => {
    const secret = detectSecret(value);
    if (secret) {
      setInput('');
      setBlocked(secret);
      return;
    }
    setInput(value);
    // Keep the warning while someone carries on typing words; drop it once a real key is in.
    const v = validateInput(value);
    if (v.xpub || v.addresses) setBlocked(null);
  };

  const scan = () => {
    try {
      if (list) startAddressCheck(input);
      else startScan(input);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const submit = () => {
    if (!ready || busy) return;
    // Real addresses get looked up on a third-party server: make the user acknowledge that first.
    if (network === 'mainnet') setConfirmOpen(true);
    else scan();
  };

  const facts: { label?: string; value: string; mono?: boolean; title?: string }[] = list
    ? [
        { value: `${pluralize(list.addresses.length, 'address', 'addresses')} · ${list.family === 'main' ? 'mainnet' : 'test network'}` },
        { label: 'type', value: [...new Set(list.addresses.map((a) => SCRIPT_TYPES[a.scriptType].short))].join(' · ') },
      ]
    : x?.multisig
    ? [
        { value: `${x.prefix} · ${x.family === 'main' ? 'mainnet' : 'test network'}` },
        { label: 'type', value: `${SCRIPT_TYPES[x.multisig.scriptType].label}, ${x.multisig.sorted ? 'sortedmulti' : 'multi'}` },
        {
          label: 'cosigners',
          value: x.multisig.cosigners.map((c) => c.originFingerprint ?? c.fingerprint).join(' · '),
          mono: true,
          title: 'Master key fingerprints from the descriptor, as your wallet shows them for each keystore.',
        },
      ]
    : x
    ? [
        { value: `${x.prefix} · ${x.family === 'main' ? 'mainnet' : 'test network'}` },
        { label: 'origin', value: describeOrigin(x, net.coinType), mono: true },
        { label: 'fingerprint', value: x.fingerprint, mono: true },
        ...(x.hint ? [{ label: 'prefix suggests', value: SCRIPT_TYPES[x.hint].label }] : []),
        ...(x.depth !== 3
          ? [
              {
                label: 'depth',
                value: String(x.depth),
                title: "Most wallets export account-level keys at depth 3 (m/purpose'/coin'/account').",
              },
            ]
          : []),
      ]
    : [];

  return (
    <>
      <form
        className="xpub"
        data-landing={landing || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="xpub-bar" data-invalid={parsed?.error || mismatch ? true : undefined}>
          <span className="xpub-icon" aria-hidden>
            <Icon.key />
          </span>
          <input
            id="xpub"
            className="xpub-input"
            type="text"
            aria-label="Extended public key, descriptor or addresses"
            placeholder="Paste an xpub, descriptor or address"
            value={input}
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            enterKeyHint="go"
            onChange={(e) => changeInput(e.target.value)}
            onPaste={(e) => {
              // Stop a secret before it ever lands in the field.
              const text = e.clipboardData.getData('text');
              const secret = detectSecret(text);
              if (secret) {
                e.preventDefault();
                setInput('');
                setBlocked(secret);
                return;
              }
              // A one-line field drops line breaks, which would glue a list of addresses together.
              if (/[\r\n]/.test(text.trim()) && looksLikeAddresses(text)) {
                e.preventDefault();
                const { selectionStart, selectionEnd } = e.currentTarget;
                const before = input.slice(0, selectionStart ?? input.length).trim();
                const after = input.slice(selectionEnd ?? input.length).trim();
                changeInput([before, ...text.trim().split(/\s+/), after].filter(Boolean).join(' '));
              }
            }}
          />
          {input && !busy && (
            <button type="button" className="xpub-clear" aria-label="Clear" onClick={() => changeInput('')}>
              <Icon.x />
            </button>
          )}
          <button type="submit" className="btn btn-primary xpub-go" disabled={!ready || busy}>
            <span>{busy ? 'Scanning…' : list ? 'Check' : 'Scan'}</span>
            {!busy && <Icon.arrow />}
          </button>
        </div>

        <div className="xpub-under">
          <div className="xpub-meta" aria-live="polite">
            {parsed?.error && !blocked && <span className="input-error">{parsed.error}</span>}
            {ready && (
              <span className="facts">
                {facts.map((f) => (
                  <span key={f.value + (f.label ?? '')} title={f.title}>
                    {f.label && <>{f.label} </>}
                    <b className={f.mono ? 'mono' : undefined}>{f.value}</b>
                  </span>
                ))}
              </span>
            )}
            {mismatch && (
              <span className="input-warn">
                <Icon.alert />
                {list
                  ? `${list.addresses.length === 1 ? 'This is a' : 'These are'} ${family === 'main' ? 'mainnet' : list.testPrefix === 'bcrt' ? 'regtest' : 'test-network'} ${list.addresses.length === 1 ? 'address' : 'addresses'}.`
                  : `This ${x!.prefix} is a ${family === 'test' ? 'test-network' : 'mainnet'} key.`}
                {family === 'test' ? (
                  <NetworkSelect value={network} onChange={(n) => setSettings({ network: n })} />
                ) : (
                  <button type="button" className="btn btn-sm" onClick={() => setSettings({ network: 'mainnet' })}>
                    Switch to Mainnet
                  </button>
                )}
              </span>
            )}
            {blocked && (
              <div className="notice secret-warning" data-tone="danger" role="alert">
                <Icon.alert />
                <div>
                  <p>
                    <b>That looks like {SECRET_LABEL[blocked]}. It was removed and never left this page.</b>
                  </p>
                  <p>
                    Keyhole only needs your wallet’s <em>public</em> key (xpub, zpub, …), usually found under account details or
                    “export public key”. Never enter a recovery phrase or private key on a website. If you have before, move those
                    coins to a new wallet.
                  </p>
                </div>
                <button type="button" className="btn btn-icon" aria-label="Dismiss" onClick={() => setBlocked(null)}>
                  <Icon.x />
                </button>
              </div>
            )}
            {!input && !blocked && (
              <span className="xpub-links">
                <button
                  type="button"
                  className="link-quiet"
                  onClick={onOpenSettings}
                  title="Change network and data source"
                >
                  <span className="dot" data-test={net.isTest} />
                  {net.label} · {backend === 'esplora' ? 'mempool / Esplora' : 'Electrum'}
                </button>
                <button
                  type="button"
                  className="link-quiet"
                  onClick={() => changeInput(net.isTest ? EXAMPLES.test : EXAMPLES.main)}
                  title="The well-known “abandon … about” test wallet. Its addresses are reused by thousands of people."
                >
                  Try an example key
                </button>
              </span>
            )}
          </div>
        </div>

        {landing && (
          <p className="xpub-warning" role="note">
            Never enter your private key or seed phrase on any website.
          </p>
        )}
      </form>

      <PrivacyDialog
        open={confirmOpen}
        addressCount={list?.addresses.length}
        onOpenChange={setConfirmOpen}
        onConfirm={() => {
          setConfirmOpen(false);
          scan();
        }}
        onOpenSettings={() => {
          setConfirmOpen(false);
          onOpenSettings();
        }}
      />
    </>
  );
}
