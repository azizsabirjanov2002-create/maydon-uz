'use client';

import { ChevronLeft, ChevronRight, Phone } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { Guard } from '@/components/guard';
import { Badge, Dialog, Empty, Labelled, Problem, Segmented, Skeleton, TextInput } from '@/components/ui';
import { type ApiError, api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { addDays, toInstant, toMinutes, toTime, venueNow, weekday } from '@/lib/time';
import { showPhone } from '@/lib/phone';
import { priceOf } from '@/lib/prices';
import type { Blackout, Booking, Field, OwnerVenue, Venue } from '@/lib/types';

/** Height of one minute. Under a finger half an hour needs more room than under a mouse. */
const PX = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches ? 1.35 : 1.1;
const STEP = 30;

export default function Page() {
  return <Guard role="OWNER">{() => <OwnerDay />}</Guard>;
}

function OwnerDay() {
  const { t, error: text } = useLang();
  const [picked, setPicked] = useState<number>();
  const { data, error, mutate } = useSWR<{ venues: OwnerVenue[] }>('/owner/venues');
  if (error) return <Problem onRetry={() => void mutate()}>{text(error)}</Problem>;
  if (!data) return <Skeleton />;
  const venue = data.venues.find((v) => v.id === picked) ?? data.venues.find((v) => v.isActive) ?? data.venues[0];
  if (!venue) {
    return (
      <Empty title={t.noVenues} text={t.noVenuesText}>
        <Link href="/owner/venues/new" className="btn btn-main">
          {t.addVenue}
        </Link>
      </Empty>
    );
  }
  return (
    <>
      <h1 className="sr-only">{t.ownerDay}</h1>
      {data.venues.length > 1 && (
        <select aria-label={t.ownerVenues} value={venue.id} onChange={(e) => setPicked(Number(e.target.value))} className="control mb-3 max-w-xs font-semibold">
          {data.venues.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      )}
      <DayGrid key={venue.id} venueId={venue.id} />
    </>
  );
}

interface FreeCell {
  field: Field;
  start: number;
}

function DayGrid({ venueId }: { venueId: number }) {
  const { t, day, money, error: text } = useLang();
  const now = venueNow();
  const [date, setDate] = useState(now.date);
  const [cell, setCell] = useState<FreeCell>();
  const [open, setOpen] = useState<Booking>();
  const [closure, setClosure] = useState<{ blackout: Blackout; field: Field }>();

  const venue = useSWR<{ venue: Venue }>(`/owner/venues/${venueId}`);
  const day_ = useSWR<{ bookings: Booking[] }>(`/owner/bookings?date=${date}&limit=100`, { refreshInterval: 30_000, keepPreviousData: false });
  const fields = venue.data?.venue.fields ?? [];
  const blackouts = useSWR<Record<number, Blackout[]>>(
    fields.length > 0 && ['blackouts', venueId, fields.map((f) => f.id).join()],
    async () =>
      Object.fromEntries(
        await Promise.all(
          fields.map(async (f) => [f.id, (await api<{ blackouts: Blackout[] }>(`/owner/fields/${f.id}/blackouts`)).blackouts]),
        ),
      ),
  );
  // Open on what matters: the current hour today, the first booking on other days.
  const box = useRef<HTMLDivElement>(null);
  const loaded = !!venue.data && !!day_.data;
  useEffect(() => {
    if (!loaded || !box.current) return;
    const tops = Array.from(box.current.querySelectorAll<HTMLElement>('[data-anchor]'), (el) => el.offsetTop);
    box.current.scrollTop = tops.length > 0 ? Math.min(...tops) - 60 * PX : 0;
  }, [date, loaded]);

  const failure = venue.error ?? day_.error ?? blackouts.error;
  const refresh = () => {
    setCell(undefined);
    setOpen(undefined);
    setClosure(undefined);
    void day_.mutate();
    void blackouts.mutate();
  };

  if (failure) {
    return (
      <Problem
        onRetry={() => {
          void venue.mutate();
          refresh();
        }}
      >
        {text(failure)}
      </Problem>
    );
  }
  if (!venue.data) return <Skeleton rows={1} className="h-96" />;
  if (fields.length === 0) {
    return (
      <Empty title={t.addField} text={t.submitHint}>
        <Link href={`/owner/venues/${venueId}`} className="btn btn-main">
          {t.addField}
        </Link>
      </Empty>
    );
  }

  const ids = new Set(fields.map((f) => f.id));
  const live = (day_.data?.bookings ?? []).filter((b) => ids.has(b.field.id) && b.status !== 'CANCELLED');
  const hoursOf = (f: Field) => f.schedule.find((d) => d.dayOfWeek === weekday(date));
  const openDays = fields.map(hoursOf).filter((h) => h !== undefined);
  const from = Math.floor(Math.min(...openDays.map((h) => toMinutes(h.openTime)), 1440) / 60) * 60;
  const to = Math.ceil(Math.max(...openDays.map((h) => toMinutes(h.closeTime)), 0) / 60) * 60;
  const y = (minutes: number) => (minutes - from) * PX;
  const showsNow = date === now.date && now.minutes > from && now.minutes < to;
  const paid = live.filter((b) => b.status === 'CONFIRMED' || b.status === 'COMPLETED');

  /** The part of a closure that falls on the shown date. */
  const onDate = (b: Blackout) => {
    const s = venueNow(new Date(b.startAt));
    const e = venueNow(new Date(b.endAt));
    if (s.date > date || e.date < date) return null;
    return { start: s.date < date ? 0 : s.minutes, end: e.date > date ? 1440 : e.minutes };
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          <button type="button" className="btn btn-plain px-3" aria-label={day(addDays(date, -1))} onClick={() => setDate(addDays(date, -1))}>
            <ChevronLeft className="size-5" />
          </button>
          <label className="relative min-w-0 flex-1">
            <span className="btn w-full px-1 text-center text-base leading-tight whitespace-normal sm:min-w-44 sm:text-lg sm:whitespace-nowrap">{date === now.date ? `${t.today}, ${day(date)}` : day(date, { weekday: 'short', day: 'numeric', month: 'long' })}</span>
            <input
              type="date"
              aria-label={t.when}
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              onClick={(e) => e.currentTarget.showPicker?.()}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <button type="button" className="btn btn-plain px-3" aria-label={day(addDays(date, 1))} onClick={() => setDate(addDays(date, 1))}>
            <ChevronRight className="size-5" />
          </button>
          {date !== now.date && (
            <button type="button" className="btn px-1.5 text-sm sm:px-3 sm:text-[15px]" onClick={() => setDate(now.date)}>
              {t.today}
            </button>
          )}
        </div>
        <p className="text-muted">
          {t.bookings}: <b className="text-ink">{paid.length}</b>
          <span className="mx-3" aria-hidden="true">
            ·
          </span>
          {t.todayIncome}: <b className="text-ink">{money(paid.reduce((n, b) => n + b.totalAmount, 0))}</b>
        </p>
      </div>
      <p className="mb-3 text-sm text-muted">{t.tapFree}</p>

      {openDays.length === 0 ? (
        <Empty title={t.dayOff} text={t.closedDay} />
      ) : (
        <div ref={box} className={`card max-h-[72dvh] overflow-auto tabular-nums ${day_.data ? '' : 'opacity-60'}`}>
          <div className="flex w-max min-w-full">
            <div className="sticky left-0 z-20 w-14 shrink-0 border-r border-line bg-white">
              <div className="sticky top-0 z-10 h-11 border-b border-line bg-white" />
              <div className="relative" style={{ height: y(to) }}>
                {Array.from({ length: (to - from) / 60 }, (_, i) => from + i * 60).map((m) => (
                  <span key={m} className="absolute right-2 text-sm text-muted" style={{ top: y(m) + 3 }}>
                    {toTime(m)}
                  </span>
                ))}
              </div>
            </div>
            {fields.map((f) => {
              const h = hoursOf(f);
              const opens = h ? toMinutes(h.openTime) : 0;
              const closes = h ? toMinutes(h.closeTime) : 0;
              const mine = live.filter((b) => b.field.id === f.id);
              const shut = (blackouts.data?.[f.id] ?? []).flatMap((b) => {
                const r = onDate(b);
                return r ? [{ ...r, blackout: b }] : [];
              });
              const busy = [
                ...mine
                  .filter((b) => b.status !== 'NO_SHOW')
                  .map((b) => ({ start: toMinutes(b.startTime) - f.bufferMinutes, end: toMinutes(b.endTime) + f.bufferMinutes })),
                ...shut,
              ];
              const free = Array.from({ length: Math.floor((closes - opens) / STEP) }, (_, i) => opens + i * STEP).filter(
                (s) =>
                  !busy.some((b) => s < b.end && s + STEP > b.start) && (date > now.date || (date === now.date && s + STEP > now.minutes)),
              );
              return (
                <section key={f.id} aria-label={f.name} className="w-36 flex-auto border-r border-line last:border-r-0">
                  <h2 className="sticky top-0 z-10 flex h-11 items-center justify-center border-b border-line bg-white px-2 text-center leading-tight font-bold">
                    <span className={`line-clamp-2 ${f.name.length > 14 ? 'text-sm' : ''}`}>{f.name}</span>
                  </h2>
                  <div
                    className="relative"
                    style={{
                      height: y(to),
                      background: `repeating-linear-gradient(to bottom, var(--color-line) 0 1px, transparent 1px ${60 * PX}px)`,
                    }}
                  >
                    {/* Hours when this field is shut */}
                    {[
                      [from, h ? opens : to],
                      [h ? closes : to, to],
                    ].map(([a, b]) => a! < b! && <div key={a} className="absolute inset-x-0 bg-page" style={{ top: y(a!), height: (b! - a!) * PX }} />)}
                    {free.map((s) => (
                      <button
                        key={s}
                        type="button"
                        aria-label={`${toTime(s)}, ${t.free}`}
                        onClick={() => setCell({ field: f, start: s })}
                        className="group absolute inset-x-0 text-sm font-semibold text-transparent hover:bg-ball/60 hover:text-ink focus-visible:bg-ball focus-visible:text-ink"
                        style={{ top: y(s), height: STEP * PX }}
                      >
                        + {toTime(s)}
                      </button>
                    ))}
                    {shut.map(({ blackout, start, end }) => {
                      const a = Math.max(start, from);
                      const b = Math.min(end, to);
                      return (
                        a < b && (
                          <button
                            key={`c${blackout.id}`}
                            type="button"
                            onClick={() => setClosure({ blackout, field: f })}
                            className="absolute inset-x-1 flex items-start overflow-hidden rounded-lg border border-line px-2.5 py-1.5 text-left text-sm font-medium text-muted hover:border-ink"
                            style={{
                              top: y(a) + 1,
                              height: (b - a) * PX - 2,
                              background: 'repeating-linear-gradient(135deg, #eef2ee 0 6px, #e1e8e2 6px 12px)',
                            }}
                          >
                            {blackout.reason || t.closed}
                          </button>
                        )
                      );
                    })}
                    {mine.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        data-anchor={showsNow ? undefined : ''}
                        onClick={() => setOpen(b)}
                        className={`absolute inset-x-1 flex flex-col items-start overflow-hidden rounded-lg px-2.5 py-1.5 text-left leading-tight ${
                          b.status === 'NO_SHOW'
                            ? 'border border-clay/40 bg-clay-soft text-clay'
                            : b.status === 'AWAITING_PAYMENT'
                              ? 'border-2 border-dashed border-court bg-white text-court'
                            : b.source === 'OWNER'
                              ? 'bg-sky text-sky-ink hover:brightness-95'
                              : 'bg-court text-white hover:bg-ink'
                        }`}
                        style={{ top: y(toMinutes(b.startTime)) + 1, height: b.durationMinutes * PX - 2 }}
                      >
                        <span className="block text-sm">
                          {b.startTime}–{b.endTime}
                        </span>
                        <span className="block max-w-full truncate font-semibold">{b.customer.fullName}</span>
                      </button>
                    ))}
                    {showsNow && (
                      <div data-anchor className="pointer-events-none absolute inset-x-0 z-[5] h-0.5 bg-clay" style={{ top: y(now.minutes) }} />
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-sm bg-court" />
          {t.online}
        </span>
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-sm bg-[#a9c6e6]" />
          {t.byPhone}
        </span>
      </p>

      {cell && <NewEntry cell={cell} date={date} onClose={() => setCell(undefined)} onDone={refresh} />}
      {open && <BookingCard booking={open} onClose={() => setOpen(undefined)} onDone={refresh} />}
      {closure && <ClosureCard {...closure} onClose={() => setClosure(undefined)} onDone={refresh} />}
    </>
  );
}

function NewEntry({ cell, date, onClose, onDone }: { cell: FreeCell; date: string; onClose: () => void; onDone: () => void }) {
  const { t, day, money, fill, error: text } = useLang();
  const { field, start } = cell;
  const [kind, setKind] = useState<'booking' | 'closure'>('booking');
  const [minutes, setMinutes] = useState(60);
  const [weeks, setWeeks] = useState(1);
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiError>();
  const longest = kind === 'booking' ? field.maxBookingHours * 60 : 720;
  const lengths = [60, 90, 120, 180, 240, 360, 720].filter((m) => m <= longest);

  const save = async (form: FormData, skipTaken: boolean) => {
    const phone = String(form.get('guestPhone') ?? '').trim();
    setBusy(true);
    setProblem(undefined);
    try {
      if (kind === 'booking') {
        await api('/owner/bookings', 'POST', {
          fieldId: field.id,
          date,
          startTime: toTime(start),
          durationMinutes: minutes,
          guestName: form.get('guestName'),
          guestPhone: phone || undefined,
          weeks,
          skipTaken,
        });
      } else {
        await api(`/owner/fields/${field.id}/blackouts`, 'POST', {
          startAt: toInstant(date, start).toISOString(),
          endAt: toInstant(date, start + minutes).toISOString(),
          reason: String(form.get('reason') ?? '').trim() || undefined,
        });
      }
      onDone();
    } catch (err) {
      setProblem(err as ApiError);
      setBusy(false);
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void save(new FormData(e.currentTarget), false);
  };

  return (
    <Dialog title={`${field.name}, ${toTime(start)}`} onClose={onClose}>
      <p className="-mt-3 mb-4 text-muted">{day(date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <Segmented
        label={t.newBooking}
        value={kind}
        onChange={(k) => {
          setKind(k);
          setMinutes(60);
        }}
        options={[
          { value: 'booking', label: t.newBooking },
          { value: 'closure', label: t.closeTime },
        ]}
      />
      <form ref={formRef} onSubmit={submit} className="mt-4 space-y-4">
        {kind === 'booking' ? (
          <>
            <TextInput label={t.guestName} name="guestName" required minLength={2} maxLength={200} autoFocus />
            <TextInput
              label={`${t.guestPhone} (${t.optional})`}
              name="guestPhone"
              type="tel"
              inputMode="tel"
              error={problem?.fields.includes('guestPhone') ? t.phoneHint : undefined}
            />
          </>
        ) : (
          <TextInput label={`${t.reason} (${t.optional})`} name="reason" maxLength={300} />
        )}
        <Labelled label={t.duration}>
          {(a11y) => (
            <select {...a11y} className="control" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {lengths.map((m) => (
                <option key={m} value={m}>
                  {toTime(start)}–{toTime(Math.min(1440, start + m))}
                </option>
              ))}
            </select>
          )}
        </Labelled>
        {kind === 'booking' && (
          <Labelled label={t.every}>
            {(a11y) => (
              <select {...a11y} className="control" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
                <option value={1}>{t.once}</option>
                {[2, 4, 8, 12, 16, 26, 52].map((n) => (
                  <option key={n} value={n}>
                    {fill(t.weeklyUntil, { date: day(addDays(date, (n - 1) * 7), { day: 'numeric', month: 'long', year: 'numeric' }) })}
                  </option>
                ))}
              </select>
            )}
          </Labelled>
        )}
        {kind === 'booking' && (
          <p className="font-semibold">{money(priceOf(field, weekday(date), start, minutes))}</p>
        )}
        {problem?.code === 'SERIES_CONFLICT' ? (
          <div role="alert" className="space-y-3 rounded-control bg-clay-soft px-4 py-3 text-clay">
            <p>{fill(t.takenDays, { dates: problem.dates.map((d) => day(d)).join(', ') })}</p>
            {problem.dates.length < weeks && (
              <button type="button" disabled={busy} className="btn btn-plain" onClick={() => void save(new FormData(formRef.current!), true)}>
                {t.bookOthers}
              </button>
            )}
          </div>
        ) : (
          problem && <Problem>{text(problem)}</Problem>
        )}
        <button type="submit" disabled={busy} className="btn btn-main min-h-12 w-full">
          {t.save}
        </button>
      </form>
    </Dialog>
  );
}

function BookingCard({ booking: b, onClose, onDone }: { booking: Booking; onClose: () => void; onDone: () => void }) {
  const { t, day, money, fill, error: text } = useLang();
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<'one' | 'following'>();
  const [problem, setProblem] = useState<unknown>();
  const now = venueNow();
  const started = b.date < now.date || (b.date === now.date && toMinutes(b.startTime) <= now.minutes);
  const act = async (path: string, body = {}) => {
    setBusy(true);
    try {
      await api(path, 'POST', body);
      onDone();
    } catch (err) {
      setProblem(err);
      setBusy(false);
    }
  };
  return (
    <Dialog title={b.customer.fullName ?? ''} onClose={onClose}>
      <div className="space-y-1">
        <p className="font-semibold">
          {day(b.date)}, {b.startTime}–{b.endTime}
        </p>
        <p>
          {b.field.name}, {money(b.totalAmount)}
        </p>
        {b.notes && <p className="rounded-control bg-page px-3 py-2">{b.notes}</p>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge tone={b.status === 'NO_SHOW' ? 'bad' : b.status === 'AWAITING_PAYMENT' ? 'wait' : 'good'}>{t[b.status]}</Badge>
        <Badge tone="calm">{b.source === 'OWNER' ? t.byPhone : t.online}</Badge>
        {b.seriesId && <Badge tone="calm">{t.weekly}</Badge>}
        {b.paidAmount > 0 && <Badge tone="good">{fill(t.paid, { sum: money(b.paidAmount) })}</Badge>}
      </div>
      {problem !== undefined && (
        <div className="mt-3">
          <Problem>{text(problem)}</Problem>
        </div>
      )}
      <div className="mt-5 space-y-2 *:w-full">
        {b.customer.phone && (
          <a href={`tel:${b.customer.phone}`} className="btn btn-main">
            <Phone className="size-4" />
            {t.call} {showPhone(b.customer.phone)}
          </a>
        )}
        {started && b.status !== 'NO_SHOW' && (
          <button type="button" disabled={busy} onClick={() => act(`/owner/bookings/${b.id}/no-show`)} className="btn btn-plain">
            {t.noShow}
          </button>
        )}
        {!started &&
          (b.status === 'CONFIRMED' || b.status === 'AWAITING_PAYMENT') &&
          (b.seriesId ? (['one', 'following'] as const) : (['one'] as const)).map((which) => (
            <button
              key={which}
              type="button"
              disabled={busy}
              onClick={() =>
                sure === which ? act(`/bookings/${b.id}/cancel`, { following: which === 'following' }) : setSure(which)
              }
              className="btn btn-danger"
            >
              {sure === which ? t.cancelQuestion : which === 'one' ? t.cancelBooking : t.cancelFollowing}
            </button>
          ))}
      </div>
    </Dialog>
  );
}

function ClosureCard({
  blackout,
  field,
  onClose,
  onDone,
}: {
  blackout: Blackout;
  field: Field;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, day, error: text } = useLang();
  const [problem, setProblem] = useState<unknown>();
  const show = (iso: string) => {
    const at = venueNow(new Date(iso));
    return `${day(at.date)}, ${toTime(at.minutes)}`;
  };
  return (
    <Dialog title={blackout.reason || t.closed} onClose={onClose}>
      <p className="font-semibold">{field.name}</p>
      <p>
        {show(blackout.startAt)} – {show(blackout.endAt)}
      </p>
      {problem !== undefined && <Problem>{text(problem)}</Problem>}
      <button
        type="button"
        className="btn btn-main mt-5 w-full"
        onClick={() =>
          api(`/owner/blackouts/${blackout.id}`, 'DELETE').then(onDone, (err: unknown) => setProblem(err))
        }
      >
        {t.reopen}
      </button>
    </Dialog>
  );
}
