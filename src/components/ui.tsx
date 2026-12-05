import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Switch } from '@base-ui/react/switch';
import type { Risk } from '../lib/analysis';
import { RISK_LABEL } from '../lib/report';

const s = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const Icon = {
  copy: () => (
    <svg {...s}>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  ),
  check: () => (
    <svg {...s}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  ),
  key: () => (
    <svg {...s}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M10.7 12.3L20 3M17 6l3 3M14.5 8.5l2.5 2.5" />
    </svg>
  ),
  arrow: () => (
    <svg {...s}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  ),
  external: () => (
    <svg {...s}>
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  ),
  chevron: () => (
    <svg {...s} className="chev">
      <path d="M9 6l6 6-6 6" />
    </svg>
  ),
  down: () => (
    <svg {...s}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  ),
  settings: () => (
    <svg {...s}>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  ),
  shield: () => (
    <svg {...s}>
      <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" />
    </svg>
  ),
  alert: () => (
    <svg {...s}>
      <path d="M12 9v4M12 17h.01" />
      <path d="M10.3 3.9L2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  ),
  report: () => (
    <svg {...s}>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6z" />
      <path d="M14 3v6h6M8 13h8M8 17h5" />
    </svg>
  ),
  x: () => (
    <svg {...s}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
  keyhole: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 3.5a5 5 0 0 0-2.6 9.27L8 20.5h8l-1.4-7.73A5 5 0 0 0 12 3.5z" />
    </svg>
  ),
};

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    // Fallback for contexts where the async Clipboard API is blocked (iframes, http on LAN IPs)
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    // stay inside an open dialog so its focus trap doesn't pull focus away
    (document.activeElement?.closest('[role="dialog"]') ?? document.body).appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) throw new Error('copy failed');
  }
}

export function CopyButton({
  value,
  label,
  icon = 'copy',
  text,
  className = 'btn btn-icon',
}: {
  value: string;
  label: string;
  icon?: 'copy' | 'key';
  text?: string;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  const I = done ? Icon.check : Icon[icon];
  return (
    <button
      type="button"
      className={className}
      title={label}
      aria-label={label}
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await copyText(value);
          setDone(true);
          clearTimeout(t.current);
          t.current = setTimeout(() => setDone(false), 1400);
          const what = label.replace(/^Copy /, '');
          toast.success(`${what[0].toUpperCase()}${what.slice(1)} copied`, {
            description: value.length > 48 ? `${value.slice(0, 22)}…${value.slice(-18)}` : value,
          });
        } catch {
          toast.error('Clipboard is not available');
        }
      }}
    >
      <I />
      {text}
    </button>
  );
}

/**
 * Truncates in the middle at whatever width the container allows: the head shrinks
 * with an ellipsis while the last `tail` characters always stay visible.
 */
export function MiddleTruncate({ text, tail = 8, className = '' }: { text: string; tail?: number; className?: string }) {
  if (text.length <= tail * 2) return <span className={className}>{text}</span>;
  return (
    <span className={`mid-trunc ${className}`} title={text}>
      <span className="mid-head">{text.slice(0, -tail)}</span>
      <span className="mid-tail">{text.slice(-tail)}</span>
    </span>
  );
}

export function RiskBadge({ risk }: { risk: Risk }) {
  return (
    <span className="badge" data-risk={risk}>
      {RISK_LABEL[risk]}
    </span>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <Switch.Root className="switch" checked={checked} onCheckedChange={onChange} aria-label={label}>
      <Switch.Thumb className="switch-thumb" />
    </Switch.Root>
  );
}

export function Check({
  on,
  onChange,
  children,
  disabled,
  title,
  className = '',
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <label className={`check ${className}`} data-on={on} data-disabled={!!disabled} title={title}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="box">{on && <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4"><path d="M4 12.5l5 5L20 6.5" /></svg>}</span>
      {children}
    </label>
  );
}
