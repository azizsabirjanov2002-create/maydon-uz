'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { useMe } from '@/components/shell';
import { Problem, Segmented, TextInput } from '@/components/ui';
import { type ApiError, api, setSession } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { safeNext } from '@/lib/nav';
import { settings } from '@/lib/settings';
import type { Role } from '@/lib/types';

const HOME: Record<Role, string> = { USER: '/', OWNER: '/owner', ADMIN: '/admin' };
const PATH: Record<Role, string> = { USER: '', OWNER: '/owner', ADMIN: '/admin' };

export default function Page() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}

function Login() {
  const { t, lang, fill, error: text } = useLang();
  const { callingCode } = settings();
  const phoneHint = callingCode ? fill(t.phoneHintLocal, { code: callingCode }) : t.phoneHint;
  const router = useRouter();
  const params = useSearchParams();
  const { mutate } = useMe();
  const asked = params.get('role');
  const [role, setRole] = useState<Role>(asked === 'OWNER' || asked === 'ADMIN' ? asked : 'USER');
  const [isNew, setIsNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; fields: string[] }>();
  const creating = isNew && role !== 'ADMIN';

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const phone = String(form.get('phone')).trim();
    setBusy(true);
    setProblem(undefined);
    try {
      const session = await api<{ role: Role; accessToken: string; refreshToken: string }>(
        `/auth${PATH[role]}/${creating ? 'register' : 'login'}`,
        'POST',
        { phone, password: form.get('password'), ...(creating && { fullName: form.get('fullName'), ...(role === 'USER' && { language: lang }) }) },
      );
      setSession(session);
      await mutate();
      const next = safeNext(params.get('next'), HOME[role]);
      router.replace(creating && role === 'USER' ? `/verify?next=${encodeURIComponent(next)}` : next);
    } catch (err) {
      const { code, fields } = err as ApiError;
      setProblem({ text: creating && code === 'CONFLICT' ? t.errors.REGISTERED! : text(err), fields });
      setBusy(false);
    }
  };
  const wrong = (name: string, hint: string) => (problem?.fields.includes(name) ? hint : undefined);

  return (
    <div className="mx-auto max-w-sm pt-4">
      <h1 className="mb-5 text-2xl font-extrabold tracking-tight">{creating ? t.registerTitle : t.signInTitle}</h1>
      {role !== 'ADMIN' && (
        <div className="mb-5">
          <Segmented
            label={t.signInTitle}
            value={role}
            onChange={setRole}
            options={[
              { value: 'USER', label: t.iPlay },
              { value: 'OWNER', label: t.iOwn },
            ]}
          />
        </div>
      )}
      <form onSubmit={submit} className="space-y-4">
        {creating && (
          <TextInput label={t.name} name="fullName" autoComplete="name" required minLength={2} maxLength={200} error={wrong('fullName', t.errors.VALIDATION!)} />
        )}
        <TextInput
          label={t.phone}
          name="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          required
          defaultValue={callingCode ? `${callingCode} ` : '+'}
          hint={phoneHint}
          error={wrong('phone', phoneHint)}
        />
        <TextInput
          label={t.password}
          name="password"
          type="password"
          autoComplete={creating ? 'new-password' : 'current-password'}
          required
          minLength={creating ? 8 : undefined}
          hint={creating ? t.passwordHint : undefined}
          error={wrong('password', t.passwordHint)}
        />
        {problem && <Problem>{problem.text}</Problem>}
        <button type="submit" disabled={busy} className="btn btn-main min-h-12 w-full">
          {creating ? t.register : t.signIn}
        </button>
      </form>
      {role !== 'ADMIN' && (
        <p className="mt-5 text-center">
          {isNew ? t.haveAccount : t.noAccount}{' '}
          <button
            type="button"
            onClick={() => {
              setIsNew(!isNew);
              setProblem(undefined);
            }}
            className="min-h-10 font-semibold underline underline-offset-4"
          >
            {isNew ? t.signIn : t.register}
          </button>
        </p>
      )}
    </div>
  );
}
