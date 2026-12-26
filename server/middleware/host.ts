import type { FastifyInstance } from 'fastify';
import { getConfiguredOrigins } from './origin.js';

const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];

function hostnameOf(host: string | undefined): string | undefined {
  return /^(\[[0-9a-f:.]+\]|[^:@/\s]+)(?::\d{1,5})?$/i.exec(host ?? '')?.[1]?.toLowerCase();
}

/** Hostname yang diterima; undefined berarti tidak dibatasi. */
export function getAllowedHostnames(
  env: NodeJS.ProcessEnv = process.env
): Set<string> | undefined {
  if (env.DEPLOY_MODE !== 'vps') return new Set(LOCAL_HOSTNAMES);

  const configured = getConfiguredOrigins(env).map((origin) => new URL(origin).hostname);
  // Hostname lokal tetap diterima untuk reverse proxy dan health check di mesin yang sama.
  return configured.length > 0 ? new Set([...LOCAL_HOSTNAMES, ...configured]) : undefined;
}

/** Harus dipanggil sebelum route lain didaftarkan agar hook berlaku untuk semuanya. */
export function registerHostPolicy(app: FastifyInstance): void {
  const allowedHostnames = getAllowedHostnames();
  if (!allowedHostnames) {
    app.log.warn('DASHBOARD_ORIGIN belum diisi dengan URL yang valid; header Host tidak dibatasi.');
    return;
  }

  app.addHook('onRequest', async (request, reply) => {
    const hostname = hostnameOf(request.headers.host);
    if (hostname !== undefined && allowedHostnames.has(hostname)) return;
    return reply.code(403).send({ error: 'Host tidak diizinkan.' });
  });
}
