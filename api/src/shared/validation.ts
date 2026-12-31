import { z } from 'zod';
import { isDate, parseTime } from './time.js';

/** Any international number in E.164 form, for example +998901234567 */
export const Phone = z.string().regex(/^\+[1-9]\d{8,14}$/, 'must look like +998901234567');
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
