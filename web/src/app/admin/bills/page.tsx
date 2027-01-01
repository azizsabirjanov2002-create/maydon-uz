'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { BillLine, Price, useMonth } from '@/components/bill';
import { Guard } from '@/components/guard';
import { Dialog, Problem, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { showPhone } from '@/lib/phone';
import type { Bill, Tariff } from '@/lib/types';

interface Person {
  id: number;
  fullName: string;
  phone: string;
}
interface Fees {
  tariff: Tariff | null;
  /** YYYY-MM */
  thisMonth: string;
  owners: (Person & { from: string | null; venues: string[] })[];
  bills: (Bill & { owner: Person })[];
}
type Act = 'paid' | 'cancel';

function monthAfter(month: string) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export default function Page() {
  return <Guard role="ADMIN">{() => <ServiceFee />}</Guard>;
}

function ServiceFee() {
  const { t, fill, error: text } = useLang();
  const month = useMonth();
  const { data, error, mutate } = useSWR<Fees>('/admin/service-fee');
  const [asked, setAsked] = useState<{ bill: Fees['bills'][number]; act: Act }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  if (error) return <Problem onRetry={() => void mutate()}>{text(error)}</Problem>;
  if (!data) return <Skeleton />;

  const run = async (path: string, method: 'POST' | 'PUT', body: object) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(path, method, body);
      setAsked(undefined);
    } catch (err) {
      setProblem(err);
    }
    await mutate();
    setBusy(false);
  };
  // An owner should know before the month begins
  const first = monthAfter(data.thisMonth);
  const nameOf = (act: Act) => (act === 'paid' ? t.markPaid : t.writeOff);

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-3 text-2xl font-extrabold tracking-tight">{t.feeTitle}</h1>
      {data.tariff && <Price tariff={data.tariff} />}
      <p className="mt-3 mb-5 max-w-xl text-muted">{t.feeAdminText}</p>
      {problem !== undefined && !asked && (
        <div className="mb-4">
          <Problem>{text(problem)}</Problem>
        </div>
      )}

      <section aria-label={t.openBills} className="card mb-4 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{data.bills.length > 0 ? t.openBills : t.noOpenBills}</h2>
        {data.bills.length > 0 && (
          <ul className="mt-3 divide-y divide-line border-t border-line">
            {data.bills.map((bill) => (
              <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <BillLine bill={bill} who={bill.owner.fullName} />
                <div className="flex flex-wrap gap-2">
                  {(['paid', 'cancel'] as const).map((act) => (
                    <button
                      key={act}
                      type="button"
                      className={`btn ${act === 'paid' ? 'btn-plain' : 'btn-danger'}`}
                      onClick={() => {
                        setProblem(undefined);
                        setAsked({ bill, act });
                      }}
                    >
                      {nameOf(act)}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label={t.feeOwners} className="card p-4 sm:p-5">
        <h2 className="text-lg font-bold">{t.feeOwners}</h2>
        <p className="mt-1 text-muted">{fill(t.feeStartText, { month: month(first) })}</p>
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {data.owners.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div className="min-w-0">
                <p className="font-semibold">{o.fullName}</p>
                <p className="text-sm text-muted">{[showPhone(o.phone), ...o.venues].join(', ')}</p>
                <p className="text-sm font-medium">{o.from ? fill(t.feeFrom, { month: month(o.from) }) : t.feeFreeShort}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                className="btn btn-plain"
                onClick={() => run(`/admin/owners/${o.id}/service-fee`, 'PUT', { from: o.from ? null : first })}
              >
                {o.from ? t.feeStop : t.feeStart}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {asked && (
        <Dialog title={nameOf(asked.act)} onClose={() => setAsked(undefined)}>
          <div className="space-y-4">
            <BillLine bill={asked.bill} who={asked.bill.owner.fullName} />
            <p className="text-muted">{t.billSure}</p>
            {problem !== undefined && <Problem>{text(problem)}</Problem>}
            <button
              type="button"
              disabled={busy}
              className={`btn min-h-12 w-full ${asked.act === 'paid' ? 'btn-main' : 'btn-danger'}`}
              onClick={() => run(`/admin/bills/${asked.bill.id}/${asked.act}`, 'POST', {})}
            >
              {nameOf(asked.act)}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
