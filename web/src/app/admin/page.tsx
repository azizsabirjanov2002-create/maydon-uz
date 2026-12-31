'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { Court } from '@/components/court';
import { Guard } from '@/components/guard';
import { Empty, Labelled, Problem, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { showPhone } from '@/lib/phone';
import type { DayHours, Venue } from '@/lib/types';

interface Request {
  id: number;
  submittedAt: string;
  owner: { fullName: string; phone: string };
  venue: Venue;
}
type Stats = Record<'users' | 'owners' | 'activeVenues' | 'bookingsToday', number>;

/** Mon 8-23, Tue 8-23, Wed 8-22 becomes Mon-Tue 8-23, Wed 8-22. */
function sameDays(schedule: DayHours[]) {
  const groups: { first: number; last: number; openTime: string; closeTime: string }[] = [];
  for (const { dayOfWeek, openTime, closeTime } of [...schedule].sort((a, b) => a.dayOfWeek - b.dayOfWeek)) {
    const g = groups.at(-1);
    if (g && g.last === dayOfWeek - 1 && g.openTime === openTime && g.closeTime === closeTime) g.last = dayOfWeek;
    else groups.push({ first: dayOfWeek, last: dayOfWeek, openTime, closeTime });
  }
  return groups;
}

export default function Page() {
  return <Guard role="ADMIN">{() => <Moderation />}</Guard>;
}

function Moderation() {
  const { t, num, error: text } = useLang();
  const queue = useSWR<{ requests: Request[] }>('/admin/moderation');
  const stats = useSWR<Stats>('/admin/stats');
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">{t.moderation}</h1>
      {stats.data && (
        <dl className="mb-6 flex flex-wrap gap-x-8 gap-y-2 text-muted">
          {(
            [
              [t.venuesLive, stats.data.activeVenues],
              [t.bookingsToday, stats.data.bookingsToday],
              [t.players, stats.data.users],
              [t.owners, stats.data.owners],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="flex gap-1.5">
              <dt>{label}:</dt>
              <dd className="font-bold text-ink">{num(n)}</dd>
            </div>
          ))}
        </dl>
      )}
      {queue.error ? (
        <Problem onRetry={() => void queue.mutate()}>{text(queue.error)}</Problem>
      ) : !queue.data ? (
        <Skeleton />
      ) : queue.data.requests.length === 0 ? (
        <Empty title={t.queueEmpty} />
      ) : (
        <ul className="space-y-4">
          {queue.data.requests.map((r) => (
            <Review
              key={r.id}
              request={r}
              onDone={() => {
                void queue.mutate();
                void stats.mutate();
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Review({ request: { id, venue, owner }, onDone }: { request: Request; onDone: () => void }) {
  const { t, sport, money, error: text } = useLang();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const decide = async (decision: 'APPROVED' | 'REJECTED' | 'NEEDS_REVISION') => {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/admin/moderation/${id}/decision`, 'POST', { decision, note: note.trim() || undefined });
      onDone();
    } catch (err) {
      setProblem(err);
      setBusy(false);
    }
  };
  return (
    <li className="card p-4 sm:p-5">
      <h2 className="text-xl font-bold">{venue.name}</h2>
      <p className="text-muted">
        <a
          href={`https://www.openstreetmap.org/?mlat=${venue.lat}&mlon=${venue.lng}#map=17/${venue.lat}/${venue.lng}`}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4 hover:text-ink"
        >
          {venue.address}, {venue.city}
        </a>
      </p>
      <p className="mt-1">
        {owner.fullName}, <a href={`tel:${owner.phone}`} className="underline underline-offset-4">{showPhone(owner.phone)}</a>
      </p>
      {venue.description && <p className="mt-3">{venue.description}</p>}
      {venue.photos.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {venue.photos.map((src) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={src} src={src} alt="" loading="lazy" className="h-32 rounded-control object-cover" />
          ))}
        </div>
      )}
      <ul className="mt-4 space-y-2">
        {venue.fields.map((f) => (
          <li key={f.id} className="flex items-center gap-3">
            <Court sport={f.sportCategory.slug} coverage={f.coverageType} className="h-12 w-20 shrink-0 rounded-md" />
            <span>
              <b>{f.name}</b>, {sport(f.sportCategory)}, {money(f.pricePerHour)} {t.perHour}
              <span className="block text-sm text-muted">
                {f.schedule.length === 0 ? t.noHours : sameDays(f.schedule).map((g) => (
                      <span key={g.first} className="mr-3 inline-block">
                        {t.days[g.first]}
                        {g.last > g.first && `–${t.days[g.last]}`} {g.openTime}–{g.closeTime}
                      </span>
                    ))}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-4">
        <Labelled label={t.noteForOwner}>
          {(a11y) => <textarea {...a11y} rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="control" />}
        </Labelled>
      </div>
      {problem !== undefined && (
        <div className="mt-3">
          <Problem>{text(problem)}</Problem>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => decide('APPROVED')} className="btn btn-main">
          {t.approve}
        </button>
        <button type="button" disabled={busy || !note.trim()} onClick={() => decide('NEEDS_REVISION')} className="btn btn-plain">
          {t.askChanges}
        </button>
        <button type="button" disabled={busy || !note.trim()} onClick={() => decide('REJECTED')} className="btn btn-danger">
          {t.reject}
        </button>
      </div>
    </li>
  );
}
