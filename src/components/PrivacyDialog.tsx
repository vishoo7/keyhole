import { useEffect, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { useSettings } from '../state/settings';
import { Check, Icon } from './ui';

/** The server the next scan will query, as the user would recognise it. */
function serverName(): { name: string; local: boolean } {
  const s = useSettings.getState();
  let host: string;
  if (s.backend === 'electrum') {
    const server = s.electrum[s.network].server.trim();
    host = /^wss?:\/\//i.test(server) ? new URL(server).hostname : server.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  } else {
    try {
      host = new URL(s.esploraUrl[s.network]).hostname;
    } catch {
      host = s.esploraUrl[s.network];
    }
  }
  const local = /^(localhost|127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0|.+\.local|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|umbrel\.local)$/i.test(host);
  return { name: host || 'the server', local };
}

/**
 * Shown before every mainnet scan: looking up addresses tells the server which
 * addresses belong together, and the request comes from the user's IP address.
 */
export function PrivacyDialog({
  open,
  addressCount,
  onOpenChange,
  onConfirm,
  onOpenSettings,
}: {
  open: boolean;
  /** set when pasted addresses will be checked instead of a wallet */
  addressCount?: number;
  onOpenChange: (o: boolean) => void;
  onConfirm: () => void;
  onOpenSettings: () => void;
}) {
  const [understood, setUnderstood] = useState(false);
  const [{ name, local }, setServer] = useState(serverName);
  useEffect(() => {
    if (open) {
      setUnderstood(false);
      setServer(serverName());
    }
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup className="dialog dialog-narrow">
          <div className="dialog-head">
            <div>
              <Dialog.Title className="dialog-title">Before you scan</Dialog.Title>
              <Dialog.Description className="dialog-desc">
                {addressCount ? 'This looks up' : 'Scanning looks up'} your real mainnet {addressCount === 1 ? 'address' : 'addresses'} on <b className="mono">{name}</b>.
              </Dialog.Description>
            </div>
            <Dialog.Close className="btn btn-icon" aria-label="Close">
              <Icon.x />
            </Dialog.Close>
          </div>

          <div className="dialog-body privacy-body">
            {addressCount ? (
              <p>
                {addressCount === 1 ? 'The address is' : 'Every address you pasted is'} sent to the server. Whoever runs it can
                see {addressCount === 1 ? 'its' : 'that they were checked together, and their'} history and balance, and can tie{' '}
                {addressCount === 1 ? 'it' : 'them'} to the IP address the requests come from.
              </p>
            ) : (
              <p>
                Your key never leaves this browser, but every address derived from it is sent to the server. Whoever runs
                it can see that these addresses belong together, which reveals your wallet’s full history and balance,
                and can tie them to the IP address the requests come from.
              </p>
            )}

            {local ? (
              <div className="notice" data-tone="ok">
                <Icon.shield />
                <span>
                  <b>{name}</b> looks like a server on your own machine or network, so the lookups stay with you.
                </span>
              </div>
            ) : (
              <div className="notice" data-tone="warn">
                <Icon.alert />
                <span>
                  <b>Use a VPN or Tor while scanning.</b> Your IP address can often be linked to your real identity
                  through your internet provider, exchange logins or other services you use.
                </span>
              </div>
            )}

            <p className="faint">
              For full privacy, point Keyhole at your own mempool or Electrum server (for example on an Umbrel, Start9 or
              your own node) in{' '}
              <button type="button" className="link-btn" onClick={onOpenSettings}>
                Settings
              </button>
              .
            </p>

            <Check on={understood} onChange={setUnderstood} className="check-block">
              <span>
                I understand that <b>{name}</b> can link{' '}
                {addressCount === 1 ? 'this address' : 'these addresses together and'} to my IP address.
              </span>
            </Check>
          </div>

          <div className="dialog-foot">
            <Dialog.Close className="btn btn-ghost">Cancel</Dialog.Close>
            <button type="button" className="btn btn-primary" disabled={!understood} onClick={onConfirm}>
              {addressCount ? `Check ${addressCount === 1 ? 'address' : 'addresses'}` : 'Scan wallet'}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
