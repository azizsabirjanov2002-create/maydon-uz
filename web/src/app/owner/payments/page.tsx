'use client';

import { Check, Copy } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import useSWR from 'swr';
import { Guard } from '@/components/guard';
import { Dialog, Labelled, Problem, Segmented, Skeleton, TextInput } from '@/components/ui';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { showPhone } from '@/lib/phone';
import type { PaymentAccount, PaymentKind, Refund } from '@/lib/types';

export default function Page() {
  return <Guard role="OWNER">{() => <Payments />}</Guard>;
}

function Payments() {
  const { t, lang, day, error: text } = useLang();
  const { data, error, mutate } = useSWR<PaymentAccount>('/owner/payment-account');
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);

  if (error) return <Problem onRetry={() => void mutate()}>{text(error)}</Problem>;
  if (!data) return <Skeleton className="h-48" />;
  const { account } = data;
  const inMyLanguage = (texts: Record<string, string>) => texts[lang] ?? texts.en ?? '';
  // Empty where the service of this account is not offered any more
  const kind = data.services.find((s) => s.name === account?.service);
  const guide = kind?.guide && inMyLanguage(kind.guide);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-2 text-2xl font-extrabold tracking-tight">{t.payments}</h1>
      <p className="mb-5 max-w-xl text-muted">{account && !kind ? t.payServiceGone : account ? t.payConnectedText : t.payConnectText}</p>

      <Refunds />

      {account && kind && !editing ? (
        <section aria-label={t.payAccount} className="card p-4 sm:p-5">
          <h2 className="flex items-center gap-2.5 text-lg font-bold">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ball">
              <Check className="size-4" strokeWidth={3} />
            </span>
            {t.payConnected}
          </h2>
          <dl className="mt-3 grid gap-x-4 sm:grid-cols-[auto_1fr] sm:gap-y-1">
            {data.services.length > 1 && (
              <>
                <dt className="text-muted">{t.payService}</dt>
                <dd className="mb-2 font-medium sm:mb-0">{kind.title}</dd>
              </>
            )}
            {kind.fields.map((f) => (
              <div key={f.name} className="contents">
                <dt className="text-muted">{inMyLanguage(f.label)}</dt>
                <dd className="mb-2 min-w-0 font-medium wrap-anywhere sm:mb-0">{f.secret ? t.keyHidden : account.details[f.name]}</dd>
              </div>
            ))}
            <dt className="text-muted">{t.payConnectedOn}</dt>
            <dd className="font-medium">{day(account.connectedAt.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' })}</dd>
          </dl>
          <div className="mt-5 border-t border-line pt-4">
            {guide && <p className="mb-3">{guide}</p>}
            <CopyLine label={t.notifyAddress} value={account.notifyUrl} />
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => setEditing(true)} className="btn btn-plain">
              {t.payReplace}
            </button>
            <button type="button" onClick={() => setLeaving(true)} className="btn btn-danger">
              {t.payDisconnect}
            </button>
          </div>
        </section>
      ) : (
        <ConnectForm
          data={data}
          label={inMyLanguage}
          onCancel={account && kind ? () => setEditing(false) : undefined}
          onDone={() => {
            setEditing(false);
            void mutate();
          }}
        />
      )}

      {leaving && (
        <DisconnectDialog
          onClose={() => setLeaving(false)}
          onDone={() => {
            setLeaving(false);
            void mutate();
          }}
        />
      )}
    </div>
  );
}

function ConnectForm({
  data,
  label,
  onCancel,
  onDone,
}: {
  data: PaymentAccount;
  label: (texts: Record<string, string>) => string;
  onCancel?: () => void;
  onDone: () => void;
}) {
  const { t, error: text } = useLang();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const [picked, setPicked] = useState(data.account?.service);
  const kind: PaymentKind = data.services.find((s) => s.name === picked) ?? data.services[0]!;
  const saved = data.account?.service === kind.name ? data.account.details : {};
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setProblem(undefined);
    try {
      await api('/owner/payment-account', 'PUT', {
        service: kind.name,
        values: Object.fromEntries(kind.fields.map((f) => [f.name, String(form.get(`account-${f.name}`))])),
        password: String(form.get('password')),
      });
      onDone();
    } catch (err) {
      setProblem(err);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card space-y-4 p-4 sm:p-5">
      <h2 className="text-lg font-bold">{data.account ? t.payReplace : t.payConnect}</h2>
      {data.account && <p className="text-muted">{t.payReplaceText}</p>}
      {data.services.length > 1 && (
        <Segmented
          label={t.payService}
          value={kind.name}
          onChange={setPicked}
          options={data.services.map((s) => ({ value: s.name, label: s.title }))}
        />
      )}
      {kind.fields.map((f) => (
        <TextInput
          key={`${kind.name}-${f.name}`}
          label={label(f.label)}
          name={`account-${f.name}`}
          type={f.secret ? 'password' : 'text'}
          hint={f.secret ? t.keyHint : undefined}
          defaultValue={f.secret ? '' : saved[f.name]}
          // This is not the password of this site, so browsers should neither fill nor save it
          autoComplete={f.secret ? 'new-password' : 'off'}
          spellCheck={false}
          maxLength={500}
          required
        />
      ))}
      <div className="border-t border-line pt-4">
        <TextInput label={t.yourPassword} hint={t.yourPasswordHint} name="password" type="password" autoComplete="current-password" required />
      </div>
      {problem !== undefined && <Problem>{text(problem)}</Problem>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn btn-main">
          {t.payConnect}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn">
            {t.close}
          </button>
        )}
      </div>
    </form>
  );
}

function DisconnectDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t, error: text } = useLang();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await api('/owner/payment-account/disconnect', 'POST', { password: String(new FormData(e.currentTarget).get('password')) });
      onDone();
    } catch (err) {
      setProblem(err);
      setBusy(false);
    }
  };
  return (
    <Dialog title={t.payDisconnect} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p>{t.payDisconnectText}</p>
        <TextInput label={t.yourPassword} name="password" type="password" autoComplete="current-password" required />
        {problem !== undefined && <Problem>{text(problem)}</Problem>}
        <button type="submit" disabled={busy} className="btn btn-danger min-h-12 w-full">
          {t.payDisconnect}
        </button>
      </form>
    </Dialog>
  );
}

/** Some services let only the seller give money back. Then it is listed here until it is done. */
function Refunds() {
  const { t, day, money, error: text } = useLang();
  const { data, mutate } = useSWR<{ refunds: Refund[] }>('/owner/refunds', { refreshInterval: 30_000 });
  const [problem, setProblem] = useState<unknown>();
  if (!data?.refunds.length) return null;
  return (
    <section aria-label={t.toRefund} className="card mb-4 p-4 sm:p-5">
      <h2 className="text-lg font-bold">{t.toRefund}</h2>
      <p className="mt-1 text-muted">{t.toRefundText}</p>
      {problem !== undefined && (
        <div className="mt-3">
          <Problem>{text(problem)}</Problem>
        </div>
      )}
      <ul className="mt-3 divide-y divide-line border-t border-line">
        {data.refunds.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="font-semibold">
                {money(r.amount)}, {r.customer.fullName}
              </p>
              <p className="text-sm text-muted">
                {r.venue}, {r.field}, {day(r.date)} {r.startTime}
                {r.customer.phone && `. ${showPhone(r.customer.phone)}`}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-plain"
              onClick={() => api(`/owner/refunds/${r.id}/done`, 'POST', {}).then(() => mutate(), setProblem)}
            >
              {t.refundDone}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CopyLine({ label, value }: { label: string; value: string }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  return (
    <Labelled label={label}>
      {(a11y) => (
        <div className="flex gap-2">
          <input {...a11y} readOnly value={value} onFocus={(e) => e.target.select()} className="control min-w-0 flex-1" />
          <button
            type="button"
            className="btn btn-plain shrink-0"
            onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true), () => {})}
          >
            {copied ? <Check className="size-5" /> : <Copy className="size-5" />}
            <span aria-live="polite">{copied ? t.copied : t.copy}</span>
          </button>
        </div>
      )}
    </Labelled>
  );
}
