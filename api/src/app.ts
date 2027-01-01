import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyLoggerOptions } from 'fastify';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { accountRoutes } from './modules/accounts.js';
import { adminRoutes } from './modules/admin.js';
import { authRoutes } from './modules/auth.js';
import { bookingRoutes } from './modules/bookings.js';
import { catalogRoutes } from './modules/catalog.js';
import { adminFeeRoutes, ownerFeeRoutes } from './modules/fees.js';
import { paymentRoutes } from './modules/payments.js';
import { ownerRoutes } from './modules/owner.js';
import { prismaPlugin } from './plugins/prisma.js';
import { AppError } from './shared/errors.js';
import { loadPayments, type PaymentService } from './shared/payments.js';
import { createSmsProvider, type SmsProvider } from './shared/sms.js';

export interface AppContext {
  config: Config;
  sms: SmsProvider;
  /** Null when this installation takes no online payments */
  payments: PaymentService | null;
}

declare module 'fastify' {
  interface FastifyInstance {
    context: AppContext;
  }
}

/** Builds the API without listening. Pass your own `sms` or `payments` to replace the configured ones. */
export async function buildApp(config: Config, overrides: Partial<Omit<AppContext, 'config'>> & { log?: FastifyLoggerOptions['stream'] } = {}): Promise<FastifyInstance> {
  const context: AppContext = {
    config,
    sms: overrides.sms ?? createSmsProvider(config),
    payments: overrides.payments !== undefined ? overrides.payments : await loadPayments(config),
  };
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    logger: config.NODE_ENV === 'test' ? false : { level: 'info', stream: overrides.log },
  });

  app.decorate('context', context);

  app.setErrorHandler((err: FastifyError | AppError | ZodError, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(422).send({
        error: 'VALIDATION',
        message: 'Some fields are not valid',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    const status = err.statusCode ?? 500;
    if (status < 500) {
      return reply.status(status).send({
        error: status === 429 ? 'RATE_LIMIT' : (err.code ?? 'BAD_REQUEST'),
        message: err.message,
      });
    }
    req.log.error({ err }, 'request failed');
    return reply.status(500).send({ error: 'INTERNAL', message: 'Something went wrong' });
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: 'NOT_FOUND', message: 'No such endpoint' }),
  );

  await app.register(cors, {
    origin: config.CORS_ORIGINS,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });
  await app.register(rateLimit, { global: false });
  await app.register(jwt, { secret: config.JWT_SECRET });
  await app.register(prismaPlugin, { databaseUrl: config.DATABASE_URL });

  app.get('/health', async () => {
    await app.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  });
  await app.register(
    async (v1) => {
      await v1.register((r) => authRoutes(r, context), { prefix: '/auth' });
      await v1.register((r) => catalogRoutes(r, context));
      await v1.register((r) => bookingRoutes(r, context), { prefix: '/bookings' });
      await v1.register((r) => paymentRoutes(r, context), { prefix: '/payments' });
      await v1.register((r) => ownerRoutes(r, context), { prefix: '/owner' });
      await v1.register((r) => accountRoutes(r, context), { prefix: '/owner' });
      await v1.register((r) => ownerFeeRoutes(r, context), { prefix: '/owner' });
      await v1.register((r) => adminRoutes(r, context), { prefix: '/admin' });
      await v1.register((r) => adminFeeRoutes(r, context), { prefix: '/admin' });
    },
    { prefix: '/api/v1' },
  );
  return app;
}
