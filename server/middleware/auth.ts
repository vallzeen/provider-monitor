import { createHmac, timingSafeEqual } from 'node:crypto';
import { posix } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';

const SESSION_COOKIE = 'oc_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24;
const PUBLIC_ROUTES = new Set(['/api/health', '/api/auth/login']);
const MAX_DECODE_PASSES = 10;

function createSessionToken(password: string, expiresAt: number): string {
  const payload = String(expiresAt);
  const signature = createHmac('sha256', password).update(payload).digest('hex');
  return `${payload}.${signature}`;
}

export function isValidSessionCookie(cookie: string | undefined, password: string | undefined): boolean {
  if (!cookie || !password) {
    return false;
  }

  const [expiresAtText, signature, ...extraParts] = cookie.split('.');
  if (
    !expiresAtText ||
    !signature ||
    extraParts.length > 0 ||
    !/^\d+$/.test(expiresAtText) ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }

  const expiresAt = Number(expiresAtText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const expected = createSessionToken(password, expiresAt).split('.')[1];
  if (!expected) {
    return false;
  }

  return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
}

export function createSessionCookie(password: string): { value: string; maxAge: number } {
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  return {
    value: createSessionToken(password, expiresAt),
    maxAge: SESSION_TTL_SECONDS
  };
}

/** Bentuk kanonik path untuk klasifikasi; undefined jika encoding terlalu dalam. */
export function normalizePath(url: string): string | undefined {
  let path = url.split('?', 1)[0] ?? url;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    const decoded = path.replace(/%([0-9a-f]{2})/gi, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    );
    if (decoded === path) {
      return posix.normalize(`/${path.replace(/\\/g, '/')}`).toLowerCase();
    }
    path = decoded;
  }
  return undefined;
}

function isApiPath(path: string): boolean {
  return path === '/api' || path.startsWith('/api/');
}

function requiresSession(request: FastifyRequest): boolean {
  const route = request.routeOptions.url;
  // Pengecualian hanya berdasarkan route yang cocok, bukan teks URL.
  if (route !== undefined && PUBLIC_ROUTES.has(route)) return false;
  if (route !== undefined && isApiPath(route)) return true;

  const path = normalizePath(request.url);
  return path === undefined || isApiPath(path);
}

export async function registerAuthMiddleware(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (request, reply) => {
    if (process.env.DEPLOY_MODE !== 'vps' || !requiresSession(request)) {
      return;
    }

    if (isValidSessionCookie(request.cookies[SESSION_COOKIE], process.env.DASHBOARD_PASSWORD)) {
      return;
    }

    return reply.code(401).send({ error: 'Unauthorized' });
  });
}
