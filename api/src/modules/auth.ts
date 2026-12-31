import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { type Role, type TokenPayload, requireRole, signTokens } from '../shared/auth.js';
import { Errors } from '../shared/errors.js';
import { messagesIn } from '../shared/messages.js';
import { Password, phone as phoneIn } from '../shared/validation.js';

const CODE_TTL_MS = 5 * 60_000;
const CODE_COOLDOWN_MS = 60_000;
const CODE_MAX_ATTEMPTS = 5;
const CODES_PER_DAY = 5;

const RefreshBody = z.object({ refreshToken: z.string() });
const VerifyBody = z.object({ code: z.string().regex(/^\d{6}$/, 'must be 6 digits') });

// Compared against when the phone is unknown, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync('no such account', 12);

export async function authRoutes(app: FastifyInstance, { config, sms }: AppContext) {
  const { prisma } = app;
  const Phone = phoneIn(config.COUNTRY);
  const Language = z.enum(config.LANGUAGES as [string, ...string[]]);
  const RegisterBody = z.object({ fullName: z.string().trim().min(2).max(200), phone: Phone, password: Password });
  const UserBody = RegisterBody.extend({ language: Language.optional() });
  const LoginBody = z.object({ phone: Phone, password: z.string().max(200) });
  const limited = {
    config: { rateLimit: { max: config.AUTH_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } },
  };

  const hashCode = (userId: number, code: string) =>
    createHmac('sha256', config.JWT_SECRET).update(`phone-code:${userId}:${code}`).digest('hex');

  function findAccount(role: Role, where: { id: number } | { phone: string }) {
    if (role === 'USER') return prisma.user.findUnique({ where });
    if (role === 'OWNER') return prisma.owner.findUnique({ where });
    return prisma.admin.findUnique({ where });
  }

  async function login(role: Role, body: unknown) {
    const { phone, password } = LoginBody.parse(body);
    const account = await findAccount(role, { phone });
    const matches = await bcrypt.compare(password, account?.passwordHash ?? DUMMY_HASH);
    if (!account || !matches) throw Errors.unauthorized('Wrong phone or password');
    if (!account.isActive) throw Errors.forbidden('Account is disabled');
    return { id: account.id, role, ...signTokens(app, account.id, role) };
  }

  app.post('/register', limited, async (req, reply) => {
    const { password, ...data } = UserBody.parse(req.body);
    if (await prisma.user.findUnique({ where: { phone: data.phone } })) {
      throw Errors.conflict('Phone number already registered');
    }
    const user = await prisma.user.create({
      data: { ...data, passwordHash: await bcrypt.hash(password, 12) },
    });
    return reply.status(201).send({ id: user.id, role: 'USER', ...signTokens(app, user.id, 'USER') });
  });

  app.post('/owner/register', limited, async (req, reply) => {
    const { password, ...data } = RegisterBody.parse(req.body);
    if (await prisma.owner.findUnique({ where: { phone: data.phone } })) {
      throw Errors.conflict('Phone number already registered');
    }
    const owner = await prisma.owner.create({
      data: { ...data, passwordHash: await bcrypt.hash(password, 12) },
    });
    return reply.status(201).send({ id: owner.id, role: 'OWNER', ...signTokens(app, owner.id, 'OWNER') });
  });

  app.post('/login', limited, (req) => login('USER', req.body));
  app.post('/owner/login', limited, (req) => login('OWNER', req.body));
  app.post('/admin/login', limited, (req) => login('ADMIN', req.body));

  app.post('/refresh', limited, async (req) => {
    const { refreshToken } = RefreshBody.parse(req.body);
    let token: TokenPayload;
    try {
      token = app.jwt.verify<TokenPayload>(refreshToken);
    } catch {
      throw Errors.unauthorized();
    }
    if (token.use !== 'refresh') throw Errors.unauthorized();
    const account = await findAccount(token.role, { id: token.sub });
    if (!account?.isActive) throw Errors.unauthorized();
    return signTokens(app, account.id, token.role);
  });

  app.get('/me', { preHandler: requireRole('USER', 'OWNER', 'ADMIN') }, async (req) => {
    const account = await findAccount(req.user.role, { id: req.user.sub });
    if (!account?.isActive) throw Errors.unauthorized();
    return {
      id: account.id,
      role: req.user.role,
      phone: account.phone,
      fullName: 'fullName' in account ? account.fullName : null,
      isPhoneVerified: 'isPhoneVerified' in account ? account.isPhoneVerified : null,
    };
  });

  /** The language of the messages this player gets. */
  app.patch('/me', { preHandler: requireRole('USER') }, async (req) => {
    const { language } = z.object({ language: Language }).parse(req.body);
    await prisma.user.update({ where: { id: req.user.sub }, data: { language } });
    return { language };
  });

  app.post('/phone/send-code', { ...limited, preHandler: requireRole('USER') }, async (req) => {
    const userId = req.user.sub;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');

    const issued = await prisma.$transaction(async (tx) => {
      // The row lock makes parallel requests take turns, so limits hold.
      const [user] = await tx.$queryRaw<{ phone: string; language: string | null; is_phone_verified: boolean }[]>`
        SELECT phone, language, is_phone_verified FROM users WHERE id = ${userId} FOR UPDATE`;
      if (!user) throw Errors.unauthorized();
      if (user.is_phone_verified) throw Errors.conflict('Phone is already confirmed');

      const now = Date.now();
      const recent = await tx.phoneVerification.findMany({
        where: { userId, createdAt: { gt: new Date(now - 24 * 3_600_000) } },
        orderBy: { createdAt: 'desc' },
      });
      if (recent[0] && now - recent[0].createdAt.getTime() < CODE_COOLDOWN_MS) throw Errors.codeCooldown();
      if (recent.length >= CODES_PER_DAY) throw Errors.codeLimit();

      const row = await tx.phoneVerification.create({
        data: { userId, codeHash: hashCode(userId, code), expiresAt: new Date(now + CODE_TTL_MS) },
      });
      return { phone: user.phone, language: user.language ?? config.LANGUAGES[0], rowId: row.id };
    });

    try {
      await sms.send({ to: issued.phone, text: messagesIn(issued.language).code(code) });
    } catch (err) {
      req.log.error({ err }, 'confirmation code was not sent');
      await prisma.phoneVerification.delete({ where: { id: issued.rowId } });
      throw Errors.smsFailed();
    }
    return { sent: true, expiresInSeconds: CODE_TTL_MS / 1000, resendAfterSeconds: CODE_COOLDOWN_MS / 1000 };
  });

  app.post('/phone/verify', { ...limited, preHandler: requireRole('USER') }, async (req) => {
    const { code } = VerifyBody.parse(req.body);
    const userId = req.user.sub;
    // Only the newest code counts.
    const latest = await prisma.phoneVerification.findFirst({ where: { userId }, orderBy: { id: 'desc' } });
    if (!latest) throw Errors.codeInvalid();

    // The attempt is counted before the code is compared, in one atomic update,
    // so parallel guesses cannot get past the limit.
    const counted = await prisma.phoneVerification.updateMany({
      where: {
        id: latest.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: CODE_MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    const matches = timingSafeEqual(Buffer.from(latest.codeHash), Buffer.from(hashCode(userId, code)));
    if (counted.count === 0 || !matches) throw Errors.codeInvalid();

    await prisma.$transaction([
      prisma.phoneVerification.update({ where: { id: latest.id }, data: { usedAt: new Date() } }),
      prisma.user.update({ where: { id: userId }, data: { isPhoneVerified: true } }),
    ]);
    return { isPhoneVerified: true };
  });
}
