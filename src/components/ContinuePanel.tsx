import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { parseTemplate, templateOf } from '../lib/scanner';
import { SCRIPT_ORDER, SCRIPT_TYPES, type ScriptType } from '../lib/scriptTypes';
import { continueScan, useScan } from '../state/scan';
import { clampGap, MAX_GAP } from '../state/settings';
import { Check } from './ui';

const PATH_PRESETS: { t: string; hint: string }[] = [
  { t: '0/*', hint: 'Receive chain' },
  { t: '1/*', hint: 'Change chain' },
  { t: '*', hint: 'Direct children — the key itself is a chain key' },
  { t: '2/*', hint: 'Extra non-standard chain used by a few wallets' },
  { t: '0/0/*', hint: 'Sub-wallet 0 receive — for keys exported above account level' },
  { t: '0/1/*', hint: 'Sub-wallet 0 change' },
  { t: '1/0/*', hint: 'Sub-wallet 1 receive' },
  { t: '1/1/*', hint: 'Sub-wallet 1 change' },
];

export function ContinuePanel() {
  const branches = useScan((s) => s.branches);
  const order = useScan((s) => s.branchOrder);
  const gap = useScan((s) => s.gap);
  const multisig = useScan((s) => s.xpub?.multisig);

  const scannedPaths = useMemo(() => new Set(order.map((id) => templateOf(branches[id].spec.prefix))), [order, branches]);
  const scannedTypes = useMemo(() => new Set(order.map((id) => branches[id].spec.scriptType)), [order, branches]);

  const [newGap, setNewGap] = useState(String(Math.min(MAX_GAP, Math.max(gap, 20))));
  const [paths, setPaths] = useState<string[]>([]);
  const [types, setTypes] = useState<ScriptType[]>([]);
  const [custom, setCustom] = useState('');

  const allPaths = [...scannedPaths, ...paths.filter((p) => !scannedPaths.has(p))];
  const allTypes = multisig ? [multisig.scriptType] : SCRIPT_ORDER.filter((t) => scannedTypes.has(t) || types.includes(t));
  const failed = order.some((id) => branches[id].status === 'error' || branches[id].status === 'stopped');
  const g = clampGap(Number(newGap));
  const willDoSomething = g > gap || paths.length > 0 || types.length > 0 || failed;

  const addCustom = () => {
    try {
      const t = templateOf(parseTemplate(custom));
      if (!scannedPaths.has(t) && !paths.includes(t)) setPaths([...paths, t]);
      setCustom('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section>
      <div className="section-head">
        <h2>Keep scanning</h2>
        <span className="faint" style={{ fontSize: 12.5 }}>
          resumes where each path stopped — nothing is scanned twice
        </span>
      </div>
      <div className="continue">
        <div className="continue-grid" style={multisig ? { gridTemplateColumns: 'minmax(0, 1fr)' } : undefined}>
          <div>
            <label className="field-label" htmlFor="gap">
              Gap limit
            </label>
            <input
              id="gap"
              className="number-input"
              type="number"
              min={1}
              max={MAX_GAP}
              value={newGap}
              onChange={(e) => setNewGap(e.target.value)}
            />
            <div className="field-hint">Currently {gap}. Max {MAX_GAP}.</div>
          </div>
          <div>
            <span className="field-label">Derivation paths below the key</span>
            <div className="checks">
              {PATH_PRESETS.map(({ t, hint }) => {
                const done = scannedPaths.has(t);
                return (
                  <Check
                    key={t}
                    on={done || paths.includes(t)}
                    disabled={done}
                    title={done ? `${hint} — already scanned` : hint}
                    onChange={(on) => setPaths(on ? [...paths, t] : paths.filter((p) => p !== t))}
                  >
                    <span className="mono">{t}</span>
                  </Check>
                );
              })}
              {paths
                .filter((p) => !PATH_PRESETS.some((x) => x.t === p))
                .map((p) => (
                  <Check key={p} on onChange={() => setPaths(paths.filter((x) => x !== p))}>
                    <span className="mono">{p}</span>
                  </Check>
                ))}
            </div>
            <div className="custom-path">
              <input
                className="text-input mono"
                placeholder="custom, e.g. 0/5/*"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addCustom()}
              />
              <button type="button" className="btn" onClick={addCustom} disabled={!custom.trim()}>
                Add
              </button>
            </div>
            <div className="field-hint">
              Other accounts (…/1′, …/2′) use hardened derivation and need their own xpub.
            </div>
          </div>
          {!multisig && (
          <div>
            <span className="field-label">Script types</span>
            <div className="checks">
              {SCRIPT_ORDER.map((t) => {
                const done = scannedTypes.has(t);
                return (
                  <Check
                    key={t}
                    on={done || types.includes(t)}
                    disabled={done}
                    title={SCRIPT_TYPES[t].description}
                    onChange={(on) => setTypes(on ? [...types, t] : types.filter((x) => x !== t))}
                  >
                    {SCRIPT_TYPES[t].short}
                  </Check>
                );
              })}
            </div>
          </div>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span className="faint" style={{ fontSize: 12.5 }}>
            {allPaths.length * allTypes.length} paths at gap {g}
            {failed ? ' · retries stopped or failed paths' : ''}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!willDoSomething}
            onClick={() => {
              continueScan({ gap: g, templates: allPaths, scriptTypes: allTypes });
              setPaths([]);
              setTypes([]);
            }}
          >
            Continue scan
          </button>
        </div>
      </div>
    </section>
  );
}
