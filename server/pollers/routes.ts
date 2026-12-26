import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
  ProviderStatusInfo,
  TestConnectionResult,
  TestModelMessageResult
} from '../../shared/types.js';
import type { ProviderProbeResult } from '../providers/probeProvider.js';
import { testModelMessage, testProviderConnection } from '../providers/probeProvider.js';
import { classifyHealthStatus, recordHealthLog } from '../history/store.js';
import { getProvidersForDashboard } from '../sync/opencodeSync.js';
import { StatusPoller } from './index.js';
import { setCachedProviderStatus } from './statusCache.js';

interface StatusQuery {
  refresh?: string;
}

const testConnectionSchema = z.object({
  baseURL: z.string().url().optional(),
  apiKey: z.string().optional(),
  providerId: z.string().optional(),
  envVarName: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  testModel: z.string().optional(),
  packageName: z.string().optional()
});

const testModelMessageSchema = z.object({
  providerId: z.string().min(1),
  modelKey: z.string().min(1),
  prompt: z.string().min(1)
});

interface RefreshParams {
  id: string;
}

function resolveProviderName(providerId: string): string {
  const provider = getProvidersForDashboard().find((entry) => entry.id === providerId);
  return provider?.name ?? providerId;
}

function attachCachedStatus(
  result: TestConnectionResult,
  providerId?: string
): TestConnectionResult {
  if (!providerId) return result;

  const checkedAt = new Date().toISOString();
  const message = result.success ? undefined : result.message;
  const hasAutoQuota =
    result.quotaSource === 'billing-api' || result.quotaSource === 'rate-limit-header';
  return {
    ...result,
    updatedStatus: setCachedProviderStatus(providerId, {
      providerId,
      status: result.success ? 'active' : 'inactive',
      online: result.success,
      latencyMs: result.latencyMs,
      checkedAt,
      lastChecked: checkedAt,
      message,
      errorMessage: message,
      ...(result.success || hasAutoQuota
        ? {
            quotaSource: result.quotaSource,
            hasQuota: result.hasQuota ?? hasAutoQuota,
            remainingCredits: result.remainingCredits,
            totalCredits: result.totalCredits,
            usedCredits: result.usedCredits,
            creditUnit: result.creditUnit,
            rateLimitRemaining: result.rateLimitRemaining,
            quota: result.quota
          }
        : {})
    })
  };
}

export async function registerPollerRoutes(app: FastifyInstance): Promise<void> {
  await registerStatusRoutes(app, new StatusPoller());
}

export async function registerStatusRoutes(app: FastifyInstance, poller: StatusPoller): Promise<void> {
  app.post('/api/providers/test-connection', async (request, reply) => {
    const parsed = testConnectionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Body uji koneksi tidak valid.' });
    }

    try {
      const result = await testProviderConnection(parsed.data);
      if (parsed.data.providerId) {
        await recordHealthLog({
          providerId: parsed.data.providerId,
          providerName: resolveProviderName(parsed.data.providerId),
          source: 'opencode',
          kind: 'health-check',
          latencyMs: result.latencyMs,
          status: classifyHealthStatus({
            success: result.success,
            httpStatus: result.statusCode,
            errorMessage: result.message
          }),
          httpStatus: result.statusCode,
          message: result.message
        }).catch((logError: unknown) => {
          request.log.warn({ err: logError }, 'Gagal mencatat riwayat uji koneksi');
        });
      }
      return reply.send(attachCachedStatus(result, parsed.data.providerId));
    } catch (error) {
      request.log.error({ err: error }, 'Gagal menjalankan uji koneksi provider');
      const result: TestConnectionResult = {
        success: false,
        latencyMs: 0,
        statusCode: 500,
        message: 'Uji koneksi gagal karena kesalahan server.'
      };
      return reply.code(500).send(attachCachedStatus(result, parsed.data.providerId));
    }
  });

  app.post('/api/providers/test-model', async (request, reply) => {
    const parsed = testModelMessageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Body uji pesan model tidak valid.' });
    }

    try {
      const result = await testModelMessage(parsed.data);
      await recordHealthLog({
        providerId: parsed.data.providerId,
        providerName: resolveProviderName(parsed.data.providerId),
        source: 'opencode',
        kind: 'model-test',
        modelId: parsed.data.modelKey,
        latencyMs: result.latencyMs,
        status: classifyHealthStatus({
          success: result.success,
          httpStatus: result.statusCode,
          errorMessage: result.errorMessage
        }),
        httpStatus: result.statusCode,
        message: result.errorMessage
      }).catch((logError: unknown) => {
        request.log.warn({ err: logError }, 'Gagal mencatat riwayat uji model');
      });
      return result;
    } catch (error) {
      request.log.error({ err: error }, 'Gagal menjalankan uji pesan model');
      const result: TestModelMessageResult = {
        success: false,
        latencyMs: 0,
        statusCode: 500,
        errorMessage: 'Uji pesan gagal karena kesalahan server.'
      };
      return reply.code(500).send(result);
    }
  });

  app.get<{ Querystring: StatusQuery }>('/api/status', async (request, reply) => {
    try {
      const shouldRefresh = request.query.refresh === 'true';
      const providers = await poller.getAll(shouldRefresh);
      const statuses: Record<string, ProviderProbeResult & ProviderStatusInfo> = {};
      for (const entry of providers) {
        const checkedAt = entry.status.checkedAt ?? entry.status.lastChecked;
        statuses[entry.id] = {
          ...entry.status,
          providerId: entry.id,
          checkedAt,
          lastChecked: entry.status.lastChecked ?? checkedAt
        };
      }

      if (shouldRefresh && providers.length > 0) {
        const logged = await Promise.allSettled(
          providers.map((entry) =>
            recordHealthLog({
              providerId: entry.id,
              providerName: resolveProviderName(entry.id),
              source: 'opencode',
              kind: 'health-check',
              latencyMs: entry.status.latencyMs,
              status: classifyHealthStatus({
                success: entry.status.online,
                httpStatus: entry.status.httpStatus,
                errorMessage: entry.status.errorMessage ?? entry.status.message
              }),
              httpStatus: entry.status.httpStatus,
              message: entry.status.message
            })
          )
        );
        const failed = logged.filter((item) => item.status === 'rejected').length;
        if (failed > 0) {
          request.log.warn({ failed }, 'Sebagian riwayat health check gagal dicatat');
        }
      }

      return { statuses, providers };
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca konfigurasi provider');
      return reply.code(500).send({ error: 'Gagal membaca konfigurasi provider' });
    }
  });

  app.post<{ Params: RefreshParams }>('/api/status/:id/refresh', async (request, reply) => {
    try {
      const entry = await poller.refreshOne(request.params.id);
      if (!entry) return reply.code(404).send({ error: 'Provider tidak ditemukan' });
      await recordHealthLog({
        providerId: entry.id,
        providerName: entry.name,
        source: 'opencode',
        kind: 'health-check',
        latencyMs: entry.status.latencyMs,
        status: classifyHealthStatus({
          success: entry.status.online,
          httpStatus: entry.status.httpStatus,
          errorMessage: entry.status.errorMessage ?? entry.status.message
        }),
        httpStatus: entry.status.httpStatus,
        message: entry.status.message
      }).catch((logError: unknown) => {
        request.log.warn({ err: logError }, 'Gagal mencatat riwayat refresh status');
      });
      const checkedAt = entry.status.checkedAt ?? entry.status.lastChecked;
      return {
        ...entry,
        status: {
          ...entry.status,
          providerId: entry.id,
          checkedAt,
          lastChecked: entry.status.lastChecked ?? checkedAt
        }
      };
    } catch (error) {
      request.log.error({ err: error }, 'Gagal me-refresh status provider');
      return reply.code(500).send({ error: 'Gagal me-refresh status provider' });
    }
  });
}
