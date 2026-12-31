import { type CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js';
import { z } from 'zod';
import { isDate, parseTime } from './time.js';

/** Turns "+49 30 123456" into +4930123456. With a country, "030 123456" works too. */
export const phone = (country?: CountryCode) =>
  z
    .string()
    .max(40)
    .transform((value, ctx) => {
      const parsed = parsePhoneNumberFromString(value, country);
      if (!parsed?.isPossible()) {
        ctx.addIssue({ code: 'custom', message: 'must be a phone number with its country code' });
        return z.NEVER;
      }
      return parsed.number as string;
    });
export const Password = z.string().min(8).max(72);
export const DateString = z.string().refine(isDate, 'must be a real date, YYYY-MM-DD');

export const Time = z.string().transform((value, ctx) => {
  try {
    return parseTime(value);
  } catch {
    ctx.addIssue({ code: 'custom', message: 'must be HH:MM' });
    return z.NEVER;
  }
});

export const Duration = z.coerce
  .number()
  .int()
  .min(60)
  .max(1440)
  .refine((v) => v % 30 === 0, 'must be a multiple of 30');

const Id = z.coerce.number().int().positive().max(2_147_483_647);
const Params = z.object({ id: Id });

export function idParam(params: unknown): number {
  return Params.parse(params).id;
}

export const OptionalId = Id.optional();

export const Page = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
