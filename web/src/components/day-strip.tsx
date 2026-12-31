'use client';

import { useEffect, useRef } from 'react';
import { useLang } from '@/lib/i18n';
import { addDays, venueNow, weekday } from '@/lib/time';

/** Two weeks of days to swipe through. */
export function DayStrip({ value, onChange, days = 15 }: { value: string; onChange: (date: string) => void; days?: number }) {
  const { t, month } = useLang();
  const today = venueNow().date;
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (chosen && row.current) row.current.scrollLeft = chosen.offsetLeft - row.current.clientWidth / 2 + 32;
  }, [value]);
  return (
    <div ref={row} role="group" aria-label={t.when} className="no-bar relative -mx-4 flex gap-1.5 overflow-x-auto px-4 py-1 sm:mx-0 sm:px-0">
      {Array.from({ length: days }, (_, i) => addDays(today, i)).map((date, i) => {
        const wd = weekday(date);
        return (
          <button
            key={date}
            type="button"
            aria-pressed={date === value}
            onClick={() => onChange(date)}
            className="flex min-h-14 min-w-14 shrink-0 flex-col items-center justify-center rounded-control border border-line bg-white px-2 leading-tight hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
          >
            <span className={`text-[13px] ${date === value ? 'text-white/80' : wd > 4 ? 'text-clay' : 'text-muted'}`}>
              {i === 0 ? t.today : t.days[wd]}
            </span>{' '}
            <span className="text-lg font-bold">{Number(date.slice(8))}</span>
            <span className="sr-only"> {month(date)}</span>
          </button>
        );
      })}
    </div>
  );
}
