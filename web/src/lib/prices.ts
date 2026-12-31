import { toMinutes } from './time';
import type { Field } from './types';

/** What the API will charge: half hour by half hour, special prices first. Only to show it beforehand. */
export function priceOf(field: Pick<Field, 'pricePerHour' | 'priceRules'>, weekday: number, start: number, minutes: number) {
  const rules = field.priceRules.filter((r) => r.days.includes(weekday));
  let halves = 0;
  for (let at = start; at < start + minutes; at += 30) {
    halves += rules.find((r) => at >= toMinutes(r.from) && at < toMinutes(r.to))?.pricePerHour ?? field.pricePerHour;
  }
  return Math.round(halves / 2);
}
