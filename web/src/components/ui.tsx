'use client';

import { X } from 'lucide-react';
import { type InputHTMLAttributes, type ReactNode, useEffect, useId, useRef } from 'react';
import { useLang } from '@/lib/i18n';

export function Labelled({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children({ id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })}
      {note && (
        <p id={`${id}-note`} className={`mt-1.5 text-sm ${error ? 'text-clay' : 'text-muted'}`}>
          {note}
        </p>
      )}
    </div>
  );
}

export function TextInput({
  label,
  hint,
  error,
  ...input
}: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Labelled label={label} hint={hint} error={error}>
      {(a11y) => <input className="control" {...input} {...a11y} />}
    </Labelled>
  );
}

/** A row of choices of which exactly one is on. Real radio buttons underneath. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{label}</legend>
      <div className="flex rounded-control border border-line bg-white p-1">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-[7px] px-1 text-center text-sm leading-tight font-semibold text-balance text-muted sm:px-3 sm:whitespace-nowrap has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={o.value === value}
              onChange={() => onChange(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Native dialog: focus trap, Escape and inert background come from the browser. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useLang();
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-2xl bg-white text-ink sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="pt-1.5 text-xl font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="btn -mt-1 -mr-2 px-3">
            <X className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Problem({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  const { t } = useLang();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control bg-clay-soft px-4 py-3 text-[15px] text-clay">
      <span className="min-w-0 flex-1">{children}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-4">
          {t.retry}
        </button>
      )}
    </div>
  );
}

export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="card px-4 py-12 text-center sm:px-6">
      <h2 className="text-lg font-bold">{title}</h2>
      {text && <p className="mx-auto mt-1.5 max-w-sm text-muted">{text}</p>}
      {children && <div className="mt-5 flex justify-center">{children}</div>}
    </div>
  );
}

export function Skeleton({ rows = 3, className = 'h-40' }: { rows?: number; className?: string }) {
  const { t } = useLang();
  return (
    <div role="status" aria-label={t.loading} className="space-y-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`animate-pulse rounded-card bg-line/60 ${className}`} />
      ))}
    </div>
  );
}

/** A stretch of time that never breaks in the middle. */
export function Range({ from, to }: { from: string; to: string }) {
  return (
    <span className="whitespace-nowrap">
      {from}–{to}
    </span>
  );
}

const TONES = {
  good: 'bg-[#e2f2e8] text-[#17583a]',
  wait: 'bg-sky text-sky-ink',
  bad: 'bg-clay-soft text-clay',
  calm: 'bg-page text-muted',
};
export function Badge({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 rounded-md px-2 py-1 text-[13px] leading-none font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  );
}
