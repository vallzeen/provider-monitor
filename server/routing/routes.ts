import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
  RoutingNode,
  RoutingTestNodeResult,
  RoutingTestResponse
} from '../../shared/types.js';
import { getGeminiAccounts } from '../gemini/accountStore.js';
import { getCachedGeminiStatus, testGeminiModel } from '../gemini/geminiProbe.js';
import { buildGeminiAccountViewModel } from '../gemini/routes.js';
import { classifyHealthStatus, recordHealthLog } from '../history/store.js';
import { testModelMessage } from '../providers/probeProvider.js';
import { getProvidersForDashboard } from '../sync/opencodeSync.js';
import { applyRoutingDefault, readRouting, saveRouting } from './store.js';

const nodeSchema = z.object({
  providerId: z.string().min(1),
  providerName: z.string().min(1),
  modelKey: z.string().min(1)
});

const saveRoutingSchema = z.object({
  chain: z.array(nodeSchema).max(10),
  triggerStatuses: z.array(z.number().int().min(100).max(599)).max(100).optional()
});

const applyDefaultSchema = z.object({
  node: nodeSchema
});

const testRoutingSchema = z.object({
  prompt: z.string().trim().min(1).optional()
});

interface RoutingSourceNode extends RoutingNode {
  source: 'opencode' | 'gemini';
}

async function buildAvailableProviders(): Promise<RoutingSourceNode[]> {
  const providers: RoutingSourceNode[] = [];
  for (const provider of getProvidersForDashboard()) {
    for (const model of provider.models) {
      providers.push({
        providerId: provider.id,
        providerName: provider.name,
        modelKey: model,
        source: 'opencode'
      });
    }
  }
  for (const account of await getGeminiAccounts()) {
    const viewModel = buildGeminiAccountViewModel(account, getCachedGeminiStatus(account.id));
    for (const model of viewModel.models) {
      providers.push({
        providerId: account.id,
        providerName: account.label,
        modelKey: model.key,
        source: 'gemini'
      });
    }
  }
  return providers;
}

export async function registerRoutingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/routing', async (request, reply) => {
    try {
      const routing = await readRouting();
      const available = await buildAvailableProviders();
      const opencode = available.filter((node) => node.source === 'opencode');
      const gemini = available.filter((node) => node.source === 'gemini');
      return reply.send({
        routing,
        targets: { opencode, gemini }
      });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca konfigurasi routing');
      return reply.code(500).send({ error: 'Gagal membaca konfigurasi routing.' });
    }
  });

  app.post('/api/routing', async (request, reply) => {
    const parsed = saveRoutingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Payload routing tidak valid.',
        details: parsed.error.flatten()
      });
    }

    try {
      const routing = await saveRouting(parsed.data);
      return reply.send({ routing });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal menyimpan konfigurasi routing');
      return reply.code(500).send({ error: 'Gagal menyimpan konfigurasi routing.' });
    }
  });

  app.post('/api/routing/apply-default', async (request, reply) => {
    const parsed = applyDefaultSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Node routing tidak valid.' });
    }

    try {
      const routing = await applyRoutingDefault(parsed.data.node);
      return reply.send({ routing });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal menerapkan model default');
      return reply.code(500).send({ error: 'Gagal menerapkan model default ke opencode.json.' });
    }
  });

  app.post('/api/routing/test', async (request, reply) => {
    const parsed = testRoutingSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Payload uji routing tidak valid.' });
    }

    const prompt = parsed.data.prompt ?? 'Balas satu kata: siap.';
    const routing = await readRouting();
    const results: RoutingTestNodeResult[] = [];
    let winner: RoutingNode | undefined;

    for (const node of routing.chain) {
      const started = Date.now();
      const geminiAccount = await getGeminiAccounts().then((accounts) =>
        accounts.find((account) => account.id === node.providerId)
      );

      try {
        if (geminiAccount) {
          const result = await testGeminiModel(node.providerId, node.modelKey, prompt);
          results.push({
            providerId: node.providerId,
            providerName: node.providerName,
            modelKey: node.modelKey,
            success: result.success,
            latencyMs: result.latencyMs,
            ...(result.statusCode !== undefined ? { statusCode: result.statusCode } : {}),
            message: result.success ? result.replyText?.slice(0, 160) ?? 'OK' : result.errorMessage ?? 'Gagal'
          });
          await recordHealthLog({
            providerId: node.providerId,
            providerName: node.providerName,
            source: 'gemini',
            kind: 'model-test',
            modelId: node.modelKey,
            latencyMs: result.latencyMs,
            status: classifyHealthStatus({
              success: result.success,
              httpStatus: result.statusCode,
              errorMessage: result.errorMessage
            }),
            httpStatus: result.statusCode,
            message: result.errorMessage
          });
          if (result.success) {
            winner = node;
            break;
          }
        } else {
          const result = await testModelMessage({
            providerId: node.providerId,
            modelKey: node.modelKey,
            prompt
          });
          results.push({
            providerId: node.providerId,
            providerName: node.providerName,
            modelKey: node.modelKey,
            success: result.success,
            latencyMs: result.latencyMs,
            ...(result.statusCode !== undefined ? { statusCode: result.statusCode } : {}),
            message: result.success ? result.replyText?.slice(0, 160) ?? 'OK' : result.errorMessage ?? 'Gagal'
          });
          await recordHealthLog({
            providerId: node.providerId,
            providerName: node.providerName,
            source: 'opencode',
            kind: 'model-test',
            modelId: node.modelKey,
            latencyMs: result.latencyMs,
            status: classifyHealthStatus({
              success: result.success,
              httpStatus: result.statusCode,
              errorMessage: result.errorMessage
            }),
            httpStatus: result.statusCode,
            message: result.errorMessage
          });
          if (result.success) {
            winner = node;
            break;
          }
        }
      } catch (error) {
        results.push({
          providerId: node.providerId,
          providerName: node.providerName,
          modelKey: node.modelKey,
          success: false,
          latencyMs: Date.now() - started,
          message: error instanceof Error ? error.message : 'Uji routing gagal.'
        });
      }
    }

    const response: RoutingTestResponse = {
      results,
      ...(winner ? { winner } : {})
    };
    return reply.send(response);
  });
}
