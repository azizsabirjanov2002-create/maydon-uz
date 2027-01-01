'use client';

import { LocateFixed } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import useSWR from 'swr';
import { Court } from '@/components/court';
import { DayStrip } from '@/components/day-strip';
import { Empty, Problem, Segmented, Skeleton } from '@/components/ui';
import { useLang } from '@/lib/i18n';
import { settings } from '@/lib/settings';
import { addDays, isDate, venueNow } from '@/lib/time';
import type { Place, SearchResult, Sport } from '@/lib/types';

const VenueMap = dynamic(() => import('@/components/map'), { ssr: false });
const SHOWN = 5;

export default function Page() {
  return (
    <Suspense>
      <Search />
    </Suspense>
  );
}

function Search() {
  const { t, fill, sport: sportName, money, num, error: text } = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const [onMap, setOnMap] = useState(false);
  const [geo, setGeo] = useState<'idle' | 'busy' | 'denied'>('idle');

  const today = venueNow().date;
  const asked = params.get('date');
  const date = isDate(asked) && asked >= today ? asked : today;
  const duration = Number(params.get('duration')) || 60;
  const sort = params.get('sort') ?? 'distance';
  const near = /^(-?\d+\.\d+),(-?\d+\.\d+)$/.exec(params.get('at') ?? '');
  const places = useSWR<{ places: Place[] }>('/places', { revalidateOnFocus: false });
  const cities = places.data?.places ?? [];
  const city = cities.find((p) => p.name === params.get('city')) ?? cities[0];
  const at = near ? { lat: Number(near[1]), lng: Number(near[2]) } : (city ?? settings().mapCenter);

  /** The filters live in the address, so a search can be shared and Back works. */
  const set = (next: Record<string, string | null>) => {
    const q = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v === null ? q.delete(k) : q.set(k, v);
    router.replace(`/?${q}`, { scroll: false });
  };

  const sports = useSWR<{ sports: Sport[] }>('/sports');
  const sport = sports.data?.sports.find((s) => s.slug === params.get('sport')) ?? sports.data?.sports[0];
  const search = useSWR<{ results: SearchResult[] }>(
    sport &&
      (near || places.data) &&
      `/search?sportId=${sport.id}&lat=${at.lat}&lng=${at.lng}&date=${date}&durationMinutes=${duration}&sort=${sort}`,
    { keepPreviousData: true },
  );
  const results = search.data?.results;
  const failure = sports.error ?? places.error ?? search.error;

  const locate = () => {
    setGeo('busy');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setGeo('idle');
        // Three decimals are about 100 m: enough to sort by distance, not a home address.
        set({ at: `${coords.latitude.toFixed(3)},${coords.longitude.toFixed(3)}` });
      },
      () => setGeo('denied'),
      { timeout: 10_000 },
    );
  };
  const link = (id: number, field?: number, time?: string) =>
    `/venue/${id}?${new URLSearchParams({ date, duration: String(duration), ...(field ? { field: String(field) } : {}), ...(time ? { time } : {}) })}`;

  return (
    <>
      <h1 className="sr-only">{t.find}</h1>
      <div className="space-y-3">
        <div role="group" aria-label={t.sport} className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {sports.data?.sports.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={s.id === sport?.id}
              onClick={() => set({ sport: s.slug })}
              className="min-h-11 shrink-0 rounded-control border border-line bg-white px-4 text-[15px] font-semibold hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
            >
              {sportName(s)}
            </button>
          ))}
        </div>
        <DayStrip value={date} onChange={(d) => set({ date: d })} />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,17rem)_minmax(0,22rem)]">
          <div className="flex gap-2">
            <select
              aria-label={t.where}
              className="control font-medium"
              value={near ? 'near' : (city?.name ?? '')}
              onChange={(e) => (e.target.value === 'near' ? locate() : set({ city: e.target.value, at: null }))}
            >
              <option value="near">{t.nearMe}</option>
              {cities.length === 0 && <option value="">{t.mapCenter}</option>}
              {cities.map((p) => (
                <option key={p.name}>{p.name}</option>
              ))}
            </select>
            <button type="button" onClick={locate} disabled={geo === 'busy'} aria-label={t.nearMe} title={t.nearMe} className="btn btn-plain px-3">
              <LocateFixed className="size-5" />
            </button>
          </div>
          <Segmented
            label={t.duration}
            value={duration}
            onChange={(v) => set({ duration: String(v) })}
            options={[
              { value: 60, label: t.hour1 },
              { value: 90, label: t.hour15 },
              { value: 120, label: t.hour2 },
            ]}
          />
        </div>
        {geo === 'denied' && <Problem>{t.geoDenied}</Problem>}
      </div>

      <div className="mt-6 mb-3 flex items-center gap-2 sm:gap-3">
        <p aria-live="polite" className="mr-auto text-lg font-bold whitespace-nowrap">
          {results ? `${t.found}: ${results.length}` : '\u00a0'}
        </p>
        <select aria-label={t.sortBy} value={sort} onChange={(e) => set({ sort: e.target.value })} className="min-h-11 min-w-0 rounded-control bg-transparent text-right text-base font-medium">
          <option value="distance">{t.sortDistance}</option>
          <option value="price">{t.sortPrice}</option>
          <option value="earliest">{t.sortEarliest}</option>
        </select>
        {!!results?.length && (
          <button type="button" onClick={() => setOnMap(!onMap)} className="btn btn-plain">
            {onMap ? t.list : t.map}
          </button>
        )}
      </div>

      {failure ? (
        <Problem onRetry={() => void (sports.error ? sports.mutate() : places.error ? places.mutate() : search.mutate())}>{text(failure)}</Problem>
      ) : !results ? (
        <Skeleton className="h-44" />
      ) : results.length === 0 ? (
        <Empty title={t.nothingTitle} text={t.nothingText}>
          <button type="button" className="btn btn-main" onClick={() => set({ date: addDays(date, 1) })}>
            {t.nextDay}
          </button>
        </Empty>
      ) : onMap ? (
        <div className="h-[60dvh]">
          <VenueMap
            center={at}
            className="h-full"
            pins={results.map((r) => ({
              id: r.venue.id,
              lat: r.venue.lat,
              lng: r.venue.lng,
              label: money(r.minPrice),
              title: `${r.venue.name}, ${money(r.minPrice)}`,
              href: link(r.venue.id),
            }))}
          />
        </div>
      ) : (
        <ul className={`space-y-4 transition-opacity ${search.isValidating ? 'opacity-60' : ''}`}>
          {results.map((r) => (
            <li key={r.venue.id} className="card overflow-hidden sm:flex">
              <Link href={link(r.venue.id)} tabIndex={-1} aria-hidden="true" className="block sm:w-60 sm:shrink-0">
                {r.venue.photos[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.venue.photos[0]} alt="" loading="lazy" className="h-32 w-full object-cover sm:h-full" />
                ) : (
                  <Court sport={sport?.slug ?? ''} coverage={r.fields[0]?.coverageType ?? null} className="h-32 w-full sm:h-full" />
                )}
              </Link>
              <div className="min-w-0 flex-1 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0">
                    <h2 className="text-xl font-bold">
                      <Link href={link(r.venue.id)} className="hover:underline">
                        {r.venue.name}
                      </Link>
                    </h2>
                    <p className="text-muted">
                      {r.venue.address}
                      {r.distanceKm > 0 && `, ${num(r.distanceKm)} ${t.km}`}
                    </p>
                  </div>
                  <p className="font-bold whitespace-nowrap">
                    {fill(t.fromPrice, { sum: money(r.minPrice) })}
                  </p>
                </div>
                <div className="mt-4 space-y-3">
                  {r.fields.slice(0, 3).map((f) => (
                    <div key={f.id} className="sm:flex sm:items-baseline sm:gap-3">
                      <p className="mb-1.5 text-sm text-muted sm:mb-0 sm:w-24 sm:shrink-0 sm:truncate">{f.name}</p>
                      <div className="no-bar -mr-4 flex gap-2 overflow-x-auto py-0.5 pr-4 tabular-nums sm:mr-0 sm:flex-wrap sm:pr-0">
                        {f.slots.slice(0, SHOWN).map((s) => (
                          <Link
                            key={s.startTime}
                            href={link(r.venue.id, f.id, s.startTime)}
                            className="flex min-h-10 shrink-0 items-center rounded-control border border-line px-3 font-semibold hover:border-ink hover:bg-ball"
                          >
                            {s.startTime}
                          </Link>
                        ))}
                        {f.slots.length > SHOWN && (
                          <Link href={link(r.venue.id, f.id)} className="flex min-h-10 shrink-0 items-center px-2 text-[15px] font-medium underline underline-offset-4">
                            {t.more} {f.slots.length - SHOWN}
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
