import { isSupportedCountry, type CountryCode } from 'libphonenumber-js';
import { z } from 'zod';

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const list = (v: string) => v.split(',').map((s) => s.trim()).filter(Boolean);

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** An empty line in .env means "not set". */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32, 'must be at least 32 characters, try: openssl rand -hex 32'),

    // The place this installation serves
    SITE_NAME: z.string().trim().min(1).max(60).default('Maydon'),
    TIMEZONE: z.string({ error: 'is required, for example Europe/Berlin' }).refine(isTimeZone, 'is not a known IANA time zone'),
    CURRENCY: z
      .string({ error: 'is required, for example EUR' })
      .toUpperCase()
      .refine((c) => Intl.supportedValuesOf('currency').includes(c), 'is not an ISO 4217 code'),
    CURRENCY_DECIMALS: optional(z.coerce.number().int().min(0).max(3)),
    COUNTRY: optional(
      z
        .string()
        .toUpperCase()
        .refine((c): c is CountryCode => isSupportedCountry(c), 'is not a two-letter country code'),
    ),
    LANGUAGES: z
      .string()
      .default('en')
      .transform(list)
      .pipe(z.array(z.string().regex(/^[a-z]{2,3}$/, 'must be codes like en,ru')).min(1)),
    MAP_CENTER: z
      .string({ error: 'is required: latitude,longitude, for example 52.52,13.405' })
      .transform((v) => v.split(',').map(Number))
      .refine(
        ([lat, lng, ...rest]) => rest.length === 0 && Math.abs(lat ?? NaN) <= 90 && Math.abs(lng ?? NaN) <= 180,
        'must be latitude,longitude, for example 52.52,13.405',
      )
      .transform(([lat, lng]) => ({ lat: lat!, lng: lng! })),

    /** Where people open the web app. Payment pages send them back here. */
    PUBLIC_URL: z
      .string()
      .url()
      .default('http://localhost:3001')
      .transform((v) => v.replace(/\/+$/, '')),
    /** Where payment services reach this API */
    API_URL: optional(z.string().url().transform((v) => v.replace(/\/+$/, ''))),
    CORS_ORIGINS: z.string().default('').transform(list),
    TRUST_PROXY: flag,

    SMS_PROVIDER: z.enum(['console', 'webhook']).default('console'),
    SMS_WEBHOOK_URL: z.string().default(''),
    SMS_WEBHOOK_TOKEN: z.string().default(''),

    /** off, or test, payme, click, uzum and paths of modules with your provider, see docs/PAYMENTS.md */
    PAYMENTS: z
      .string()
      .default('off')
      .transform((v) => (v.trim() === 'off' ? [] : [...new Set(list(v))])),
    /** shared: one account takes all the money. owners: every owner connects their own. */
    PAYMENT_ACCOUNTS: z.enum(['shared', 'owners']).default('shared'),
    /** Locks the keys of the owners in the database */
    ENCRYPTION_KEY: optional(z.string().min(32, 'must be at least 32 characters, try: openssl rand -hex 32')),
    PAYMENT_REQUIRED: flag,
    DEPOSIT_PERCENT: z.coerce.number().int().min(1).max(100).default(100),
    PAYMENT_HOLD_MINUTES: z.coerce.number().int().min(5).max(120).default(15),

    /** What owners pay you for the service, see docs/PAYMENTS.md. Zero and zero: nothing. */
    SERVICE_FEE_MONTHLY: z.coerce.number().int().min(0).max(2_000_000_000).default(0),
    SERVICE_FEE_PERCENT: z.coerce.number().min(0).max(100).default(0),
    /** How to pay it, shown to the owners */
    SERVICE_FEE_DETAILS: z.string().trim().max(1000).default(''),

    MAX_ACTIVE_BOOKINGS_PER_USER: z.coerce.number().int().min(1).default(3),
    MIN_LEAD_MINUTES: z.coerce.number().int().min(0).default(30),
    REMINDER_HOURS: z.coerce.number().int().min(0).max(48).default(0),
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.SMS_PROVIDER === 'console') {
      ctx.addIssue({
        code: 'custom',
        path: ['SMS_PROVIDER'],
        message: 'console prints codes to the log and is not allowed in production',
      });
    }
    if (env.NODE_ENV === 'production' && env.PAYMENTS.includes('test')) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENTS'],
        message: 'test confirms bookings without any money and is not allowed in production',
      });
    }
    if (env.PAYMENT_REQUIRED && env.PAYMENTS.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['PAYMENT_REQUIRED'], message: 'needs a payment provider in PAYMENTS' });
    }
    if (env.PAYMENTS.length > 0 && env.PAYMENT_ACCOUNTS === 'owners' && !env.ENCRYPTION_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['ENCRYPTION_KEY'],
        message: 'is required with PAYMENT_ACCOUNTS=owners, try: openssl rand -hex 32',
      });
    }
    if ((env.SERVICE_FEE_MONTHLY > 0 || env.SERVICE_FEE_PERCENT > 0) && !env.SERVICE_FEE_DETAILS) {
      ctx.addIssue({ code: 'custom', path: ['SERVICE_FEE_DETAILS'], message: 'is required with a fee: tell the owners how to pay it' });
    }
    if (env.SMS_PROVIDER === 'webhook' && !z.string().url().safeParse(env.SMS_WEBHOOK_URL).success) {
      ctx.addIssue({ code: 'custom', path: ['SMS_WEBHOOK_URL'], message: 'must be a URL when SMS_PROVIDER=webhook' });
    }
  })
  .transform((env) => ({
    ...env,
    API_URL: env.API_URL ?? `${env.PUBLIC_URL}/api/v1`,
    CORS_ORIGINS: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : [env.PUBLIC_URL],
    // Some currencies have cents on paper only. Prices are stored in the smallest unit you use.
    CURRENCY_DECIMALS:
      env.CURRENCY_DECIMALS ??
      new Intl.NumberFormat('en', { style: 'currency', currency: env.CURRENCY }).resolvedOptions().maximumFractionDigits ??
      2,
  }));

export type Config = z.infer<typeof EnvSchema>;

/** Reads and validates settings. Reports every problem at once, by variable name. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
