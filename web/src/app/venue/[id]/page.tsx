'use client';

import { CalendarPlus, Check, ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import useSWR from 'swr';
import { Court } from '@/components/court';
import { DayStrip } from '@/components/day-strip';
import { useMe } from '@/components/shell';
import { Dialog, Labelled, Problem, Range, Segmented, Skeleton } from '@/components/ui';
import { type ApiError, api } from '@/lib/api';
import { downloadIcs } from '@/lib/calendar';
import { useLang } from '@/lib/i18n';
import { isDate, toMinutes, venueNow } from '@/lib/time';
import { settings } from '@/lib/settings';
import type { Booking, Field, Policy, Slot, Venue } from '@/lib/types';

const POLICY_HOURS: Record<Policy, number> = { SOFT: 1, STANDARD: 3, STRICT: 24 };

export default function Page() {
  return (
    <Suspense>
      <VenuePage />
    </Suspense>
  );
}

function VenuePage() {
  const { id } = useParams<{ id: string }>();
  const { t, error: text } = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const { data, error, mutate } = useSWR<{ venue: Venue }>(`/venues/${id}`);

  if (error) return <Problem onRetry={() => void mutate()}>{text(error)}</Problem>;
  if (!data) return <Skeleton />;
  const { venue } = data;
  const field = venue.fields.find((f) => f.id === Number(params.get('field'))) ?? venue.fields[0];
  const set = (next: Record<string, string | null>) => {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v === null ? q.delete(k) : q.set(k, v);
    router.replace(`/venue/${id}?${q}`, { scroll: false });
  };

  return (
    <>
      <Link href="/" className="-ml-1 inline-flex min-h-10 items-center gap-1 font-medium text-muted hover:text-ink">
        <ChevronLeft className="size-5" />
        {t.back}
      </Link>
      <h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">{venue.name}</h1>
      <p className="mt-1 text-muted">
        <a href={`https://www.openstreetmap.org/?mlat=${venue.lat}&mlon=${venue.lng}#map=16/${venue.lat}/${venue.lng}`} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-ink">
          {venue.address}, {venue.city}
        </a>
      </p>
      {venue.description && <p className="mt-3 max-w-2xl">{venue.description}</p>}
      {venue.photos.length > 0 && (
        <div className="no-bar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {venue.photos.map((src) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={src} src={src} alt="" className="h-44 rounded-card object-cover" />
          ))}
        </div>
      )}
      <div className="mt-6 gap-8 lg:grid lg:grid-cols-[20rem_minmax(0,1fr)]">
        <section aria-label={t.fields}>
          <h2 className="mb-2 text-lg font-bold">{t.fields}</h2>
          <ul className="no-bar -mx-4 flex gap-3 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
            {venue.fields.map((f) => (
              <li key={f.id} className="shrink-0">
                <FieldCard field={f} chosen={f.id === field?.id} onChoose={() => set({ field: String(f.id), time: null })} />
              </li>
            ))}
          </ul>
        </section>
        {field && <Picker key={field.id} venueId={venue.id} paysOnline={!!venue.paysOnline} field={field} set={set} />}
      </div>
    </>
  );
}

function FieldCard({ field, chosen, onChoose }: { field: Field; chosen: boolean; onChoose: () => void }) {
  const { t, sport, money, fill } = useLang();
  const cheapest = Math.min(field.pricePerHour, ...field.priceRules.map((r) => r.pricePerHour));
  const has = [
    field.hasLighting && t.light,
    field.hasLockerRoom && t.locker,
    field.hasShower && t.shower,
    field.hasParking && t.parking,
  ].filter(Boolean);
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className="card flex h-full w-64 flex-col overflow-hidden text-left hover:border-ink aria-pressed:border-ink aria-pressed:ring-2 aria-pressed:ring-ink lg:w-full"
    >
      <Court sport={field.sportCategory.slug} coverage={field.coverageType} className="h-24 w-full shrink-0" />
      <span className="block w-full p-3.5">
        <span className="flex items-baseline justify-between gap-2">
          <span className="font-bold">{field.name}</span>
          <span className="text-sm text-muted">{sport(field.sportCategory)}</span>
        </span>
        <span className="mt-0.5 block font-semibold">
          {field.priceRules.length > 0 ? fill(t.fromPrice, { sum: money(cheapest) }) : money(field.pricePerHour)}{' '}
          <span className="font-normal text-muted">{t.perHour}</span>
        </span>
        <span className="mt-1.5 block text-sm text-muted">
          {[field.coverageType && t[field.coverageType], ...has].filter(Boolean).join(', ')}
        </span>
      </span>
    </button>
  );
}

function Picker({
  venueId,
  paysOnline,
  field,
  set,
}: {
  venueId: number;
  paysOnline: boolean;
  field: Field;
  set: (next: Record<string, string | null>) => void;
}) {
  const { t, day, money, fill, error: text } = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const { data: me } = useMe();
  const today = venueNow().date;
  const asked = params.get('date');
  const date = isDate(asked) && asked >= today ? asked : today;
  const longest = field.maxBookingHours * 60;
  const duration = Math.min(Number(params.get('duration')) || 60, longest);
  const [confirming, setConfirming] = useState(false);
  const [lost, setLost] = useState(false);

  const { data, error, mutate } = useSWR<{ isClosed: boolean; slots: Slot[] }>(
    `/fields/${field.id}/slots?date=${date}&durationMinutes=${duration}`,
    { keepPreviousData: false, refreshInterval: 60_000 },
  );
  const chosen = data?.slots.find((s) => s.startTime === params.get('time'));
  const groups = [
    { label: t.morning, from: 0, to: 720 },
    { label: t.afternoon, from: 720, to: 1020 },
    { label: t.evening, from: 1020, to: 1441 },
  ].map((g) => ({
    ...g,
    slots: data?.slots.filter((s) => toMinutes(s.startTime) >= g.from && toMinutes(s.startTime) < g.to) ?? [],
  }));
  // Prices under the times only where they differ
  const pricesDiffer = new Set(data?.slots.map((s) => s.price)).size > 1;
  const lengths = [
    { value: 60, label: t.hour1 },
    { value: 90, label: t.hour15 },
    { value: 120, label: t.hour2 },
    { value: 180, label: t.hour3 },
  ].filter((l) => l.value <= longest);

  const go = () => {
    // The chosen time is in the address, so it survives signing in and confirming the phone.
    const back = encodeURIComponent(window.location.pathname + window.location.search);
    if (!me) router.push(`/login?role=USER&next=${back}`);
    else if (me.role === 'USER' && !me.isPhoneVerified) router.push(`/verify?next=${back}`);
    else setConfirming(true);
  };

  return (
    <section aria-label={t.freeTime} className="mt-7 min-w-0 lg:mt-0">
      <h2 className="mb-2 text-lg font-bold">{t.freeTime}</h2>
      <DayStrip value={date} days={Math.min(field.bookingHorizonDays, 30) + 1} onChange={(d) => set({ date: d, time: null })} />
      <div className="mt-3 max-w-md">
        <Segmented label={t.duration} value={duration} options={lengths} onChange={(v) => set({ duration: String(v), time: null })} />
      </div>

      <div className="mt-5 min-h-48">
        {lost && (
          <div className="mb-4">
            <Problem>{t.errors.SLOT_TAKEN}</Problem>
          </div>
        )}
        {error ? (
          <Problem onRetry={() => void mutate()}>{text(error)}</Problem>
        ) : !data ? (
          <Skeleton rows={1} className="h-48" />
        ) : data.slots.length === 0 ? (
          <p className="card px-5 py-10 text-center text-muted">{data.isClosed ? t.closedDay : t.noSlots}</p>
        ) : (
          groups
            .filter((g) => g.slots.length > 0)
            .map((g) => (
              <div key={g.label} role="group" aria-label={g.label} className="mb-5">
                <h3 className="mb-2 text-sm font-medium text-muted">{g.label}</h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2 tabular-nums">
                  {g.slots.map((s) => (
                    <button
                      key={s.startTime}
                      type="button"
                      aria-pressed={s === chosen}
                      onClick={() => {
                        setLost(false);
                        set({ time: s === chosen ? null : s.startTime });
                      }}
                      className="min-h-12 rounded-control border border-line bg-white text-[17px] font-semibold hover:border-ink aria-pressed:border-ink aria-pressed:bg-ball aria-pressed:ring-1 aria-pressed:ring-ink"
                    >
                      {s.startTime}
                      {pricesDiffer && <span className="block pb-1 text-xs font-normal text-ink/70">{money(s.price, true)}</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:sticky md:bottom-4 md:z-10 md:mt-2 md:rounded-card md:border md:px-5 md:pb-3 md:shadow-lg">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          {chosen ? (
            <p aria-live="polite" className="min-w-0 leading-snug">
              <span className="block font-semibold">
                <span className="inline-block">{day(date)},</span> <Range from={chosen.startTime} to={chosen.endTime} />
              </span>
              <span className="whitespace-nowrap text-muted">{money(chosen.price)}</span>
            </p>
          ) : (
            <p className="text-muted">{t.pickTime}</p>
          )}
          <button type="button" disabled={!chosen || (!!me && me.role !== 'USER')} onClick={go} className="btn btn-main shrink-0">
            {me ? t.book : t.signInToBook}
          </button>
        </div>
        {me && me.role !== 'USER' && <p className="mt-1 text-sm text-muted">{t.wrongRole}</p>}
      </div>

      {confirming && chosen && (
        <Confirm
          paysOnline={paysOnline}
          field={field}
          date={date}
          slot={chosen}
          duration={duration}
          rule={fill(t.cancelRule, { n: POLICY_HOURS[field.cancellationPolicy] })}
          onClose={() => setConfirming(false)}
          onBooked={() => void mutate()}
          onTaken={() => {
            setConfirming(false);
            setLost(true);
            set({ time: null });
            void mutate();
          }}
          onUnverified={() =>
            router.push(`/verify?next=${encodeURIComponent(`/venue/${venueId}?${params}`)}`)
          }
        />
      )}
    </section>
  );
}

function Confirm(props: {
  paysOnline: boolean;
  field: Field;
  date: string;
  slot: Slot;
  duration: number;
  rule: string;
  onClose: () => void;
  onBooked: () => void;
  onTaken: () => void;
  onUnverified: () => void;
}) {
  const { t, day, money, fill, error: text } = useLang();
  const router = useRouter();
  const payment = props.paysOnline ? settings().payment : null;
  const deposit = payment && props.slot.price > 0 ? Math.ceil((props.slot.price * payment.depositPercent) / 100) : 0;
  const [payOnline, setPayOnline] = useState(!!payment?.required);
  const pays = payOnline && deposit > 0;
  // Kept here because the slot list no longer has this slot once it is booked.
  const [slot] = useState(props.slot);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [booked, setBooked] = useState<Booking>();

  const submit = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const made = await api<{ booking: Booking; payment: { url: string } | null }>('/bookings', 'POST', {
        fieldId: props.field.id,
        date: props.date,
        startTime: slot.startTime,
        durationMinutes: props.duration,
        notes: notes.trim() || undefined,
        payOnline: pays,
      });
      if (made.payment) {
        window.location.assign(made.payment.url);
        return; // the button stays busy until the payment page opens
      }
      setBooked(made.booking);
    } catch (err) {
      const { code } = err as ApiError;
      if (code === 'SLOT_TAKEN') props.onTaken();
      else if (code === 'PHONE_NOT_VERIFIED') props.onUnverified();
      else setProblem(text(err));
      setBusy(false);
    }
  };

  const summary = (
    <dl className="rounded-control bg-page p-4">
      <dt className="sr-only">{t.when}</dt>
      <dd className="text-lg font-bold">
        {day(props.date, { weekday: 'long', day: 'numeric', month: 'long' })}, <Range from={slot.startTime} to={slot.endTime} />
      </dd>
      <dt className="sr-only">{t.fields}</dt>
      <dd className="mt-0.5">{props.field.name}</dd>
      <dt className="sr-only">{t.price}</dt>
      <dd className="mt-2 font-semibold">
        {money(slot.price)}
        {!deposit && <span className="font-normal text-muted"> {t.payOnSite.toLowerCase()}</span>}
      </dd>
    </dl>
  );

  if (booked) {
    const leave = () => {
      props.onBooked();
      router.push('/bookings');
    };
    return (
      <Dialog title={t.bookedTitle} onClose={leave}>
        <p className="mb-4 flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ball">
            <Check className="size-5" strokeWidth={3} />
          </span>
          {t.bookedText}
        </p>
        {summary}
        <div className="mt-5 flex flex-wrap gap-2 *:flex-1">
          <button type="button" onClick={() => downloadIcs(booked)} className="btn btn-plain">
            <CalendarPlus className="size-5" />
            {t.addToCalendar}
          </button>
          <button type="button" onClick={leave} className="btn btn-main">
            {t.showAll}
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={t.confirmTitle} onClose={props.onClose}>
      {summary}
      <div className="mt-4">
        <Labelled label={`${t.notes} (${t.optional})`}>
          {(a11y) => <textarea {...a11y} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} className="control" />}
        </Labelled>
      </div>
      {deposit > 0 && !payment!.required && (
        <div className="mt-4">
          <Segmented
            label={t.payment}
            value={payOnline ? 'online' : 'venue'}
            onChange={(v) => setPayOnline(v === 'online')}
            options={[
              { value: 'venue', label: t.payAtVenue },
              { value: 'online', label: t.payOnline },
            ]}
          />
        </div>
      )}
      {pays && (
        <p className="mt-3">
          <b>{fill(deposit < slot.price ? t.payDeposit : t.payFull, { sum: money(deposit) })}</b>
          <span className="block text-sm text-muted">{fill(t.holdNote, { n: payment!.holdMinutes })}</span>
        </p>
      )}
      <p className="mt-3 text-sm text-muted">
        {props.rule} {pays && t.noRefund}
      </p>
      {problem && (
        <div className="mt-3">
          <Problem>{problem}</Problem>
        </div>
      )}
      <button type="button" disabled={busy} onClick={submit} className="btn btn-main mt-4 min-h-12 w-full">
        {busy ? t.booking : pays ? t.toPayment : t.confirmButton}
      </button>
    </Dialog>
  );
}
