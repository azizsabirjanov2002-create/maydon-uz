'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { Guard } from '@/components/guard';
import { Empty, Problem, Skeleton } from '@/components/ui';
import { VenueStatus } from '@/components/venue-status';
import { useLang } from '@/lib/i18n';
import type { OwnerVenue } from '@/lib/types';

export default function Page() {
  return <Guard role="OWNER">{() => <Venues />}</Guard>;
}

function Venues() {
  const { t, error: text } = useLang();
  const { data, error, mutate } = useSWR<{ venues: (OwnerVenue & { _count: { fields: number } })[] }>('/owner/venues');
  const add = (
    <Link href="/owner/venues/new" className="btn btn-main">
      {t.addVenue}
    </Link>
  );
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">{t.ownerVenues}</h1>
        {!!data?.venues.length && add}
      </div>
      {error ? (
        <Problem onRetry={() => void mutate()}>{text(error)}</Problem>
      ) : !data ? (
        <Skeleton className="h-24" />
      ) : data.venues.length === 0 ? (
        <Empty title={t.noVenues} text={t.noVenuesText}>
          {add}
        </Empty>
      ) : (
        <ul className="space-y-3">
          {data.venues.map((v) => (
            <li key={v.id} className="card relative p-4 hover:border-ink sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-bold">
                  <Link href={`/owner/venues/${v.id}`} className="after:absolute after:inset-0">
                    {v.name}
                  </Link>
                </h2>
                <VenueStatus venue={v} />
              </div>
              <p className="text-muted">
                {v.address}, {v.city}. {t.fields}: {v._count.fields}
              </p>
              {v.moderationNote && v.status !== 'APPROVED' && (
                <p className="mt-2 text-clay">
                  {t.moderatorNote}: {v.moderationNote}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
