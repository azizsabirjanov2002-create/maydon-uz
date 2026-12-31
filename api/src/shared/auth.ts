import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Errors } from './errors.js';

export type Role = 'USER' | 'OWNER' | 'ADMIN';

export interface TokenPayload {
  sub: number;
  role: Role;
  /** Keeps a refresh token from being used as an access token and the reverse. */
  use: 'access' | 'refresh';
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: TokenPayload;
    user: TokenPayload;
  }
}

export function signTokens(app: FastifyInstance, sub: number, role: Role) {
  return {
    accessToken: app.jwt.sign({ sub, role, use: 'access' }, { expiresIn: '15m' }),
    refreshToken: app.jwt.sign({ sub, role, use: 'refresh' }, { expiresIn: '7d' }),
  };
}

/** preHandler that lets in only the listed roles. */
export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest): Promise<void> => {
    try {
      await req.jwtVerify();
    } catch {
      throw Errors.unauthorized();
    }
    if (req.user.use !== 'access') throw Errors.unauthorized();
    if (!roles.includes(req.user.role)) throw Errors.forbidden();
  };
}
