import 'server-only';

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { io } from 'next/cache';
import { cookies, headers } from 'next/headers';

const cookieName = 'framefetch-session';
const sessionLifetime = 12 * 60 * 60 * 1000;

// One trusted self-hosted owner. Restarts revoke all sessions.
const state = globalThis as typeof globalThis & {
  framefetchAccess?: {
    sessions: Map<string, number>;
    attempts: number[];
  };
};
const access = (state.framefetchAccess ??= {
  sessions: new Map<string, number>(),
  attempts: [] as number[],
});

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

function sessionKey(value: string) {
  return digest(value).toString('hex');
}

export function sameSite(request: Request) {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  if (!origin) return request.method === 'GET';
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch {
    return false;
  }
}

export async function workspaceAccess() {
  await io();
  const host = (await headers()).get('host') ?? '';
  if (!process.env.FRAMEFETCH_ACCESS_KEY) {
    return /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)
      ? { mode: 'local' as const }
      : { mode: 'unavailable' as const };
  }
  const token = (await cookies()).get(cookieName)?.value;
  if (token) {
    const key = sessionKey(token);
    const expires = access.sessions.get(key);
    if (expires && expires > Date.now())
      return { mode: 'owner' as const, expires };
    access.sessions.delete(key);
  }
  return { mode: 'login' as const };
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token) access.sessions.delete(sessionKey(token));
  jar.delete(cookieName);
}

export async function signIn(input: unknown, secure: boolean) {
  const expected = process.env.FRAMEFETCH_ACCESS_KEY;
  if (!expected) return 403;
  const now = Date.now();
  access.attempts = access.attempts.filter((time) => time > now - 60_000);
  if (access.attempts.length >= 8) return 429;
  if (
    typeof input !== 'string' ||
    !timingSafeEqual(digest(input), digest(expected))
  ) {
    access.attempts.push(now);
    return 401;
  }
  access.attempts = [];
  await signOut();
  for (const [key, expiry] of access.sessions) {
    if (expiry <= now) access.sessions.delete(key);
  }
  const token = randomBytes(32).toString('base64url');
  access.sessions.set(sessionKey(token), now + sessionLifetime);
  (await cookies()).set(cookieName, token, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: sessionLifetime / 1000,
  });
  return 204;
}
