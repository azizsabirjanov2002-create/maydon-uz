import { z } from 'zod';

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32, 'must be at least 32 characters, try: openssl rand -hex 32'),
    TIMEZONE: z
      .string()
      .default('Asia/Tashkent')
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, 'is not a known IANA time zone'),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
    TRUST_PROXY: flag,
    SMS_PROVIDER: z.enum(['console', 'webhook']).default('console'),
    SMS_WEBHOOK_URL: z.string().default(''),
    SMS_WEBHOOK_TOKEN: z.string().default(''),
    MAX_ACTIVE_BOOKINGS_PER_USER: z.coerce.number().int().min(1).default(3),
    MIN_LEAD_MINUTES: z.coerce.number().int().min(0).default(30),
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
    if (env.SMS_PROVIDER === 'webhook' && !z.string().url().safeParse(env.SMS_WEBHOOK_URL).success) {
      ctx.addIssue({ code: 'custom', path: ['SMS_WEBHOOK_URL'], message: 'must be a URL when SMS_PROVIDER=webhook' });
    }
  });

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
