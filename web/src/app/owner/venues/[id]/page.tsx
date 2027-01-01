'use client';

import { ChevronLeft } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import useSWR from 'swr';
import { Court } from '@/components/court';
import { Guard } from '@/components/guard';
import { Labelled, Problem, Skeleton, TextInput } from '@/components/ui';
import { VenueStatus } from '@/components/venue-status';
import { type ApiError, api } from '@/lib/api';
import { useLang } from '@/lib/i18n';
import { settings } from '@/lib/settings';
import type { Coverage, DayHours, Field, OwnerVenue, Place, Policy, PriceRule, Sport, Venue } from '@/lib/types';

const VenueMap = dynamic(() => import('@/components/map'), { ssr: false });
const COVERAGE: Coverage[] = ['ARTIFICIAL', 'GRASS', 'PARQUET', 'CONCRETE', 'SAND', 'OTHER'];
const POLICIES: Policy[] = ['SOFT', 'STANDARD', 'STRICT'];
const TIMES = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

type EditedVenue = OwnerVenue & Venue;

export default function Page() {
  return <Guard role="OWNER">{() => <EditVenue />}</Guard>;
}

function EditVenue() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const { t, error: text } = useLang();
  const router = useRouter();
  const { data, error, mutate } = useSWR<{ venue: EditedVenue }>(isNew ? null : `/owner/venues/${id}`);
  const sports = useSWR<{ sports: Sport[] }>('/sports');
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<unknown>();

  if (error) return <Problem onRetry={() => void mutate()}>{text(error)}</Problem>;
  if (!isNew && !data) return <Skeleton />;
  const venue = data?.venue;
  const canSubmit = venue && ['DRAFT', 'NEEDS_REVISION', 'REJECTED'].includes(venue.status);
  const ready = venue?.fields.some((f) => f.schedule.length > 0);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/owner/venues" className="-ml-1 inline-flex min-h-10 items-center gap-1 font-medium text-muted hover:text-ink">
        <ChevronLeft className="size-5" />
        {t.ownerVenues}
      </Link>
      <div className="mt-1 mb-5 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">{venue?.name ?? t.addVenue}</h1>
        {venue && <VenueStatus venue={venue} />}
      </div>
      {venue?.moderationNote && venue.status !== 'APPROVED' && (
        <p className="mb-5 rounded-control bg-clay-soft px-4 py-3 text-clay">
          {t.moderatorNote}: {venue.moderationNote}
        </p>
      )}

      <VenueForm
        key={venue?.id ?? 'new'}
        venue={venue}
        onSaved={(savedId) => (isNew ? router.replace(`/owner/venues/${savedId}`) : void mutate())}
      />

      {venue && (
        <section className="mt-9">
          <h2 className="mb-3 text-xl font-bold">{t.fields}</h2>
          <div className="space-y-3">
            {venue.fields.map((f) => (
              <FieldEditor key={f.id} venueId={venue.id} field={f} sports={sports.data?.sports ?? []} onSaved={() => void mutate()} />
            ))}
            {adding || venue.fields.length === 0 ? (
              <FieldEditor
                key={`new-${venue.fields.length}`}
                venueId={venue.id}
                sports={sports.data?.sports ?? []}
                onSaved={() => {
                  setAdding(false);
                  void mutate();
                }}
              />
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="btn btn-plain w-full">
                {t.addField}
              </button>
            )}
          </div>
          {(venue.status === 'SUBMITTED' || venue.status === 'UNDER_REVIEW') && (
            <p role="alert" className="mt-6 rounded-control bg-sky px-4 py-3 text-sky-ink">
              {t.submitted}
            </p>
          )}
          {canSubmit && (
            <div className="mt-8 space-y-3">
              {problem !== undefined && <Problem>{text(problem)}</Problem>}
              {!ready && <p className="text-muted">{t.submitHint}</p>}
              <button
                type="button"
                disabled={!ready}
                className="btn btn-main min-h-12 w-full sm:w-auto"
                onClick={() =>
                  api(`/owner/venues/${venue.id}/submit`, 'POST', {}).then(
                    () => mutate(),
                    (err: unknown) => setProblem(err),
                  )
                }
              >
                {t.submit}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function VenueForm({ venue, onSaved }: { venue?: EditedVenue; onSaved: (id: number) => void }) {
  const { t, error: text } = useLang();
  const [point, setPoint] = useState(venue ? { lat: venue.lat, lng: venue.lng } : settings().mapCenter);
  const [city, setCity] = useState(venue?.city ?? '');
  const places = useSWR<{ places: Place[] }>('/places').data?.places ?? [];
  const [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle');
  const [problem, setProblem] = useState<ApiError>();
  const [start] = useState(point);
  const [center, setCenter] = useState(start);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    setState('busy');
    setProblem(undefined);
    try {
      const saved = await api<{ venue: { id: number } }>(venue ? `/owner/venues/${venue.id}` : '/owner/venues', venue ? 'PATCH' : 'POST', {
        name: value('name'),
        description: value('description') || null,
        address: value('address'),
        city: city.trim(),
        photos: value('photos').split(/\s+/).filter(Boolean),
        ...point,
      });
      setState('saved');
      onSaved(saved.venue.id);
    } catch (err) {
      setProblem(err as ApiError);
      setState('idle');
    }
  };

  return (
    <form onSubmit={submit} onChange={() => setState('idle')} className="card space-y-4 p-4 sm:p-5">
      <h2 className="text-lg font-bold">{t.venueInfo}</h2>
      <TextInput label={t.venueName} name="name" defaultValue={venue?.name} required minLength={2} maxLength={300} />
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
        <TextInput label={t.address} name="address" defaultValue={venue?.address} required minLength={5} maxLength={500} />
        <Labelled label={t.city}>
          {(a11y) => (
            <>
              <input
                {...a11y}
                className="control"
                list="cities"
                required
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  const place = places.find((p) => p.name === e.target.value);
                  if (place && !venue) {
                    setPoint({ lat: place.lat, lng: place.lng });
                    setCenter(place);
                  }
                }}
              />
              <datalist id="cities">
                {places.map((p) => (
                  <option key={p.name} value={p.name} />
                ))}
              </datalist>
            </>
          )}
        </Labelled>
      </div>
      <div role="group" aria-label={t.location}>
        <p className="mb-1.5 text-sm font-medium">{t.location}</p>
        <div className="h-64">
          <VenueMap
            key={`${center.lat},${center.lng}`}
            center={center}
            className="h-full"
            onPick={(p) => {
              setPoint(p);
              setState('idle');
            }}
          />
        </div>
        <p className="mt-1.5 text-sm text-muted">
          {t.locationHint} {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
        </p>
      </div>
      <Labelled label={`${t.about} (${t.optional})`}>
        {(a11y) => <textarea {...a11y} name="description" rows={3} maxLength={2000} defaultValue={venue?.description ?? ''} className="control" />}
      </Labelled>
      <Labelled label={`${t.photos} (${t.optional})`} hint={t.photosHint} error={problem?.fields.some((f) => f.startsWith('photos')) ? t.photosHint : undefined}>
        {(a11y) => <textarea {...a11y} name="photos" rows={2} defaultValue={venue?.photos.join('\n')} placeholder="https://" className="control" />}
      </Labelled>
      {problem && <Problem>{text(problem)}</Problem>}
      {venue?.status === 'APPROVED' && <p className="text-sm text-muted">{t.editWarning}</p>}
      <button type="submit" disabled={state === 'busy'} className="btn btn-main">
        {state === 'saved' ? t.saved : venue ? t.save : t.create}
      </button>
    </form>
  );
}

function FieldEditor({
  venueId,
  field,
  sports,
  onSaved,
}: {
  venueId: number;
  field?: Field;
  sports: Sport[];
  onSaved: () => void;
}) {
  const { t, sport, money, error: text } = useLang();
  const [open, setOpen] = useState(!field);
  const [days, setDays] = useState<(DayHours | null)[]>(() =>
    Array.from({ length: 7 }, (_, d) =>
      field ? (field.schedule.find((s) => s.dayOfWeek === d) ?? null) : { dayOfWeek: d, openTime: '08:00', closeTime: '23:00' },
    ),
  );
  const [rules, setRules] = useState<PriceRule[]>(field?.priceRules ?? []);
  /** Smallest units in one whole: 100 cents in a euro */
  const unit = 10 ** settings().currencyDecimals;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiError>();
  // If the hours fail to save after the field was created, a retry must not create it twice.
  const [createdId, setCreatedId] = useState<number>();

  const setDay = (d: number, next: DayHours | null) => setDays(days.map((x, i) => (i === d ? next : x)));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const n = (name: string) => Number(form.get(name));
    const body = {
      name: String(form.get('name')).trim(),
      sportCategoryId: n('sport'),
      pricePerHour: Math.round(n('price') * unit),
      bufferMinutes: n('buffer'),
      maxBookingHours: n('maxHours'),
      bookingHorizonDays: n('horizon'),
      coverageType: form.get('coverage'),
      cancellationPolicy: form.get('policy'),
      hasLighting: form.has('light'),
      hasLockerRoom: form.has('locker'),
      hasShower: form.has('shower'),
      hasParking: form.has('parking'),
      isActive: field ? form.has('isActive') : true,
    };
    setBusy(true);
    setProblem(undefined);
    try {
      let id = field?.id ?? createdId;
      if (id) await api(`/owner/fields/${id}`, 'PATCH', body);
      else {
        id = (await api<{ field: { id: number } }>(`/owner/venues/${venueId}/fields`, 'POST', body)).field.id;
        setCreatedId(id);
      }
      await api(`/owner/fields/${id}/schedule`, 'PUT', { days: days.filter((d) => d !== null) });
      await api(`/owner/fields/${id}/prices`, 'PUT', { rules });
      setOpen(false);
      onSaved();
    } catch (err) {
      setProblem(err as ApiError);
    } finally {
      setBusy(false);
    }
  };

  if (field && !open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`card flex w-full items-center gap-4 overflow-hidden text-left hover:border-ink ${field.isActive ? '' : 'opacity-60'}`}>
        <Court sport={field.sportCategory.slug} coverage={field.coverageType} className="min-h-20 w-28 shrink-0 self-stretch" />
        <span className="min-w-0 py-2 pr-4">
          <span className="block font-bold">{field.name}</span>
          <span className="block text-muted">
            {sport(field.sportCategory)}, {money(field.pricePerHour)} {t.perHour}
          </span>
          {field.schedule.length === 0 && <span className="block text-sm text-clay">{t.noHours}</span>}
        </span>
      </button>
    );
  }

  const feature = (name: string, label: string, on?: boolean) => (
    <label className="flex min-h-10 items-center gap-2 sm:gap-2.5">
      <input type="checkbox" name={name} defaultChecked={on} className="size-5 accent-ink" />
      {label}
    </label>
  );

  return (
    <form onSubmit={submit} className="card space-y-4 p-4 sm:p-5">
      <h3 className="text-lg font-bold">{field?.name ?? t.addField}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput label={t.fieldName} name="name" defaultValue={field?.name} required maxLength={200} />
        <Labelled label={t.sport}>
          {(a11y) => (
            <select {...a11y} key={sports.length} name="sport" className="control" defaultValue={field?.sportCategoryId}>
              {sports.map((s) => (
                <option key={s.id} value={s.id}>
                  {sport(s)}
                </option>
              ))}
            </select>
          )}
        </Labelled>
        <TextInput label={`${t.price}, ${settings().currency}`} name="price" type="number" inputMode="decimal" min={0} step={1 / unit} defaultValue={field && field.pricePerHour / unit} required />
        <Labelled label={t.surface}>
          {(a11y) => (
            <select {...a11y} name="coverage" className="control" defaultValue={field?.coverageType ?? 'ARTIFICIAL'}>
              {COVERAGE.map((c) => (
                <option key={c} value={c}>
                  {t[c]}
                </option>
              ))}
            </select>
          )}
        </Labelled>
      </div>
      <fieldset className="grid grid-cols-[auto_auto] gap-x-2 sm:grid-cols-4 sm:gap-x-4">
        {feature('light', t.light, field?.hasLighting)}
        {feature('locker', t.locker, field?.hasLockerRoom)}
        {feature('shower', t.shower, field?.hasShower)}
        {feature('parking', t.parking, field?.hasParking)}
      </fieldset>

      <fieldset>
        <legend className="mb-2 font-bold">{t.hours}</legend>
        <ul className="space-y-2">
          {days.map((d, i) => (
            <li key={i} className="flex min-h-11 items-center gap-2 sm:gap-3">
              <label className="flex w-16 shrink-0 items-center gap-2.5 font-medium">
                <input
                  type="checkbox"
                  className="size-5 accent-ink"
                  checked={d !== null}
                  onChange={(e) =>
                    setDay(i, e.target.checked ? { ...(days.find((x) => x !== null) ?? { openTime: '08:00', closeTime: '23:00' }), dayOfWeek: i } : null)
                  }
                />
                {t.days[i]}
              </label>
              {d ? (
                <>
                  {(['openTime', 'closeTime'] as const).map((key) => (
                    <select
                      key={key}
                      aria-label={`${t.days[i]}, ${key === 'openTime' ? t.start : t.close}`}
                      className="control w-auto min-w-0 flex-1 px-2 sm:flex-none sm:px-3"
                      value={d[key]}
                      onChange={(e) => setDay(i, { ...d, [key]: e.target.value })}
                    >
                      {TIMES.filter((time) => (key === 'openTime' ? time < d.closeTime : time > d.openTime)).map((time) => (
                        <option key={time}>{time}</option>
                      ))}
                    </select>
                  ))}
                </>
              ) : (
                <span className="text-muted">{t.dayOff}</span>
              )}
            </li>
          ))}
        </ul>
        {days[0] && (
          <button
            type="button"
            onClick={() => setDays(days.map((_, k) => ({ ...days[0]!, dayOfWeek: k })))}
            className="mt-2 min-h-10 text-[15px] font-semibold underline underline-offset-4"
          >
            {t.copyToAll}
          </button>
        )}
      </fieldset>

      <PriceRules rules={rules} onChange={setRules} unit={unit} />

      <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
        <TextInput label={t.buffer} name="buffer" type="number" min={0} max={120} step={5} defaultValue={field?.bufferMinutes ?? 0} required />
        <TextInput label={t.maxHours} name="maxHours" type="number" min={1} max={24} defaultValue={field?.maxBookingHours ?? 3} required />
        <TextInput label={t.horizon} name="horizon" type="number" min={1} max={365} defaultValue={field?.bookingHorizonDays ?? 14} required />
        <Labelled label={t.policy}>
          {(a11y) => (
            <select {...a11y} name="policy" className="control" defaultValue={field?.cancellationPolicy ?? 'STANDARD'}>
              {POLICIES.map((p) => (
                <option key={p} value={p}>
                  {t[p]}
                </option>
              ))}
            </select>
          )}
        </Labelled>
      </div>
      {field && feature('isActive', t.visible, field.isActive)}
      {problem && <Problem>{text(problem)}</Problem>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || sports.length === 0} className="btn btn-main">
          {t.save}
        </button>
        {field && (
          <button type="button" onClick={() => setOpen(false)} className="btn">
            {t.close}
          </button>
        )}
      </div>
    </form>
  );
}

function PriceRules({ rules, onChange, unit }: { rules: PriceRule[]; onChange: (rules: PriceRule[]) => void; unit: number }) {
  const { t } = useLang();
  const set = (i: number, next: Partial<PriceRule>) => onChange(rules.map((r, k) => (k === i ? { ...r, ...next } : r)));
  return (
    <fieldset className="border-t border-line pt-4">
      <legend className="float-left font-bold">{t.prices}</legend>
      <p className="clear-both text-sm text-muted">{t.pricesHint}</p>
      <ul className="mt-3 space-y-3">
        {rules.map((r, i) => (
          <li key={i}>
            <div role="group" aria-label={`${t.prices} ${i + 1}`} className="space-y-3 rounded-control bg-page p-3">
              <div role="group" aria-label={t.daysLabel} className="flex flex-wrap gap-1.5">
                {t.days.map((name, d) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={r.days.includes(d)}
                    // The last day stays: a price for no day means nothing
                    disabled={r.days.length === 1 && r.days[0] === d}
                    onClick={() =>
                      set(i, { days: r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d].sort((a, b) => a - b) })
                    }
                    className="min-h-10 min-w-10 rounded-control border border-line bg-white px-2 text-sm font-semibold aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
                  >
                    {name}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-end gap-3">
                {(['from', 'to'] as const).map((key) => (
                  <Labelled key={key} label={key === 'from' ? t.fromTime : t.toTime}>
                    {(a11y) => (
                      <select {...a11y} className="control w-auto" value={r[key]} onChange={(e) => set(i, { [key]: e.target.value })}>
                        {TIMES.filter((time) => (key === 'from' ? time < r.to : time > r.from)).map((time) => (
                          <option key={time}>{time}</option>
                        ))}
                      </select>
                    )}
                  </Labelled>
                ))}
                <div className="min-w-32 flex-1">
                  <TextInput
                    label={`${t.price}, ${settings().currency}`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={1 / unit}
                    required
                    defaultValue={r.pricePerHour ? r.pricePerHour / unit : ''}
                    onChange={(e) => set(i, { pricePerHour: Math.round(Number(e.target.value) * unit) })}
                  />
                </div>
                <button type="button" onClick={() => onChange(rules.filter((_, k) => k !== i))} className="btn px-2 text-clay">
                  {t.remove}
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => onChange([...rules, { days: [0, 1, 2, 3, 4, 5, 6], from: '18:00', to: '23:00', pricePerHour: 0 }])}
        className="mt-2 min-h-10 text-[15px] font-semibold underline underline-offset-4"
      >
        {t.addPrice}
      </button>
    </fieldset>
  );
}
