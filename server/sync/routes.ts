import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { EXCLUDED_PROVIDERS } from '../../shared/types.js';
import type { UpsertProviderPayload } from '../../shared/types.js';
import { requireLoopback } from '../middleware/origin.js';
import {
  getProvidersForDashboard,
  upsertProvider,
  deleteProvider,
  migrateProviderToV2,
  revealApiKey,
  maskApiKey,
} from './opencodeSync.js';

const upsertProviderSchema = z.object({
  id: z.string().min(1),
  config: z.object({
    name: z.string().optional(),
    npm: z.string().optional(),
    package: z.string().optional(),
    env: z.array(z.string()).max(100).optional(),
    settings: z
      .object({
        baseURL: z.string().url().optional(),
        apiKey: z.string().optional(),
      })
      .passthrough()
      .optional(),
    baseURL: z.string().url().optional(),
    apiKey: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.record(z.string(), z.unknown()).optional(),
    models: z.record(z.string(), z.unknown()).optional(),
  }).passthrough(),
  meta: z.object({
    name: z.string().optional(),
    active: z.boolean().optional(),
    dashboardUrl: z.string().optional(),
    tags: z.array(z.string()).max(100).optional(),
    manualCreditNote: z.string().optional(),
    manualLimitTotal: z.number().optional(),
    manualLimitUsed: z.number().optional(),
    currency: z.string().optional(),
    notes: z.string().optional(),
    creditUsed: z.number().optional(),
    creditLimit: z.number().optional(),
    creditRemaining: z.number().optional(),
    creditCurrency: z.string().optional(),
    creditResetAt: z.string().optional(),
  }).passthrough().optional(),
  dashboardUrl: z.string().optional().default(''),
});

export async function registerSyncRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/providers', async (_request, reply) => {
    const providers = getProvidersForDashboard();
    return reply.send({ providers });
  });

  app.get('/api/providers/:id/reveal-key', { onRequest: requireLoopback }, async (request, reply) => {
    const { id } = request.params as { id: string };

    if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) {
      return reply.code(403).send({ error: 'Cannot reveal key for excluded provider' });
    }

    const rawKey = revealApiKey(id);
    if (!rawKey) {
      return reply.code(404).send({ error: 'Provider not found or no API key configured' });
    }

    return reply.send({ apiKey: rawKey, masked: maskApiKey(rawKey) });
  });

  app.post('/api/providers', async (request, reply) => {
    const parseResult = upsertProviderSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.code(400).send({ error: 'Invalid payload', details: parseResult.error.flatten() });
    }

    const payload = parseResult.data as UpsertProviderPayload;

    if (EXCLUDED_PROVIDERS.includes(payload.id as typeof EXCLUDED_PROVIDERS[number])) {
      return reply.code(403).send({ error: 'Cannot modify excluded provider' });
    }

    const mergedProvider = await upsertProvider(payload);

    return reply.code(201).send({ provider: mergedProvider });
  });

  app.delete('/api/providers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) {
      return reply.code(403).send({ error: 'Cannot delete excluded provider' });
    }

    const deleted = await deleteProvider(id);
    if (!deleted) {
      return reply.code(404).send({ error: 'Provider not found' });
    }

    return reply.send({ success: true });
  });

  app.post('/api/providers/:id/migrate-v2', async (request, reply) => {
    const { id } = request.params as { id: string };

    if (EXCLUDED_PROVIDERS.includes(id as typeof EXCLUDED_PROVIDERS[number])) {
      return reply.code(403).send({ error: 'Cannot migrate excluded provider' });
    }

    const migrated = await migrateProviderToV2(id);
    if (!migrated) {
      return reply.code(404).send({ error: 'Provider not found' });
    }

    return reply.send({ provider: migrated });
  });
}