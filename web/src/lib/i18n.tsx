'use client';

import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { LOCALES } from '@/locales';
import { en } from '@/locales/en';
import { settings } from './settings';
import type { Sport } from './types';

const KEY = 'maydon.lang';
const Ctx = createContext<{ lang: string; setLang: (l: string) => void }>({ lang: 'en', setLang: () => {} });

/** The languages this installation offers and the app has. */
export function languages() {
  const offered = settings().languages.filter((l) => l in LOCALES);
  return offered.length > 0 ? offered : ['en'];
}

/** Rendered only in the browser, inside <SettingsGate>, so it may read both at once. */
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, set] = useState(() => {
    const offered = languages();
    const wanted = [localStorage.getItem(KEY), navigator.language.slice(0, 2)];
    return wanted.find((l) => !!l && offered.includes(l)) ?? offered[0]!;
  });
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = (l: string) => {
    localStorage.setItem(KEY, l);
    set(l);
  };
  return <Ctx value={{ lang, setLang }}>{children}</Ctx>;
}

export function useLang() {
  const { lang, setLang } = useContext(Ctx);
  const { text: t, intl, currencyNames, date: ownDate } = LOCALES[lang] ?? en;
  const fill = (text: string, values: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
  /** The date is already the venue's, so it is read as UTC. */
  const format = (date: string, options: Intl.DateTimeFormatOptions) => {
    const at = new Date(`${date}T00:00:00Z`);
    return ownDate ? ownDate(at, options) : new Intl.DateTimeFormat(intl, { ...options, timeZone: 'UTC' }).format(at);
  };
  return {
    lang,
    setLang,
    t,
    fill,
    /** Takes the smallest unit, as the API does. `bare` leaves out the currency, for lists where it is clear. */
    money: (amount: number, bare = false) => {
      const { currency, currencyDecimals } = settings();
      const n = amount / 10 ** currencyDecimals;
      const digits = { minimumFractionDigits: Number.isInteger(n) ? 0 : currencyDecimals, maximumFractionDigits: currencyDecimals };
      if (bare) return new Intl.NumberFormat(intl, digits).format(n);
      const name = currencyNames?.[currency];
      if (name) return `${new Intl.NumberFormat(intl, digits).format(n)} ${name}`;
      return new Intl.NumberFormat(intl, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...digits }).format(n);
    },
    num: (n: number) => new Intl.NumberFormat(intl).format(n),
    /** "18 June" */
    day: (date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) => format(date, options),
    month: (date: string) => format(date, { month: 'long' }),
    sport: (s: Sport) => s.names[lang] ?? s.names.en ?? s.slug,
    error: (err: unknown) => t.errors[(err as { code?: string })?.code ?? ''] ?? t.errors.INTERNAL!,
  };
}
