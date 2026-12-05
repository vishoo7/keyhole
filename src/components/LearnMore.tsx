import { useId, useState } from 'react';
import type { Risk } from '../lib/analysis';
import { Icon } from './ui';

const EXPOSURE = [
  {
    when: 'When coins arrive',
    types: 'P2PK, P2TR (Taproot)',
    text: 'The output contains the public key itself (tweaked, for Taproot). You can stop counting Taproot as exposed in Settings.',
  },
  {
    when: 'With the first spend',
    types: 'P2PKH, P2SH-P2WPKH, P2WPKH',
    text: 'Only a hash of the key is on-chain until you spend. The spend reveals the key, so anything left on the address, or sent to it later, sits behind a public key.',
  },
];

const LABELS: { risk: Risk; label: string; text: string }[] = [
  { risk: 'danger', label: 'In danger', text: 'Still funded, and its public key is already on-chain.' },
  {
    risk: 'latent',
    label: 'Reused · funded',
    text: 'Received more than once and still funded. The next spend reveals the key for whatever stays behind.',
  },
  {
    risk: 'reused',
    label: 'Reused · empty',
    text: 'Received more than once, now empty. Its key is on-chain, so anything sent to it again would be exposed. Stop sharing it.',
  },
  { risk: 'clean', label: 'Clean', text: 'Received once. If it was spent, its key is on-chain, so don’t receive to it again.' },
];

/** The landing-page explainer, folded away behind a quiet toggle. */
export function LearnMore() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="learn" data-open={open || undefined}>
      <button
        type="button"
        className="learn-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? 'Show less' : 'Learn more'}
        <Icon.down />
      </button>
      <div className="learn-panel" id={id} inert={!open}>
        <div className="learn-inner">
          <div className="learn-body">
            <div className="learn-lead">
              <h3>Why a visible public key matters</h3>
              <p>
                Bitcoin signatures rely on elliptic-curve cryptography. A large enough quantum computer could use Shor’s
                algorithm to work out a private key from its public key, and spend the coins behind it. Coins are only
                safe from that while their public key stays hidden. Keyhole finds the ones where it no longer is.
              </p>
            </div>

            <div className="learn-cols">
              <div>
                <h4 className="learn-label">When a public key becomes visible</h4>
                <dl className="learn-dl">
                  {EXPOSURE.map((e) => (
                    <div key={e.when}>
                      <dt>{e.when}</dt>
                      <dd>
                        <span className="learn-types">{e.types}</span>
                        {e.text}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <h4 className="learn-label">What the results mean</h4>
                <dl className="learn-dl">
                  {LABELS.map((l) => (
                    <div key={l.risk}>
                      <dt>
                        <span className="badge" data-risk={l.risk}>
                          {l.label}
                        </span>
                      </dt>
                      <dd>{l.text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>

            <p className="learn-foot">
              <b>What to do:</b> move coins off exposed addresses to a fresh address that has never been spent from, and
              use a new address for every payment. Receiving alone doesn’t reveal a hashed address’s key; spending does.
              Reuse is how coins end up behind a key that is already public: an address is spent from, then paid again.
              It also tells everyone which payments belong together.
            </p>

            <p className="learn-foot">
              <b>Privacy:</b> each address is looked up on the server you choose, which can link them together and to your
              IP address. Use a VPN or Tor, or your own mempool or Electrum server, for full privacy.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
