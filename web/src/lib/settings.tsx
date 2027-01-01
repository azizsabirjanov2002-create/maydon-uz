'use client';

import { type ReactNode, useEffect } from 'react';
import useSWR from 'swr';
import { api } from './api';

/** What this installation is about. Comes from the API, so one set of settings rules both. */
export interface Settings {
  siteName: string;
  timeZone: string;
  currency: string;
  currencyDecimals: number;
  callingCode: string | null;
  languages: string[];
  mapCenter: { lat: number; lng: number };
  payment: { perOwner: boolean; required: boolean; depositPercent: number; holdMinutes: number } | null;
  /** Owners may have to pay for the service */
  serviceFee: boolean;
}

let current: Settings | undefined;

/** The settings never change while the app is open, so plain functions may read them too. */
export function settings(): Settings {
  if (!current) throw new Error('settings are used outside <SettingsGate>');
  return current;
}

/** Shows the app once the settings are there. */
export function SettingsGate({ children }: { children: ReactNode }) {
  const { data, error, mutate } = useSWR<Settings>('/config', (path: string) => api<Settings>(path), {
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });
  current = data ?? current;
  useEffect(() => {
    if (data) document.title = data.siteName;
  }, [data]);
  if (current) return children;
  if (error) {
    return (
      <div role="alert" className="grid min-h-dvh place-content-center gap-4 p-6 text-center">
        <p className="text-lg font-semibold">Cannot reach the server.</p>
        <button type="button" className="btn btn-main" onClick={() => void mutate()}>
          Try again
        </button>
      </div>
    );
  }
  return <div role="status" aria-label="Loading" className="h-14 bg-ink" />;
}
