import type { Me, Role } from './types';

const BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';
const KEY = 'maydon.session';

interface Session {
  role: Role;
  accessToken: string;
  refreshToken: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** Machine-readable code from the API, or NETWORK. Texts live in locales/. */
    readonly code: string,
    readonly fields: string[] = [],
    /** Days that stand in the way of a series */
    readonly dates: string[] = [],
  ) {
    super(code);
  }
}

export function getSession(): Session | null {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}
export function setSession(session: Session | null) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
}

async function send(path: string, init: RequestInit, token?: string) {
  try {
    return await fetch(BASE + path, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    throw new ApiError(0, 'NETWORK');
  }
}

let refreshing: Promise<Session | null> | null = null;

/** Several requests may find the token expired at once. They share one refresh. */
function refresh(session: Session): Promise<Session | null> {
  refreshing ??= (async () => {
    const res = await send('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
    const next = res.ok ? { ...session, ...(await res.json()) } : null;
    if (next || res.status === 401) setSession(next);
    return next;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const init: RequestInit = { method, body: body === undefined ? undefined : JSON.stringify(body) };
  const session = getSession();
  let res = await send(path, init, session?.accessToken);
  if (res.status === 401 && session) {
    const next = await refresh(session);
    if (next) res = await send(path, init, next.accessToken);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error ?? 'INTERNAL',
      Array.isArray(data?.details) ? data.details.map((d: { path: string }) => d.path) : [],
      data?.details?.dates ?? [],
    );
  }
  return data as T;
}

export const loadMe = () => (getSession() ? api<Me>('/auth/me') : Promise.resolve(null));
