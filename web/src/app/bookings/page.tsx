'use client';

import { CalendarPlus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import useSWR from 'swr';
import { Guard } from '@/components/guard';
import { Badge, Dialog, Empty, Problem, Range, Segmented, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { downloadIcs } from '@/lib/calendar';
import { useLang } from '@/lib/i18n';
import { toMinutes, venueNow } from '@/lib/time';
import type { Booking } from '@/lib/types';

const TONE = { AWAITING_PAYMENT: 'wait', CONFIRMED: 'good', CANCELLED: 'calm', COMPLETED: 'calm', NO_SHOW: 'bad' } as const;

export default function Page() {
  return (
    <Suspense>
      <Guard role="USER">{() => <MyBookings />}</Guard>
    </Suspense>
  );
}

/** Minutes until the start, on the venue's clock. */
function lead(b: Booking) {
  const now = venueNow();
  const days = (Date.parse(b.date) - Date.parse(now.date)) / 86_400_000;
  return days * 1440 + toMinutes(b.startTime) - now.minutes;
}

function MyBookings() {
  const { t, day, money, fill, error: text } = useLang();
  /** The booking a payment page just sent the player back for */
  const params = useSearchParams();
  const back = Number(params.get('paid'));
  const declined = params.has('declined');
  const [problem, setProblem] = useState<unknown>();
  const [tab, setTab] = useState<'next' | 'past'>('next');
  const [cancelling, setCancelling] = useState<Booking>();
  const { data, error, mutate } = useSWR<{ bookings: Booking[] }>('/bookings/my?limit=100', {
    // The payment service tells the server, not this page, so look until the news is there
    refreshInterval: (latest) => (latest?.bookings.some((b) => b.status === 'AWAITING_PAYMENT') ? 3000 : 0),
  });

  const isNext = (b: Booking) =>
    (b.status === 'CONFIRMED' || b.status === 'AWAITING_PAYMENT') && lead(b) + b.durationMinutes > 0;
  const pay = (b: Booking) =>
    api<{ payment: { url: string } }>(`/bookings/${b.id}/pay`, 'POST', {}).then(
      ({ payment }) => window.location.assign(payment.url),
      setProblem,
    );
  const rows = data?.bookings.filter((b) => isNext(b) === (tab === 'next')) ?? [];
  if (tab === 'next') rows.reverse(); // the API lists the latest first, the soonest game matters here

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">{t.myBookings}</h1>
      <div className="mb-5 max-w-xs">
        <Segmented
          label={t.myBookings}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'next', label: t.upcoming },
            { value: 'past', label: t.past },
          ]}
        />
      </div>
      {problem !== undefined && (
        <div className="mb-4">
          <Problem>{text(problem)}</Problem>
        </div>
      )}
      {error ? (
        <Problem onRetry={() => void mutate()}>{text(error)}</Problem>
      ) : !data ? (
        <Skeleton className="h-32" />
      ) : rows.length === 0 ? (
        <Empty title={t.noBookings} text={t.noBookingsText}>
          <Link href="/" className="btn btn-main">
            {t.find}
          </Link>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((b) => (
            <li key={b.id} className="card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-lg leading-snug font-bold">
                  {day(b.date, { weekday: 'short', day: 'numeric', month: 'long' })}, <Range from={b.startTime} to={b.endTime} />
                </p>
                <Badge tone={TONE[b.status]}>{t[b.status]}</Badge>
              </div>
              <p className="mt-1">
                {b.venue.name}, {b.field.name}
              </p>
              <p className="text-muted">
                {b.venue.address}. {money(b.totalAmount)}
                {b.paidAmount > 0 && `. ${fill(t.paid, { sum: money(b.paidAmount) })}`}
                {b.refundedAmount > 0 && `. ${fill(b.refundPending ? t.refundDue : t.refunded, { sum: money(b.refundedAmount) })}`}
              </p>
              {b.status === 'AWAITING_PAYMENT' && b.id === back && (
                <p className="mt-3 rounded-control bg-sky px-4 py-3 text-sky-ink">{declined ? t.declined : t.checkingPayment}</p>
              )}
              {tab === 'next' && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {b.status === 'AWAITING_PAYMENT' && (
                    <button type="button" onClick={() => pay(b)} className="btn btn-main">
                      {t.toPayment}
                    </button>
                  )}
                  <button type="button" hidden={b.status !== 'CONFIRMED'} onClick={() => downloadIcs(b)} className="btn btn-plain">
                    <CalendarPlus className="size-5" />
                    {t.addToCalendar}
                  </button>
                  {lead(b) > 0 && (
                    <button type="button" onClick={() => setCancelling(b)} className="btn btn-danger">
                      {t.cancelBooking}
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {cancelling && (
        <CancelDialog
          booking={cancelling}
          onClose={() => setCancelling(undefined)}
          onDone={() => {
            setCancelling(undefined);
            void mutate();
          }}
        />
      )}
    </div>
  );
}

function CancelDialog({ booking: b, onClose, onDone }: { booking: Booking; onClose: () => void; onDone: () => void }) {
  const { t, day, fill, error: text } = useLang();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  return (
    <Dialog title={t.cancelQuestion} onClose={onClose}>
      <p>
        {b.venue.name}, {b.field.name}. {day(b.date)}, <Range from={b.startTime} to={b.endTime} />.
      </p>
      {lead(b) < b.freeCancellationHours * 60 && (
        <p className="mt-3 rounded-control bg-clay-soft px-4 py-3 text-clay">{fill(t.lateCancel, { n: b.freeCancellationHours })} {b.paidAmount > 0 && t.noRefundNow}</p>
      )}
      {problem !== undefined && (
        <div className="mt-3">
          <Problem>{text(problem)}</Problem>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2 *:flex-1">
        <button type="button" onClick={onClose} className="btn btn-plain">
          {t.keep}
        </button>
        <button
          type="button"
          disabled={busy}
          className="btn btn-danger"
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/bookings/${b.id}/cancel`, 'POST', {});
              onDone();
            } catch (err) {
              setProblem(err);
              setBusy(false);
            }
          }}
        >
          {t.cancelBooking}
        </button>
      </div>
    </Dialog>
  );
}
