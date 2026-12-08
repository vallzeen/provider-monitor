import type { FastifyInstance } from 'fastify';
import { StatusPoller } from './index.js';

interface StatusQuery {
  refresh?: string;
}

interface RefreshParams {
  id: string;
}

export async function registerPollerRoutes(app: FastifyInstance): Promise<void> {
  await registerStatusRoutes(app, new StatusPoller());
}

export async function registerStatusRoutes(app: FastifyInstance, poller: StatusPoller): Promise<void> {
  app.get<{ Querystring: StatusQuery }>('/api/status', async (request, reply) => {
    try {
      const providers = await poller.getAll(request.query.refresh === 'true');
      return { providers };
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca konfigurasi provider');
      return reply.code(500).send({ error: 'Gagal membaca konfigurasi provider' });
    }
  });

  app.post<{ Params: RefreshParams }>('/api/status/:id/refresh', async (request, reply) => {
    try {
      const entry = await poller.refreshOne(request.params.id);
      if (!entry) return reply.code(404).send({ error: 'Provider tidak ditemukan' });
      return entry;
    } catch (error) {
      request.log.error({ err: error }, 'Gagal me-refresh status provider');
      return reply.code(500).send({ error: 'Gagal me-refresh status provider' });
    }
  });
}
