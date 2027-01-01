'use client';

import { Building2, CalendarCheck, CalendarDays, CreditCard, LogOut, ReceiptText, Search, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import useSWR, { SWRConfig } from 'swr';
import { type ApiError, api, loadMe, setSession } from '@/lib/api';
import { languages, useLang } from '@/lib/i18n';
import { settings } from '@/lib/settings';
import { LOCALES } from '@/locales';
import type { Me } from '@/lib/types';

export const useMe = () => useSWR<Me | null, ApiError>('me', loadMe, { shouldRetryOnError: false });

function useLinks(me: Me | null | undefined) {
  const { t } = useLang();
  if (me?.role === 'OWNER') {
    return [
      { href: '/owner', label: t.ownerDay, Icon: CalendarDays },
      { href: '/owner/venues', label: t.ownerVenues, Icon: Building2 },
      ...(settings().payment?.perOwner ? [{ href: '/owner/payments', label: t.payments, Icon: CreditCard }] : []),
      ...(settings().serviceFee ? [{ href: '/owner/bills', label: t.bills, Icon: ReceiptText }] : []),
    ];
  }
  if (me?.role === 'ADMIN') {
    return [
      { href: '/admin', label: t.moderation, Icon: ShieldCheck },
      ...(settings().serviceFee ? [{ href: '/admin/bills', label: t.bills, Icon: ReceiptText }] : []),
    ];
  }
  return [
    { href: '/', label: t.find, Icon: Search },
    { href: '/bookings', label: t.myBookings, Icon: CalendarCheck },
  ];
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ fetcher: (path: string) => api(path), revalidateOnFocus: true, errorRetryCount: 2 }}>
      <Frame>{children}</Frame>
    </SWRConfig>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useLang();
  const path = usePathname();
  const router = useRouter();
  const { data: me, mutate } = useMe();
  const links = useLinks(me);
  const isOn = (href: string) => (['/', '/owner', '/admin'].includes(href) ? path === href : path.startsWith(href));

  return (
    <>
      <header className="sticky top-0 z-30 bg-ink text-white">
        <div className="side-space mx-auto flex h-14 max-w-6xl items-center gap-2">
          <Link href={me?.role === 'OWNER' ? '/owner' : me?.role === 'ADMIN' ? '/admin' : '/'} className="mr-auto flex min-h-11 items-center gap-2.5 text-lg font-extrabold tracking-tight md:mr-8">
            <svg viewBox="0 0 34 24" className="h-6" aria-hidden="true">
              <rect x="1.5" y="1.5" width="31" height="21" rx="2" fill="none" stroke="#fff" strokeWidth="2.5" />
              <path d="M17 2v20" stroke="#fff" strokeWidth="2.5" />
              <circle cx="17" cy="12" r="4.5" fill="#dcf14a" />
            </svg>
            {settings().siteName}
          </Link>
          <nav aria-label="Main" className="mr-auto hidden gap-1 md:flex">
            {links.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={isOn(href) ? 'page' : undefined}
                className="rounded-control px-3 py-2 text-[15px] font-medium text-white/75 hover:text-white aria-[current=page]:bg-white/12 aria-[current=page]:text-white"
              >
                {label}
              </Link>
            ))}
          </nav>
          <select
            aria-label="Language"
            hidden={languages().length < 2}
            value={lang}
            onChange={(e) => {
              setLang(e.target.value);
              // Messages to the phone follow the choice
              if (me?.role === 'USER') void api('/auth/me', 'PATCH', { language: e.target.value }).catch(() => {});
            }}
            className="min-h-11 rounded-control bg-transparent px-1 text-base font-medium *:text-ink"
          >
            {languages().map((l) => (
              <option key={l} value={l}>
                {LOCALES[l]!.label}
              </option>
            ))}
          </select>
          {me ? (
            <>
              <span className="hidden max-w-40 truncate pl-2 text-[15px] text-white/85 md:inline">{me.fullName ?? t.admin}</span>
              <button
                type="button"
                aria-label={t.signOut}
                title={t.signOut}
                onClick={() => {
                  setSession(null);
                  void mutate(null, { revalidate: false });
                  router.push('/');
                }}
                className="grid size-11 place-items-center rounded-control text-white/85 hover:text-white"
              >
                <LogOut className="size-5" />
              </button>
            </>
          ) : (
            me === null && (
              <Link href="/login" className="flex min-h-10 items-center rounded-control bg-white px-3.5 text-[15px] font-semibold whitespace-nowrap text-ink hover:bg-ball">
                {t.signIn}
              </Link>
            )
          )}
        </div>
      </header>

      <main className="side-space mx-auto max-w-6xl pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-16">{children}</main>

      {links.length > 1 && (
        <nav aria-label="Main" className="bottom-bar fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          {links.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={isOn(href) ? 'page' : undefined}
              className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[13px] font-medium text-muted aria-[current=page]:text-ink [&[aria-current=page]_svg]:stroke-[2.5]"
            >
              <Icon className="size-5" />
              {label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
