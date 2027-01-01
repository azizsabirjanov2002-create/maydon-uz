import type { Config } from '../config.js';

/** The payment services of Uzbekistan take sums only. */
export function needsSums(config: Config) {
  if (config.CURRENCY !== 'UZS' || config.CURRENCY_DECIMALS > 2) throw new Error('takes Uzbek sums: set CURRENCY=UZS');
}

/** How many tiyin are in the smallest unit that this installation uses. There are 100 to a sum. */
export const tiyinIn = (currencyDecimals: number) => 10 ** (2 - currencyDecimals);

/** Asks a payment service. Never follows it elsewhere, because the keys travel along. */
export async function askService(url: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`no JSON in the answer, HTTP ${res.status}`);
  }
}
