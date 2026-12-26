import cors from '@fastify/cors';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const DEFAULT_PORT = 4090;
// Sama dengan server.port di client/vite.config.ts.
const VITE_DEV_PORT = 5173;
const WILDCARD_HOSTS = ['0.0.0.0', '::'];
const LOOPBACK_ADDRESSES = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

function isVpsMode(): boolean {
  return process.env.DEPLOY_MODE === 'vps';
}

function normalizeOrigin(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/** Origin dari DASHBOARD_ORIGIN; beberapa nilai dapat dipisahkan dengan koma. */
export function getConfiguredOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.DASHBOARD_ORIGIN ?? '')
    .split(',')
    .map(normalizeOrigin)
    .filter((origin): origin is string => origin !== undefined);
}

export function getAllowedOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const port = Number(env.PORT ?? DEFAULT_PORT);
  const candidates = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];

  const host = env.HOST?.trim();
  if (host && !WILDCARD_HOSTS.includes(host)) {
    candidates.push(`http://${host.includes(':') ? `[${host}]` : host}:${port}`);
  }
  if (env.DEPLOY_MODE !== 'vps') {
    candidates.push(`http://127.0.0.1:${VITE_DEV_PORT}`, `http://localhost:${VITE_DEV_PORT}`);
  }
  candidates.push(...getConfiguredOrigins(env));

  return new Set(
    candidates.map(normalizeOrigin).filter((origin): origin is string => origin !== undefined)
  );
}

/** Harus dipanggil sebelum route lain didaftarkan agar hook berlaku untuk semuanya. */
export async function registerOriginPolicy(app: FastifyInstance): Promise<void> {
  const allowedOrigins = getAllowedOrigins();

  app.addHook('onRequest', async (request, reply) => {
    const { origin } = request.headers;
    if (isVpsMode() || origin === undefined || allowedOrigins.has(origin)) return;
    return reply.code(403).send({ error: 'Origin tidak diizinkan.' });
  });

  await app.register(cors, {
    origin: (origin, callback) => {
      callback(null, origin !== undefined && allowedOrigins.has(origin));
    }
  });
}

/**
 * Untuk route yang mengembalikan kredensial. Origin sudah diperiksa oleh registerOriginPolicy;
 * mode VPS memakai autentikasi sesi.
 */
export async function requireLoopback(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<FastifyReply | void> {
  if (isVpsMode() || LOOPBACK_ADDRESSES.includes(request.ip)) return;
  return reply.code(403).send({ error: 'Hanya tersedia dari perangkat lokal.' });
}
