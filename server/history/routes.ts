import type { FastifyInstance } from 'fastify';
import type { HealthLogListResponse } from '../../shared/types.js';
import { getGeminiAccounts } from '../gemini/accountStore.js';
import { getProvidersForDashboard } from '../sync/opencodeSync.js';
import { clearHealthLogs, listHealthLogs } from './store.js';

interface LogQuery {
  status?: string;
  providerId?: string;
  source?: string;
  limit?: string;
}

function parseLimit(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export async function registerHistoryRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: LogQuery }>('/api/logs', async (request, reply) => {
    try {
      const logs = await listHealthLogs({
        status: request.query.status,
        providerId: request.query.providerId,
        source: request.query.source,
        limit: parseLimit(request.query.limit)
      });

      const availableProviders: HealthLogListResponse['availableProviders'] = [];
      for (const provider of getProvidersForDashboard()) {
        availableProviders.push({ id: provider.id, name: provider.name, source: 'opencode' });
      }
      for (const account of await getGeminiAccounts()) {
        availableProviders.push({ id: account.id, name: account.label, source: 'gemini' });
      }

      const response: HealthLogListResponse = {
        logs,
        total: logs.length,
        availableProviders
      };
      return reply.send(response);
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca riwayat health check');
      return reply.code(500).send({ error: 'Gagal membaca riwayat health check.' });
    }
  });

  app.delete('/api/logs', async (request, reply) => {
    try {
      await clearHealthLogs();
      return reply.send({ success: true });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membersihkan riwayat health check');
      return reply.code(500).send({ error: 'Gagal membersihkan riwayat health check.' });
    }
  });
}
