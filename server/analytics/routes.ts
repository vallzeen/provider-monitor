import type { FastifyInstance } from 'fastify';
import { buildOverview, parseOverviewRange } from './overview.js';

interface OverviewQuery {
  range?: string;
}

export async function registerAnalyticsRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: OverviewQuery }>('/api/overview', async (request, reply) => {
    try {
      const range = parseOverviewRange(request.query.range);
      const overview = await buildOverview(range);
      return reply.send(overview);
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membangun data overview');
      return reply.code(500).send({ error: 'Gagal membangun data overview.' });
    }
  });
}
