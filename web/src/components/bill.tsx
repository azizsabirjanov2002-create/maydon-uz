import { Badge } from '@/components/ui';
import { useLang } from '@/lib/i18n';
import type { Bill, Tariff } from '@/lib/types';

const TONE = { OPEN: 'wait', PAID: 'good', CANCELLED: 'calm' } as const;

/** "January 2027" */
export function useMonth() {
  const { day } = useLang();
  return (month: string) => day(`${month}-01`, { month: 'long', year: 'numeric' });
}

/** What the service costs here, in words */
export function Price({ tariff }: { tariff: Tariff }) {
  const { t, fill, money, num } = useLang();
  return (
    <ul className="list-disc space-y-1 pl-5 font-medium">
      {tariff.monthly > 0 && <li>{fill(t.feeMonthly, { sum: money(tariff.monthly) })}</li>}
      {tariff.percent > 0 && <li>{fill(t.feePercent, { n: num(tariff.percent) })}</li>}
    </ul>
  );
}

/** One bill: how much, for which month, and what it is made of */
export function BillLine({ bill, who }: { bill: Bill; who?: string }) {
  const { t, fill, money, num } = useLang();
  const month = useMonth();
  const status = { OPEN: t.billOpen, PAID: t.billPaid, CANCELLED: t.billCancelled }[bill.status];
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-lg font-bold">
        {money(bill.amount)}
        {!who && <Badge tone={TONE[bill.status]}>{status}</Badge>}
      </p>
      <p className="font-medium">
        {who && `${who}, `}
        {month(bill.month)}
      </p>
      <p className="text-sm text-muted">
        {[
          bill.monthlyFee > 0 && fill(t.billVenues, { n: num(bill.venues) }),
          bill.percent > 0 && fill(t.billGames, { n: num(bill.bookings), sum: money(bill.turnover) }),
        ]
          .filter(Boolean)
          .join('. ')}
      </p>
    </div>
  );
}
