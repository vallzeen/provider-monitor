import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  getFreeChineseProviders,
  saveFreeChineseProviders
} from '../services/freeChineseStore.js';

const saveSchema = z.object({
  providerIds: z.array(z.string().min(1)).max(500)
});

export async function registerFreeChineseRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/free-chinese-providers', async () => getFreeChineseProviders());

  app.put('/api/free-chinese-providers', async (request, reply) => {
    const parsed = saveSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Daftar provider tidak valid.' });
    }

    return saveFreeChineseProviders(parsed.data.providerIds);
  });
}
