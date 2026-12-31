import { z } from 'zod';
import { Time } from './validation.js';

/** Another price for some hours of some days, for example evenings and weekends. */
export interface PriceRule {
  /** 0 = Monday ... 6 = Sunday */
  days: number[];
  from: number;
  to: number;
  pricePerHour: number;
}

export const PricePerHour = z.number().int().min(0).max(1_000_000_000);

export const PriceRulesBody = z.object({
  rules: z
    .array(
      z
        .object({
          days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
          from: Time,
          to: Time,
          pricePerHour: PricePerHour,
        })
        .refine((r) => r.to > r.from, 'to must be after from')
        .refine((r) => r.from % 30 === 0 && r.to % 30 === 0, 'times must be on the hour or half past'),
    )
    .max(20)
    .refine(
      (rules) =>
        !rules.some((a, i) =>
          rules.some((b, k) => k > i && a.from < b.to && b.from < a.to && a.days.some((d) => b.days.includes(d))),
        ),
      'two prices cover the same time',
    ),
});

/** The column is written only from PriceRulesBody, so its shape is known. */
export const rulesOf = (field: { priceRules: unknown }) => field.priceRules as PriceRule[];

/** Adds up half hours, so a game may start at the day price and end at the evening one. */
export function priceOf(
  field: { pricePerHour: number; priceRules: unknown },
  dayOfWeek: number,
  start: number,
  durationMinutes: number,
): number {
  const rules = rulesOf(field).filter((r) => r.days.includes(dayOfWeek));
  let halves = 0;
  for (let at = start; at < start + durationMinutes; at += 30) {
    halves += rules.find((r) => at >= r.from && at < r.to)?.pricePerHour ?? field.pricePerHour;
  }
  return Math.round(halves / 2);
}
