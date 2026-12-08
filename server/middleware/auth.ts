import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';

const SESSION_COOKIE = 'oc_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24;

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

export async function registerAuthMiddleware(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (request, reply) => {
    if (process.env.DEPLOY_MODE !== 'vps') {
      return;
    }

    const path = request.url.split('?', 1)[0] ?? request.url;
    if (!path.startsWith('/api/')) {
      return;
    }

    if (path === '/api/health' || path === '/api/auth/login') {
      return;
    }

    if (isValidSessionCookie(request.cookies[SESSION_COOKIE], process.env.DASHBOARD_PASSWORD)) {
      return;
    }

    return reply.code(401).send({ error: 'Unauthorized' });
  });
}
