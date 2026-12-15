import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  applyAutoConfigToModels,
  applyModelAutoConfig,
  classifyModelFamily,
  discoverProviderModels,
  extractDiscoveredModels,
  getModelPreset,
  normalizeDiscoveredModel,
  stripProviderPrefix
} from './modelAutoConfig.js';
import { deleteProvider, upsertProvider } from '../sync/opencodeSync.js';

test('classifyModelFamily memetakan ID upstream ke keluarga yang benar', () => {
  assert.equal(classifyModelFamily('anthropic/claude-sonnet-4.5'), 'claude');
  assert.equal(classifyModelFamily('openai/gpt-4o-mini'), 'gpt');
  assert.equal(classifyModelFamily('gemini-2.5-pro'), 'gemini');
  assert.equal(classifyModelFamily('o3-mini'), 'reasoning');
  assert.equal(classifyModelFamily('deepseek-r1-distill'), 'reasoning');
  assert.equal(classifyModelFamily('someone-claude-3-7-thinking'), 'reasoning');
  assert.equal(classifyModelFamily('qwen3-32b'), 'open-weight');
  assert.equal(classifyModelFamily('totally-unknown-xyz'), 'default');
  assert.equal(stripProviderPrefix('openai/gpt-5'), 'gpt-5');
});

test('getModelPreset mengisi limit, modalities, reasoning, dan tool_call per keluarga', () => {
  assert.deepEqual(getModelPreset('gemini-2.5-pro').limit, { context: 2000000, output: 65536 });
  assert.deepEqual(getModelPreset('gemini-3-flash').limit, { context: 1048576, output: 65536 });
  assert.deepEqual(getModelPreset('gemini-2.5-flash').modalities.input, ['text', 'image', 'pdf']);
  assert.equal(getModelPreset('gemini-2.5-pro').reasoning, true);
  assert.equal(getModelPreset('gemini-2.5-pro').toolCall, true);

  assert.deepEqual(getModelPreset('claude-sonnet-4').limit, { context: 200000, output: 64000 });
  assert.deepEqual(getModelPreset('claude-haiku-4-5').limit, { context: 200000, output: 16384 });
  assert.deepEqual(getModelPreset('claude-3-7-sonnet').modalities.input, ['text', 'image']);

  assert.deepEqual(getModelPreset('gpt-4.1-mini').limit, { context: 1000000, output: 32768 });
  assert.deepEqual(getModelPreset('gpt-5').limit, { context: 400000, output: 32768 });
  assert.deepEqual(getModelPreset('gpt-4o').limit, { context: 128000, output: 16384 });

  assert.equal(getModelPreset('o3').reasoning, true);
  assert.equal(getModelPreset('deepseek-r1').limit.output, 65536);
  assert.equal(getModelPreset('qwen3-32b-thinking').family, 'reasoning');

  assert.deepEqual(getModelPreset('deepseek-v3').limit, { context: 128000, output: 16384 });
  assert.deepEqual(getModelPreset('qwen2.5-72b').modalities.output, ['text']);
  assert.equal(getModelPreset('gemma-4').toolCall, true);

  assert.deepEqual(getModelPreset('mystery-model').limit, { context: 128000, output: 8192 });
  assert.equal(getModelPreset('mystery-model').reasoning, false);
  assert.equal(getModelPreset('mystery-model').toolCall, true);
});

test('applyModelAutoConfig melengkapi field kosong dan mempertahankan nilai eksplisit', () => {
  const filled = applyModelAutoConfig('gpt-4o-mini', { name: 'GPT-4o Mini', modelID: 'openai/gpt-4o-mini' });
  assert.deepEqual(filled.limit, { context: 128000, output: 16384 });
  assert.deepEqual(filled.modalities, { input: ['text', 'image'], output: ['text'] });
  assert.equal(filled.reasoning, false);
  assert.equal(filled.tool_call, true);
  assert.equal(filled.modelID, 'openai/gpt-4o-mini');

  const manual = applyModelAutoConfig('alias-x', {
    name: 'Alias X',
    modelID: 'custom/thing',
    limit: { context: 999000, output: 1234 },
    modalities: { input: ['text'], output: ['text'] },
    reasoning: true,
    tool_call: false,
    cost: { input: 1, output: 2 }
  });
  assert.deepEqual(manual.limit, { context: 999000, output: 1234 });
  assert.deepEqual(manual.modalities, { input: ['text'], output: ['text'] });
  assert.equal(manual.reasoning, true);
  assert.equal(manual.tool_call, false);
  assert.deepEqual(manual.cost, { input: 1, output: 2 });
});

test('metadata endpoint mengalahkan preset tetapi tidak mengalahkan nilai manual', () => {
  const discovered = normalizeDiscoveredModel({
    id: 'vendor/gemini-2.5-pro',
    context_length: 500000,
    max_output_tokens: 8192,
    supported_generation_methods: ['generateContent']
  });
  assert.ok(discovered);

  const fromEndpoint = applyModelAutoConfig('gemini-pro', { name: 'Gemini Pro' }, discovered);
  assert.deepEqual(fromEndpoint.limit, { context: 500000, output: 8192 });

  const manualWins = applyModelAutoConfig(
    'gemini-pro',
    { name: 'Gemini Pro', limit: { context: 777000, output: 1111 } },
    discovered
  );
  assert.deepEqual(manualWins.limit, { context: 777000, output: 1111 });
});

test('normalizeDiscoveredModel memetakan format OpenAI-compatible dan Google Gemini', () => {
  const openAi = extractDiscoveredModels({
    data: [
      {
        id: 'vendor/model-a',
        context_length: 262144,
        max_tokens: 16384,
        architecture: { modality: 'text+image->text' },
        supported_generation_methods: ['chat'],
        capabilities: { reasoning: true }
      },
      { id: 'vendor/model-a' },
      { nope: true }
    ]
  });
  assert.equal(openAi.length, 1);
  assert.equal(openAi[0].id, 'vendor/model-a');
  assert.equal(openAi[0].contextLimit, 262144);
  assert.equal(openAi[0].outputLimit, 16384);
  assert.equal(openAi[0].reasoning, true);

  const google = extractDiscoveredModels({
    models: [
      {
        name: 'models/gemini-2.5-pro',
        displayName: 'Gemini 2.5 Pro',
        inputContentTypes: ['text/plain', 'image/png', 'application/pdf'],
        outputContentTypes: ['text/plain'],
        inputTokenLimit: 1048576,
        outputTokenLimit: 65536,
        supportedGenerationMethods: ['generateContent']
      }
    ]
  });
  assert.equal(google.length, 1);
  assert.equal(google[0].id, 'gemini-2.5-pro');
  assert.deepEqual(google[0].inputModalities, ['text', 'image', 'pdf']);
  assert.deepEqual(google[0].outputModalities, ['text']);
  assert.equal(google[0].contextLimit, 1048576);
  assert.equal(google[0].outputLimit, 65536);
});

test('applyAutoConfigToModels mencocokkan metadata berdasarkan ID upstream polos', () => {
  const discovered = new Map([
    ['gpt-4o', normalizeDiscoveredModel({ id: 'gpt-4o', context_length: 128000, max_output_tokens: 16384 })!]
  ]);
  const result = applyAutoConfigToModels(
    { 'gpt-4o': { name: 'GPT-4o', modelID: 'openai/gpt-4o' } },
    discovered
  );
  assert.deepEqual(result['gpt-4o'].limit, { context: 128000, output: 16384 });
  assert.equal(result['gpt-4o'].modelID, 'openai/gpt-4o');
});

test('discoverProviderModels toleran terhadap kegagalan jaringan', async () => {
  const failingFetch = (async () => {
    throw new Error('network down');
  }) as typeof fetch;
  const result = await discoverProviderModels({
    baseURL: 'https://api.example.com/v1',
    apiKey: 'sk-test',
    fetchImpl: failingFetch
  });
  assert.deepEqual(result, { models: [], ids: [], hasMetadata: false });
});

const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
const configDir = mkdtempSync(join(tmpdir(), 'opencode-autoconfig-test-'));

after(() => {
  if (originalConfigDir === undefined) {
    delete process.env.OPENCODE_CONFIG_DIR;
  } else {
    process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
  }
  rmSync(configDir, { recursive: true, force: true });
});

test('upsertProvider menulis model lengkap ke opencode.json tanpa menimpa nilai manual', async () => {
  process.env.OPENCODE_CONFIG_DIR = configDir;
  const providerId = `autoconfig-${Date.now()}`;
  writeFileSync(join(configDir, 'opencode.json'), JSON.stringify({ providers: {} }), 'utf-8');
  writeFileSync(join(configDir, '.env'), '', 'utf-8');

  try {
    await upsertProvider({
      id: providerId,
      config: {
        name: 'AutoConfig Provider',
        settings: { baseURL: 'https://127.0.0.1:1/v1' },
        models: {
          'gemini-pro': { name: 'Gemini Pro', modelID: 'gemini-2.5-pro' },
          'custom-model': {
            name: 'Custom',
            modelID: 'vendor/custom-thing',
            limit: { context: 32000, output: 4096 },
            modalities: { input: ['text', 'audio'], output: ['text'] },
            reasoning: true,
            tool_call: false
          }
        }
      }
    });

    const saved = JSON.parse(readFileSync(join(configDir, 'opencode.json'), 'utf-8')) as {
      providers: Record<
        string,
        {
          models?: Record<
            string,
            {
              id?: string;
              modelID?: string;
              name?: string;
              limit?: { context?: number; output?: number };
              modalities?: { input?: string[]; output?: string[] };
              reasoning?: boolean;
              tool_call?: boolean;
            }
          >;
        }
      >;
    };

    const gemini = saved.providers[providerId].models?.['gemini-pro'];
    assert.equal(gemini?.id, undefined);
    assert.equal(gemini?.modelID, 'gemini-2.5-pro');
    assert.deepEqual(gemini?.limit, { context: 2000000, output: 65536 });
    assert.deepEqual(gemini?.modalities, { input: ['text', 'image', 'pdf'], output: ['text'] });
    assert.equal(gemini?.reasoning, true);
    assert.equal(gemini?.tool_call, true);

    const custom = saved.providers[providerId].models?.['custom-model'];
    assert.deepEqual(custom?.limit, { context: 32000, output: 4096 });
    assert.deepEqual(custom?.modalities, { input: ['text', 'audio'], output: ['text'] });
    assert.equal(custom?.reasoning, true);
    assert.equal(custom?.tool_call, false);
  } finally {
    await deleteProvider(providerId);
  }
});
