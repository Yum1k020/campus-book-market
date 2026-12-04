import { useEffect, useRef, useState, createContext, useContext, useCallback } from 'react';
import { STATUS, coverFor } from './lib.js';

/* ---------- Icons (inline, chunky stroke) ---------- */
const paths = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  book: <><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6.5A2.5 2.5 0 0 0 4 21.5v-2Z" /><path d="M8 7h7" /></>,
  bag: <><path d="M6 7h12l-1 13H7L6 7Z" /><path d="M9 7a3 3 0 0 1 6 0" /></>,
  shelf: <><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M3 12h18M8 4v8M14 12v8" /></>,
  shield: <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" />,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="1" /><path d="m3 7 9 6 9-6" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.5" /></>,
  logout: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 17l-5-5 5-5M5 12h11" /></>,
  chevronLeft: <path d="m15 18-6-6 6-6" />,
  chevronRight: <path d="m9 18 6-6-6-6" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4" /></>,
  star: <path d="M12 2.5 14.6 9l6.9.4-5.3 4.4 1.7 6.7L12 16.8 6.1 20.5l1.7-6.7L2.5 9.4 9.4 9 12 2.5Z" />,
  filter: <path d="M4 5h16l-6 8v5l-4 2v-7L4 5Z" />,
};
export function Icon({ name, className = 'size-4', strokeWidth = 2.2, ...props }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true" {...props}>
      {paths[name]}
    </svg>
  );
}

/* ---------- Buttons: bordered blocks with a hard shadow that "press" down ---------- */
const variants = {
  primary: 'bg-ink text-paper shadow-hard-xs hover:shadow-hard',
  brand: 'bg-tomato text-paper shadow-hard-xs hover:shadow-hard',
  accent: 'bg-mustard text-ink shadow-hard-xs hover:shadow-hard',
  secondary: 'bg-white text-ink shadow-hard-xs hover:shadow-hard',
  ghost: 'border-transparent! text-ink hover:bg-ink/5',
  danger: 'bg-white text-tomato shadow-hard-xs hover:bg-tomato-soft hover:shadow-hard',
  dangerSolid: 'bg-tomato text-paper shadow-hard-xs hover:shadow-hard',
};
const sizes = { sm: 'h-9 px-3 text-[13px] gap-1.5', md: 'h-11 px-4 text-sm gap-2', lg: 'h-13 px-6 text-base gap-2' };
export function Button({ variant = 'primary', size = 'md', className = '', loading, children, ...props }) {
  return (
    <button
      className={`press inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border-2 border-ink font-semibold whitespace-nowrap disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />}
      {children}
    </button>
  );
}

/* ---------- Badge: stamped label ---------- */
const tones = {
  emerald: 'bg-mint text-ink',
  amber: 'bg-mustard text-ink',
  zinc: 'bg-paper-2 text-ink-soft',
  rose: 'bg-tomato text-paper',
  brand: 'bg-cobalt text-paper',
  sky: 'bg-lilac text-ink',
};
export function Badge({ status, children, tone, className = '' }) {
  const meta = STATUS[status] || { label: status, tone: 'zinc' };
  return (
    <span className={`inline-flex items-center rounded-sm border-2 border-ink px-1.5 py-px text-[11px] leading-4 font-bold tracking-wide whitespace-nowrap ${tones[tone || meta.tone]} ${className}`}>
      {children || meta.label}
    </span>
  );
}

/* ---------- Form fields ---------- */
const inputBase = 'block w-full rounded-md border-2 bg-white px-3.5 text-[15px] text-ink placeholder:text-ink-soft/60 transition focus:outline-none focus:shadow-hard-xs';
export function Field({ label, error, hint, children, id }) {
  return (
    <div className="space-y-1.5">
      {label && <label htmlFor={id} className="block font-mono text-[11px] font-semibold tracking-wider text-ink uppercase">{label}</label>}
      {children}
      {error ? (
        <p id={id + '-error'} className="flex items-center gap-1 text-[13px] font-medium text-tomato"><Icon name="alert" className="size-3.5" />{error}</p>
      ) : hint ? <p className="text-[13px] text-ink-soft">{hint}</p> : null}
    </div>
  );
}
export function Input({ label, error, hint, id, className = '', ...props }) {
  return (
    <Field label={label} error={error} hint={hint} id={id}>
      <input id={id} aria-invalid={!!error} aria-describedby={error ? id + '-error' : undefined}
        className={`${inputBase} h-12 ${error ? 'border-tomato bg-tomato-soft/40' : 'border-ink focus:bg-mustard-soft/40'} ${className}`} {...props} />
    </Field>
  );
}
export function Select({ label, id, children, className = '', ...props }) {
  return (
    <Field label={label} id={id}>
      <div className="relative">
        <select id={id} className={`${inputBase} h-12 cursor-pointer appearance-none border-ink pr-10 ${className}`} {...props}>{children}</select>
        <Icon name="chevronDown" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2" />
      </div>
    </Field>
  );
}

/* ---------- Modal (native dialog: focus trap + Esc); bottom sheet on phones ---------- */
export function Modal({ open, onClose, title, description, children, busy, size = 'max-w-md' }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={ref}
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}
      onClick={(e) => { if (e.target === ref.current && !busy) onClose(); }}
      className={`m-0 mt-auto w-full ${size} max-h-[94dvh] overflow-visible bg-transparent p-0 sm:m-auto sm:px-2`}>
      <div className="max-h-[94dvh] overflow-y-auto border-2 border-b-0 border-ink bg-paper sm:rounded-lg sm:border-b-2 sm:shadow-hard-lg">
        <div className="flex items-start justify-between gap-4 border-b-2 border-ink bg-mustard px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="font-serif text-xl font-black">{title}</h2>
            {description && <p className="mt-1 text-sm text-ink/75">{description}</p>}
          </div>
          <button onClick={onClose} disabled={busy} aria-label="關閉視窗"
            className="press grid size-9 shrink-0 cursor-pointer place-items-center rounded-md border-2 border-ink bg-white shadow-hard-xs disabled:opacity-40">
            <Icon name="x" className="size-4" />
          </button>
        </div>
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">{children}</div>
      </div>
    </dialog>
  );
}

/* ---------- Toasts ---------- */
const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((text, type = 'success') => {
    const id = Math.random();
    setToasts((list) => [...list.slice(-2), { id, text, type }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), type === 'error' ? 6000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4 lg:top-auto lg:right-6 lg:bottom-6 lg:left-auto lg:items-end" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} role={t.type === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex max-w-md animate-drop items-stretch overflow-hidden rounded-md border-2 border-ink bg-white text-sm font-medium shadow-hard">
            <span className={`grid w-10 shrink-0 place-items-center border-r-2 border-ink ${t.type === 'error' ? 'bg-tomato text-paper' : 'bg-mint'}`}>
              <Icon name={t.type === 'error' ? 'x' : 'check'} className="size-4" strokeWidth="3" />
            </span>
            <span className="flex-1 px-3 py-3">{t.text}</span>
            <button aria-label="關閉通知" className="cursor-pointer px-2.5 text-ink-soft hover:text-ink" onClick={() => setToasts((l) => l.filter((x) => x.id !== t.id))}>
              <Icon name="x" className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ---------- Layout helpers ---------- */
export function Card({ className = '', children, ...props }) {
  return <div className={`rounded-lg border-2 border-ink bg-white shadow-hard ${className}`} {...props}>{children}</div>;
}

export function PageHeader({ index, eyebrow, title, description, action }) {
  return (
    <div className="mb-8 flex flex-col gap-5 border-b-2 border-ink pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-2 font-mono text-xs font-semibold tracking-widest uppercase">{index && <span className="mr-2 text-tomato">{index}</span>}{eyebrow}</p>}
        <h1 className="font-serif text-4xl leading-tight font-black sm:text-5xl">{title}</h1>
        {description && <p className="mt-2 max-w-xl text-[15px] text-ink-soft">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon = 'book', title, description, action }) {
  return (
    <div className="flex flex-col items-center rounded-lg border-2 border-dashed border-ink bg-white/50 px-6 py-16 text-center">
      <div className="mb-5 grid size-14 rotate-[-4deg] place-items-center rounded-md border-2 border-ink bg-mustard shadow-hard-xs"><Icon name={icon} className="size-6" /></div>
      <h3 className="font-serif text-xl font-black">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-ink-soft">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-col items-center rounded-lg border-2 border-ink bg-tomato-soft px-6 py-14 text-center">
      <div className="mb-5 grid size-14 rotate-3 place-items-center rounded-md border-2 border-ink bg-tomato text-paper shadow-hard-xs"><Icon name="alert" className="size-6" /></div>
      <h3 className="font-serif text-xl font-black">目前無法取得資料</h3>
      <p className="mt-1.5 max-w-sm text-sm">{message}</p>
      <Button variant="secondary" className="mt-6" onClick={onRetry}><Icon name="refresh" />重新載入</Button>
    </div>
  );
}

export function Skeleton({ className = '' }) {
  return <div className={`animate-pulse rounded-lg border-2 border-ink/15 bg-paper-2 ${className}`} />;
}

const pad = (n) => String(n).padStart(2, '0');
export function Pagination({ page, totalPages, total, onChange }) {
  if (!totalPages) return null;
  return (
    <div className="mt-10 flex items-center justify-between gap-4 border-t-2 border-ink pt-5">
      <p className="font-mono text-sm"><span className="font-semibold">{pad(page)}</span><span className="text-ink-soft"> / {pad(totalPages)}</span><span className="ml-3 text-ink-soft">共 {total} 筆</span></p>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="上一頁"><Icon name="chevronLeft" /><span className="hidden sm:inline">上一頁</span></Button>
        <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)} aria-label="下一頁"><span className="hidden sm:inline">下一頁</span><Icon name="chevronRight" /></Button>
      </div>
    </div>
  );
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex w-fit max-w-full self-start overflow-x-auto rounded-md border-2 border-ink bg-white shadow-hard-xs">
      {options.map(([key, text], i) => (
        <button key={key} role="tab" aria-selected={value === key} onClick={() => onChange(key)}
          className={`h-9 cursor-pointer px-4 text-[13px] font-semibold whitespace-nowrap transition ${i > 0 ? 'border-l-2 border-ink' : ''} ${value === key ? 'bg-ink text-paper' : 'hover:bg-mustard-soft'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

/* ---------- Typographic book cover ---------- */
export function BookCover({ id, title, author, size = 'md', className = '' }) {
  const c = coverFor(id);
  if (size === 'sm') {
    return (
      <div className={`relative flex shrink-0 flex-col justify-between overflow-hidden rounded-r-sm border-2 border-ink ${c.bg} ${c.fg} p-1.5 ${className || 'h-20 w-14'}`} aria-hidden="true">
        <span className="absolute inset-y-0 left-1 w-0.5 bg-ink/25" />
        <span className={`ml-1.5 h-1.5 w-5 ${c.accent}`} />
        <span className="ml-1.5 line-clamp-3 font-serif text-[9px] leading-tight font-black [overflow-wrap:anywhere]">{title}</span>
      </div>
    );
  }
  return (
    <div className={`relative flex flex-col overflow-hidden ${c.bg} ${c.fg} ${className}`}>
      <span className="absolute inset-y-0 left-3 w-[3px] bg-ink/20" />
      <div className="flex items-center justify-between pr-4 pl-7 pt-4">
        <span className={`h-2.5 w-10 border-2 border-ink ${c.accent}`} />
        <span className="font-mono text-[10px] font-semibold tracking-widest opacity-70">NO.{String(id).padStart(4, '0')}</span>
      </div>
      <p className="mt-auto line-clamp-3 pr-4 pl-7 font-serif text-[22px] leading-[1.15] font-black break-words">{title}</p>
      <p className="truncate pr-4 pb-4 pl-7 pt-2 text-[13px] font-medium opacity-80">{author}</p>
    </div>
  );
}
