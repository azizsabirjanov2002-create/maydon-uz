'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { useLang } from '@/lib/i18n';
import type { Me, Role } from '@/lib/types';
import { useMe } from './shell';
import { Empty, Problem, Skeleton } from './ui';

/** Shows the page only to the right kind of account. The API checks again on its own. */
export function Guard({ role, children }: { role: Role; children: (me: Me) => ReactNode }) {
  const { t, error: text } = useLang();
  const { data: me, error, mutate } = useMe();
  const router = useRouter();
  const mustSignIn = me === null || error?.status === 401;
  useEffect(() => {
    if (mustSignIn) {
      const next = encodeURIComponent(window.location.pathname);
      router.replace(`/login?role=${role}&next=${next}`);
    }
  }, [mustSignIn, role, router]);

  if (error && !mustSignIn) return <Problem onRetry={() => void mutate()}>{text(error)}</Problem>;
  if (!me) return <Skeleton />;
  if (me.role !== role) return <Empty title={t.wrongRole} />;
  return children(me);
}
