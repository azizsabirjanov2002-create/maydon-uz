'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Guard } from '@/components/guard';
import { useMe } from '@/components/shell';
import { Problem, TextInput } from '@/components/ui';
import { type ApiError, api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { safeNext } from '@/lib/nav';
import { showPhone } from '@/lib/phone';
import type { Me } from '@/lib/types';

export default function Page() {
  return (
    <Suspense>
      <Guard role="USER">{(me) => <Verify me={me} />}</Guard>
    </Suspense>
  );
}

function Verify({ me }: { me: Me }) {
  const { t, fill, error: text } = useLang();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'), '/');
  const { mutate } = useMe();
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const started = useRef(false);

  const send = useCallback(async () => {
    setProblem(undefined);
    try {
      const res = await api<{ resendAfterSeconds: number }>('/auth/phone/send-code', 'POST', {});
      setSent(true);
      setWait(res.resendAfterSeconds);
    } catch (err) {
      // A code sent moments ago is still good, for example after a page reload.
      if ((err as ApiError).code === 'CODE_COOLDOWN') {
        setSent(true);
        setWait(60);
      } else setProblem(err);
    }
  }, []);

  useEffect(() => {
    if (me.isPhoneVerified) router.replace(next);
    else if (!started.current) {
      started.current = true; // React runs effects twice in development: one SMS is enough
      void send();
    }
  }, [me.isPhoneVerified, next, router, send]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await api('/auth/phone/verify', 'POST', { code });
      await mutate();
    } catch (err) {
      setProblem(err);
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-sm pt-4">
      <h1 className="mb-2 text-2xl font-extrabold tracking-tight">{t.verifyTitle}</h1>
      <p className="mb-5 min-h-6 text-muted">{sent && fill(t.verifyText, { phone: showPhone(me.phone) })}</p>
      <form onSubmit={submit} className="space-y-4">
        <TextInput
          label={t.code}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          required
          pattern="\d{6}"
          className="control h-14 text-center text-2xl font-bold tracking-[0.4em]"
        />
        {problem !== undefined && <Problem>{text(problem)}</Problem>}
        <button type="submit" disabled={busy || code.length < 6} className="btn btn-main min-h-12 w-full">
          {t.confirm}
        </button>
      </form>
      <button type="button" onClick={send} disabled={wait > 0} className="btn mt-3 w-full">
        {wait > 0 ? fill(t.resendIn, { n: wait }) : sent ? t.resend : t.sendCode}
      </button>
    </div>
  );
}
