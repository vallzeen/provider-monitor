import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
  PlaygroundCompareResponse,
  PlaygroundCompareResult,
  PlaygroundTarget
} from '../../shared/types.js';
import { getGeminiAccounts } from '../gemini/accountStore.js';
import { testGeminiModel } from '../gemini/geminiProbe.js';
import { classifyHealthStatus, recordHealthLog } from '../history/store.js';
import { testModelMessage } from '../providers/probeProvider.js';
import { getProvidersForDashboard } from '../sync/opencodeSync.js';

const targetSchema = z.object({
  source: z.enum(['opencode', 'gemini']),
  providerId: z.string().min(1),
  modelKey: z.string().min(1)
});

const compareSchema = z.object({
  prompt: z.string().trim().min(1),
  targets: z.array(targetSchema).min(1).max(4)
});

const testModelSchema = z.object({
  source: z.enum(['opencode', 'gemini']).optional(),
  providerId: z.string().min(1).optional(),
  accountId: z.string().min(1).optional(),
  modelKey: z.string().min(1),
  prompt: z.string().trim().min(1)
});

async function resolveProviderNames(): Promise<{
  opencode: Map<string, string>;
  gemini: Map<string, string>;
}> {
  const opencode = new Map<string, string>();
  for (const provider of getProvidersForDashboard()) {
    opencode.set(provider.id, provider.name);
  }
  const gemini = new Map<string, string>();
  for (const account of await getGeminiAccounts()) {
    gemini.set(account.id, account.label);
  }
  return { opencode, gemini };
}

async function runTarget(
  target: PlaygroundTarget,
  prompt: string,
  names: { opencode: Map<string, string>; gemini: Map<string, string> }
): Promise<PlaygroundCompareResult> {
  const providerName =
    (target.source === 'gemini' ? names.gemini.get(target.providerId) : names.opencode.get(target.providerId)) ??
    target.providerId;

  try {
    const result =
      target.source === 'gemini'
        ? await testGeminiModel(target.providerId, target.modelKey, prompt)
        : await testModelMessage({
            providerId: target.providerId,
            modelKey: target.modelKey,
            prompt
          });

    await recordHealthLog({
      providerId: target.providerId,
      providerName,
      source: target.source,
      kind: 'model-test',
      modelId: target.modelKey,
      latencyMs: result.latencyMs,
      status: classifyHealthStatus({
        success: result.success,
        httpStatus: result.statusCode,
        errorMessage: 'errorMessage' in result ? result.errorMessage : undefined
      }),
      httpStatus: result.statusCode,
      message: 'errorMessage' in result ? result.errorMessage : undefined
    });

    return {
      source: target.source,
      providerId: target.providerId,
      providerName,
      modelKey: target.modelKey,
      success: result.success,
      latencyMs: result.latencyMs,
      ...(result.statusCode !== undefined ? { statusCode: result.statusCode } : {}),
      ...(result.replyText ? { text: result.replyText } : {}),
      ...('errorMessage' in result && result.errorMessage
        ? { errorMessage: result.errorMessage }
        : {})
    };
  } catch (error) {
    return {
      source: target.source,
      providerId: target.providerId,
      providerName,
      modelKey: target.modelKey,
      success: false,
      latencyMs: 0,
      errorMessage: error instanceof Error ? error.message : 'Uji model gagal.'
    };
  }
}

export async function registerPlaygroundRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/playground/compare', async (request, reply) => {
    const parsed = compareSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Payload perbandingan model tidak valid.',
        details: parsed.error.flatten()
      });
    }

    const startedAt = new Date().toISOString();
    const started = Date.now();
    const names = await resolveProviderNames();
    const results = await Promise.all(
      parsed.data.targets.map((target) => runTarget(target, parsed.data.prompt, names))
    );

    const response: PlaygroundCompareResponse = {
      results,
      startedAt,
      totalMs: Date.now() - started
    };
    return reply.send(response);
  });

  app.post('/api/test-model', async (request, reply) => {
    const parsed = testModelSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Payload uji model tidak valid.' });
    }

    const providerId = parsed.data.providerId ?? parsed.data.accountId;
    if (!providerId) {
      return reply.code(400).send({ error: 'providerId atau accountId wajib dikirim.' });
    }

    const names = await resolveProviderNames();
    const source =
      parsed.data.source ??
      (names.gemini.has(providerId) && !names.opencode.has(providerId) ? 'gemini' : 'opencode');

    const result = await runTarget(
      { source, providerId, modelKey: parsed.data.modelKey },
      parsed.data.prompt,
      names
    );
    return reply.send(result);
  });
}
