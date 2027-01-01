'use client';

import useSWR from 'swr';
import { BillLine, Price, useMonth } from '@/components/bill';
import { Guard } from '@/components/guard';
import { Empty, Problem, Skeleton } from '@/components/ui';
import { useLang } from '@/lib/i18n';
import type { Bill, Tariff } from '@/lib/types';

interface Fee {
  tariff: Tariff | null;
  from: string | null;
  details: string | null;
  bills: Bill[];
}

export default function Page() {
  return <Guard role="OWNER">{() => <Bills />}</Guard>;
}

function Bills() {
  const { t, fill, error: text } = useLang();
  const month = useMonth();
  const { data, error, mutate } = useSWR<Fee>('/owner/service-fee');
  if (error) return <Problem onRetry={() => void mutate()}>{text(error)}</Problem>;
  if (!data) return <Skeleton className="h-48" />;
  const owes = data.bills.some((b) => b.status === 'OPEN');
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-2xl font-extrabold tracking-tight">{t.feeTitle}</h1>
      <section aria-label={t.feeTitle} className="card mb-4 p-4 sm:p-5">
        <h2 className="text-lg font-bold">{data.from ? fill(t.feeFrom, { month: month(data.from) }) : t.feeFree}</h2>
        {data.from && data.tariff && (
          <>
            <div className="mt-3">
              <Price tariff={data.tariff} />
            </div>
            <p className="mt-3 text-muted">{t.feeOwnerText}</p>
          </>
        )}
        {owes && data.details && (
          <div className="mt-4 border-t border-line pt-4">
            <h3 className="font-bold">{t.feeHowToPay}</h3>
            <p className="mt-1 wrap-anywhere whitespace-pre-line select-all">{data.details}</p>
          </div>
        )}
      </section>
      {data.bills.length > 0 ? (
        <ul aria-label={t.bills} className="card divide-y divide-line px-4 sm:px-5">
          {data.bills.map((b) => (
            <li key={b.id} className="py-4">
              <BillLine bill={b} />
            </li>
          ))}
        </ul>
      ) : (
        data.from && <Empty title={t.noBills} />
      )}
    </div>
  );
}
