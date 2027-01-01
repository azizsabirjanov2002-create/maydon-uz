'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Problem } from '@/components/ui';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { safeNext } from '@/lib/nav';

/** Stands in for the page of a real payment service, see TestPaymentProvider in the API. */
export default function Page() {
  return (
    <Suspense>
      <TestPayment />
    </Suspense>
  );
}

function TestPayment() {
  const { t, money, fill, error: text } = useLang();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const notify = /^\/payments\/webhook(\/[0-9a-f]+)?$/.exec(params.get('notify') ?? '')?.[0] ?? '/payments/webhook';
  const [problem, setProblem] = useState<unknown>();
  const answer = async (button: 'paid' | 'failed') => {
    setBusy(true);
    try {
      await api(notify, 'POST', { message: params.get(button) });
      const back = new URL(params.get('back') ?? '/', window.location.origin);
      const next = safeNext(back.pathname + back.search, '/bookings');
      window.location.assign(button === 'failed' ? `${next}&declined` : next);
    } catch (err) {
      setProblem(err);
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-sm pt-4">
      <h1 className="mb-2 text-2xl font-extrabold tracking-tight">{t.testPayTitle}</h1>
      <p className="mb-5 text-muted">{t.testPayText}</p>
      <div className="card p-5">
        <p>{params.get('about')}</p>
        <p className="mt-1 text-2xl font-extrabold">{money(Number(params.get('amount')) || 0)}</p>
        {problem !== undefined && (
          <div className="mt-4">
            <Problem>{text(problem)}</Problem>
          </div>
        )}
        <button type="button" disabled={busy} onClick={() => answer('paid')} className="btn btn-main mt-5 min-h-12 w-full">
          {fill(t.payNow, { sum: money(Number(params.get('amount')) || 0) })}
        </button>
        <button type="button" disabled={busy} onClick={() => answer('failed')} className="btn mt-2 w-full">
          {t.testDecline}
        </button>
      </div>
    </div>
  );
}
