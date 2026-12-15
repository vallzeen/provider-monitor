import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  extractReplyText,
  summarizeRawJsonResponse
} from '../../shared/extractReplyText.js';
import {
  loadProbeTargets,
  parseRateLimit,
  probeBilling,
  probeProvider,
  resolveSecret,
  testModelMessage,
  testProviderConnection,
  toProbeTargets,
  type FetchLike
} from './probeProvider.js';

const target = {
  id: 'demo',
  name: 'Demo',
  baseURL: 'https://api.demo.test/v1/',
  apiKey: 'sk-test',
  headers: { 'X-Custom': 'yes' }
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers as Record<string, string>) }
  });

describe('resolveSecret', () => {
  it('mengambil nilai {env:NAMA} dari environment', () => {
    assert.equal(resolveSecret('{env:DEMO_KEY}', { DEMO_KEY: 'abc' }), 'abc');
  });

  it('mengembalikan undefined jika variabel env kosong', () => {
    assert.equal(resolveSecret('{env:MISSING}', {}), undefined);
  });

  it('memakai nilai literal apa adanya', () => {
    assert.equal(resolveSecret('sk-literal', {}), 'sk-literal');
  });
});

describe('toProbeTargets', () => {
  it('mengecualikan omniroute dan me-resolve key serta custom headers', () => {
    const targets = toProbeTargets(
      {
        providers: {
          omniroute: { settings: { baseURL: 'http://localhost/v1' } },
          kado: {
            name: 'Kado',
            settings: { baseURL: 'https://api.kado.so/v1', apiKey: '{env:K}' },
            headers: { 'X-Org': '{env:ORG}' }
          }
        }
      },
      { K: 'secret', ORG: 'org-1' }
    );
    assert.deepEqual(targets.map((item) => item.id), ['kado']);
    assert.equal(targets[0].apiKey, 'secret');
    assert.deepEqual(targets[0].headers, { 'X-Org': 'org-1' });
  });
});

describe('loadProbeTargets', () => {
  it('membaca opencode.json dan .env dari direktori config', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'probe-'));
    const envName = 'PROBE_TEST_KEY_FROM_DOTENV';
    try {
      await writeFile(
        path.join(dir, 'opencode.json'),
        JSON.stringify({ providers: { demo: { settings: { baseURL: 'https://x/v1', apiKey: `{env:${envName}}` } } } })
      );
      await writeFile(path.join(dir, '.env'), `${envName}=dari-dotenv\n`);
      const targets = await loadProbeTargets(dir);
      assert.equal(targets[0].apiKey, 'dari-dotenv');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('tetap berjalan jika .env tidak ada', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'probe-'));
    try {
      await writeFile(path.join(dir, 'opencode.json'), JSON.stringify({ providers: { demo: {} } }));
      const targets = await loadProbeTargets(dir);
      assert.equal(targets.length, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('parseRateLimit', () => {
  it('membaca header sisa request, limit request, dan token', () => {
    const quota = parseRateLimit(
      new Headers({
        'x-ratelimit-remaining-requests': '99',
        'x-ratelimit-limit-requests': '120',
        'x-ratelimit-remaining-tokens': '5000'
      })
    );
    assert.deepEqual(quota, { remainingRequests: 99, limitRequests: 120, remainingTokens: 5000 });
  });

  it('mengembalikan undefined tanpa header kuota', () => {
    assert.equal(parseRateLimit(new Headers()), undefined);
  });
});

describe('probeBilling', () => {
  it('menghitung sisa saldo dari subscription dan usage via origin', async () => {
    const urls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      urls.push(url);
      if (url.endsWith('/subscription')) return json({ hard_limit_usd: 20 });
      return json({ total_usage: 1250 });
    };
    const quota = await probeBilling('https://api.demo.test/v1', {}, fetchImpl);
    assert.deepEqual(quota, {
      hardLimitUsd: 20,
      usedUsd: 12.5,
      remainingUsd: 7.5,
      totalCredits: 20,
      usedCredits: 12.5,
      remainingCredits: 7.5,
      creditUnit: 'USD'
    });
    assert.equal(urls[0], 'https://api.demo.test/v1/dashboard/billing/subscription');
    assert.match(urls[1], /\/v1\/dashboard\/billing\/usage\?start_date=\d{4}-\d{2}-\d{2}&end_date=/);
  });

  it('fallback ke /dashboard/billing/credit_grants saat subscription tidak tersedia', async () => {
    const urls: string[] = [];
    const quota = await probeBilling('https://coarena.ai/api', {}, async (url) => {
      urls.push(url);
      if (url === 'https://coarena.ai/dashboard/billing/credit_grants') {
        return json({ total_granted: 15, total_available: 9.25 });
      }
      return new Response('', { status: 404 });
    });
    assert.deepEqual(urls, [
      'https://coarena.ai/v1/dashboard/billing/subscription',
      'https://coarena.ai/dashboard/billing/credit_grants'
    ]);
    assert.equal(quota?.totalCredits, 15);
    assert.equal(quota?.remainingCredits, 9.25);
    assert.equal(quota?.usedCredits, 5.75);
    assert.equal(quota?.creditUnit, 'USD');
  });

  it('fallback ke One-API / New-API /api/user/self dengan pembagi 500000', async () => {
    const urls: string[] = [];
    let authHeader: string | undefined;
    const quota = await probeBilling(
      'https://relay.example.com/v1',
      { Authorization: 'Bearer relay-key' },
      async (url, init) => {
        urls.push(url);
        if (url === 'https://relay.example.com/api/user/self') {
          authHeader = (init.headers as Record<string, string>)?.Authorization;
          return json({ success: true, data: { quota: 2500000, used_quota: 500000 } });
        }
        return new Response('', { status: 404 });
      }
    );
    assert.deepEqual(urls, [
      'https://relay.example.com/v1/dashboard/billing/subscription',
      'https://relay.example.com/dashboard/billing/credit_grants',
      'https://relay.example.com/api/user/self'
    ]);
    assert.equal(authHeader, 'Bearer relay-key');
    assert.equal(quota?.remainingCredits, 5);
    assert.equal(quota?.usedCredits, 1);
    assert.equal(quota?.totalCredits, 6);
    assert.equal(quota?.creditUnit, 'USD');
  });

  it('mengabaikan respons non-JSON atau error', async () => {
    const html = await probeBilling('https://x/v1', {}, async () =>
      new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
    );
    assert.equal(html, undefined);
    const failed = await probeBilling('https://x/v1', {}, async () => {
      throw new Error('ECONNRESET');
    });
    assert.equal(failed, undefined);
  });
});

describe('probeProvider', () => {
  it('memakai data billing-api jika tersedia', async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url.endsWith('/models')) {
        return json({ data: [] }, { headers: { 'x-ratelimit-remaining-requests': '10' } });
      }
      if (url.endsWith('/subscription')) return json({ hard_limit_usd: 5 });
      return json({ total_usage: 100 });
    };
    const result = await probeProvider(target, fetchImpl);
    assert.equal(result.status, 'active');
    assert.equal(result.online, true);
    assert.equal(result.quotaSource, 'billing-api');
    assert.equal(result.remainingCredits, 4);
    assert.equal(result.totalCredits, 5);
    assert.equal(result.creditUnit, 'USD');
    assert.deepEqual(result.quota, {
      remainingRequests: 10,
      hardLimitUsd: 5,
      usedUsd: 1,
      remainingUsd: 4
    });
  });

  describe('testModelMessage', () => {
    it('uses /chat/completions as primary endpoint with max_tokens 512 and resolves credentials/headers/body', async () => {
      const configDir = await mkdtemp(path.join(os.tmpdir(), 'provider-message-test-'));
      const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
      const originalDeployMode = process.env.DEPLOY_MODE;
      const keyEnvName = `PROVIDER_MESSAGE_KEY_${Date.now()}`;
      const headerEnvName = `PROVIDER_MESSAGE_HEADER_${Date.now()}`;
      process.env.OPENCODE_CONFIG_DIR = configDir;
      process.env.DEPLOY_MODE = 'local';
      const requests: Array<{
        url: string;
        authorization?: string;
        tenant?: string;
        body: Record<string, unknown>;
      }> = [];
      const server = createServer((request, response) => {
        if (request.method === 'GET') {
          response.writeHead(404).end();
          return;
        }

        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
          requests.push({
            url: request.url ?? '',
            authorization: request.headers.authorization,
            tenant: request.headers['x-tenant'] as string | undefined,
            body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
          });
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(
            JSON.stringify({
              choices: [{ message: { content: 'Halo dari chat completions' } }]
            })
          );
        });
      });

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      try {
        await writeFile(
          path.join(configDir, '.env'),
          `${keyEnvName}=resolved-provider-key\n${headerEnvName}=tenant-42\n`
        );
        await writeFile(
          path.join(configDir, 'opencode.json'),
          JSON.stringify({
            providers: {
              demo: {
                settings: { baseURL: `http://127.0.0.1:${address.port}/v1` },
                apiKey: `{env:${keyEnvName}}`,
                package: 'provider-responses',
                headers: { 'X-Tenant': `{env:${headerEnvName}}` },
                body: { temperature: 0.25 },
                models: { alias: { modelID: 'upstream-model' } }
              }
            }
          })
        );

        const result = await testModelMessage({
          providerId: 'demo',
          modelKey: 'alias',
          prompt: '1 + 1'
        });

        assert.equal(result.success, true);
        assert.equal(result.statusCode, 200);
        assert.equal(result.replyText, 'Halo dari chat completions');
        assert.equal(typeof result.latencyMs, 'number');
        assert.equal(requests.length, 1);
        assert.equal(requests[0].url, '/v1/chat/completions');
        assert.equal(requests[0].authorization, 'Bearer resolved-provider-key');
        assert.equal(requests[0].tenant, 'tenant-42');
        assert.equal(requests[0].body.model, 'upstream-model');
        assert.deepEqual(requests[0].body.messages, [{ role: 'user', content: '1 + 1' }]);
        assert.equal(requests[0].body.max_tokens, 512);
        assert.equal(requests[0].body.temperature, 0.25);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await rm(configDir, { recursive: true, force: true });
        if (originalConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
        else process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
        if (originalDeployMode === undefined) delete process.env.DEPLOY_MODE;
        else process.env.DEPLOY_MODE = originalDeployMode;
      }
    });

    it('falls back to /responses only when /chat/completions explicitly requires it', async () => {
      const configDir = await mkdtemp(path.join(os.tmpdir(), 'provider-responses-fallback-'));
      const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
      const originalDeployMode = process.env.DEPLOY_MODE;
      process.env.OPENCODE_CONFIG_DIR = configDir;
      process.env.DEPLOY_MODE = 'local';
      const urls: string[] = [];
      const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
          urls.push(request.url ?? '');
          if (request.url === '/v1/chat/completions') {
            response.writeHead(400, { 'content-type': 'application/json' });
            response.end(
              JSON.stringify({
                error: { message: 'This model is only supported in v1/responses endpoint' }
              })
            );
            return;
          }
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ output_text: 'Balasan dari Responses API' }));
        });
      });

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      try {
        await writeFile(
          path.join(configDir, 'opencode.json'),
          JSON.stringify({
            providers: {
              resp: {
                settings: { baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: 'sk-resp' },
                models: { m1: { modelID: 'o-resp-1' } }
              }
            }
          })
        );

        const result = await testModelMessage({
          providerId: 'resp',
          modelKey: 'm1',
          prompt: 'Tes fallback'
        });

        assert.equal(result.success, true);
        assert.equal(result.statusCode, 200);
        assert.equal(result.replyText, 'Balasan dari Responses API');
        assert.deepEqual(urls, ['/v1/chat/completions', '/v1/responses']);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await rm(configDir, { recursive: true, force: true });
        if (originalConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
        else process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
        if (originalDeployMode === undefined) delete process.env.DEPLOY_MODE;
        else process.env.DEPLOY_MODE = originalDeployMode;
      }
    });

    it('summarizes raw JSON when HTTP 200 has no recognized text fields', async () => {
      const configDir = await mkdtemp(path.join(os.tmpdir(), 'provider-raw-json-'));
      const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
      const originalDeployMode = process.env.DEPLOY_MODE;
      process.env.OPENCODE_CONFIG_DIR = configDir;
      process.env.DEPLOY_MODE = 'local';
      const server = createServer((_request, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ id: 'weird-123', custom_field: 'debug-me' }));
      });

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      try {
        await writeFile(
          path.join(configDir, 'opencode.json'),
          JSON.stringify({
            providers: {
              weird: {
                settings: { baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: 'sk-w' },
                models: { m1: { modelID: 'weird-model' } }
              }
            }
          })
        );

        const result = await testModelMessage({
          providerId: 'weird',
          modelKey: 'm1',
          prompt: 'Halo'
        });

        assert.equal(result.success, true);
        assert.equal(result.statusCode, 200);
        assert.match(result.replyText ?? '', /\[Raw JSON HTTP 200\]/);
        assert.match(result.replyText ?? '', /weird-123/);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await rm(configDir, { recursive: true, force: true });
        if (originalConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
        else process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
        if (originalDeployMode === undefined) delete process.env.DEPLOY_MODE;
        else process.env.DEPLOY_MODE = originalDeployMode;
      }
    });

    it('auto-retries with stream: true after /responses fallback and extracts SSE deltas cleanly', async () => {
      const configDir = await mkdtemp(path.join(os.tmpdir(), 'provider-stream-retry-'));
      const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
      const originalDeployMode = process.env.DEPLOY_MODE;
      process.env.OPENCODE_CONFIG_DIR = configDir;
      process.env.DEPLOY_MODE = 'local';
      const seenRequests: Array<{ url: string; stream?: boolean }> = [];
      const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
          const parsedBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            stream?: boolean;
          };
          seenRequests.push({ url: request.url ?? '', stream: parsedBody.stream });

          if (request.url === '/v1/chat/completions') {
            response.writeHead(404, { 'content-type': 'application/json' });
            response.end(
              JSON.stringify({
                error: { message: 'This service only supports the Responses API.' }
              })
            );
            return;
          }

          if (parsedBody.stream !== true) {
            response.writeHead(400, { 'content-type': 'application/json' });
            response.end(
              JSON.stringify({
                error: {
                  code: 'stream_required',
                  message: 'Jarvis answers in streaming mode only; set stream to true.'
                }
              })
            );
            return;
          }

          response.writeHead(200, { 'content-type': 'text/event-stream' });
          response.end(
            [
              'event: response.reasoning_summary_text.delta',
              'data: {"type":"response.reasoning_summary_text.delta","delta":"thinking..."}',
              '',
              'event: response.output_text.delta',
              'data: {"type":"response.output_text.delta","delta":"Halo "}',
              '',
              'event: response.output_text.delta',
              'data: {"type":"response.output_text.delta","delta":"dunia!"}',
              '',
              'event: response.completed',
              'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"Halo dunia!"}]}]}}',
              ''
            ].join('\n')
          );
        });
      });

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      try {
        await writeFile(
          path.join(configDir, 'opencode.json'),
          JSON.stringify({
            providers: {
              'stream-only': {
                package: '@opencode/ai/providers/openai-compatible/responses',
                settings: { baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: 'sk-stream' },
                models: { m1: { modelID: 'gpt-6.1-sol' } }
              }
            }
          })
        );

        const result = await testModelMessage({
          providerId: 'stream-only',
          modelKey: 'm1',
          prompt: 'Halo'
        });

        assert.equal(result.success, true);
        assert.equal(result.statusCode, 200);
        assert.equal(result.replyText, 'Halo dunia!');
        assert.deepEqual(seenRequests, [
          { url: '/v1/chat/completions', stream: undefined },
          { url: '/v1/responses', stream: undefined },
          { url: '/v1/responses', stream: true }
        ]);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await rm(configDir, { recursive: true, force: true });
        if (originalConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
        else process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
        if (originalDeployMode === undefined) delete process.env.DEPLOY_MODE;
        else process.env.DEPLOY_MODE = originalDeployMode;
      }
    });

    it('surfaces upstream HTTP 403 error message instead of generic API key error', async () => {
      const configDir = await mkdtemp(path.join(os.tmpdir(), 'provider-403-detail-'));
      const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
      const originalDeployMode = process.env.DEPLOY_MODE;
      process.env.OPENCODE_CONFIG_DIR = configDir;
      process.env.DEPLOY_MODE = 'local';
      const server = createServer((_request, response) => {
        response.writeHead(403, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            error: {
              code: 'client_not_allowed',
              message: 'Only official interactive coding clients are allowed'
            }
          })
        );
      });

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      try {
        await writeFile(
          path.join(configDir, 'opencode.json'),
          JSON.stringify({
            providers: {
              restricted: {
                settings: { baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: 'sk-ok' },
                models: { m1: { modelID: 'gpt-6.1-sol' } }
              }
            }
          })
        );

        const result = await testModelMessage({
          providerId: 'restricted',
          modelKey: 'm1',
          prompt: 'Halo'
        });

        assert.equal(result.success, false);
        assert.equal(result.statusCode, 403);
        assert.match(result.errorMessage ?? '', /Only official interactive coding clients are allowed/);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await rm(configDir, { recursive: true, force: true });
        if (originalConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
        else process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
        if (originalDeployMode === undefined) delete process.env.DEPLOY_MODE;
        else process.env.DEPLOY_MODE = originalDeployMode;
      }
    });
  });

  describe('extractReplyText multi-format parser', () => {
    it('mengekstrak teks dari seluruh format prioritas', () => {
      assert.equal(
        extractReplyText({ choices: [{ message: { content: 'Chat string' } }] }),
        'Chat string'
      );
      assert.equal(
        extractReplyText({
          choices: [{ message: { content: [{ type: 'text', text: 'Block 1 ' }, { type: 'text', text: 'Block 2' }] } }]
        }),
        'Block 1 Block 2'
      );
      assert.equal(extractReplyText({ choices: [{ text: 'Legacy text' }] }), 'Legacy text');
      assert.equal(extractReplyText({ output_text: 'Resp output_text' }), 'Resp output_text');
      assert.equal(
        extractReplyText({
          output: [
            { type: 'reasoning', summary: [] },
            { type: 'message', content: [{ type: 'output_text', text: 'Resp nested' }] }
          ]
        }),
        'Resp nested'
      );
      assert.equal(
        extractReplyText({ content: [{ type: 'text', text: 'Anthropic native' }] }),
        'Anthropic native'
      );
      assert.equal(
        extractReplyText({
          candidates: [{ content: { parts: [{ text: 'Gemini native' }] } }]
        }),
        'Gemini native'
      );
      assert.equal(extractReplyText({ empty: true }), undefined);
      assert.match(summarizeRawJsonResponse({ foo: 'bar' }), /"foo":"bar"/);
    });
  });

});

describe('testProviderConnection', () => {
    it('normalizes chat URL, falls back when /models is unavailable, and detects relay billing', async () => {
      const configDir = await mkdtemp(path.join(os.tmpdir(), 'provider-conn-test-'));
      const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
      const originalDeployMode = process.env.DEPLOY_MODE;
      process.env.OPENCODE_CONFIG_DIR = configDir;
      process.env.DEPLOY_MODE = 'local';
      const requests: string[] = [];
      let fallbackBody = '';
      const server = createServer((request, response) => {
        requests.push(`${request.method} ${request.url}`);
        if (request.url === '/v1/models') {
          response.writeHead(404).end();
          return;
        }
        if (request.method === 'GET' && request.url === '/api/user/self') {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: { quota: 1500000, used_quota: 500000 } }));
          return;
        }
        if (request.method === 'GET') {
          response.writeHead(404).end();
          return;
        }

        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
          fallbackBody = Buffer.concat(chunks).toString('utf8');
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ id: 'chatcmpl-test' }));
        });
      });

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      try {
        const result = await testProviderConnection({
          baseURL: `http://127.0.0.1:${address.port}/v1/chat/completions/`,
          apiKey: 'test-key',
          headers: { 'X-Test': 'custom' },
          testModel: 'model-from-form',
          packageName: '@ai-sdk/openai-compatible'
        });

        assert.equal(result.success, true);
        assert.equal(result.message, 'Koneksi terhubung (via endpoint chat, /models tidak tersedia)');
        assert.equal(result.quotaSource, 'billing-api');
        assert.equal(result.remainingCredits, 3);
        assert.equal(result.totalCredits, 4);
        assert.deepEqual(requests.slice(0, 2), ['GET /v1/models', 'POST /v1/chat/completions']);
        assert.deepEqual(JSON.parse(fallbackBody), {
          model: 'model-from-form',
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 1
        });
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await rm(configDir, { recursive: true, force: true });
        if (originalConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
        else process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
        if (originalDeployMode === undefined) delete process.env.DEPLOY_MODE;
        else process.env.DEPLOY_MODE = originalDeployMode;
      }
    });

    it('uses the responses endpoint, accepts 400 model-not-found, and reads rate-limit headers', async () => {
      const configDir = await mkdtemp(path.join(os.tmpdir(), 'provider-conn-resp-'));
      const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
      const originalDeployMode = process.env.DEPLOY_MODE;
      process.env.OPENCODE_CONFIG_DIR = configDir;
      process.env.DEPLOY_MODE = 'local';
      const requests: string[] = [];
      const server = createServer((request, response) => {
        requests.push(`${request.method} ${request.url}`);
        if (request.url === '/v1/models') {
          response.writeHead(405).end();
          return;
        }
        if (request.method === 'GET') {
          response.writeHead(404).end();
          return;
        }

        response.writeHead(400, {
          'content-type': 'application/json',
          'x-ratelimit-remaining-requests': '45',
          'x-ratelimit-limit-requests': '60'
        });
        response.end(JSON.stringify({ error: { message: 'The model was not found' } }));
      });

      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address !== 'string');

      try {
        const result = await testProviderConnection({
          baseURL: `http://127.0.0.1:${address.port}/v1/responses`,
          apiKey: 'test-key',
          packageName: 'openai-responses'
        });

        assert.equal(result.success, true);
        assert.equal(result.statusCode, 400);
        assert.equal(result.message, 'Koneksi terhubung (via endpoint chat, /models tidak tersedia)');
        assert.equal(result.quotaSource, 'rate-limit-header');
        assert.equal(result.rateLimitRemaining, '45 / 60 req');
        assert.deepEqual(requests.slice(0, 2), ['GET /v1/models', 'POST /v1/responses']);
      } finally {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
        await rm(configDir, { recursive: true, force: true });
        if (originalConfigDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
        else process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
        if (originalDeployMode === undefined) delete process.env.DEPLOY_MODE;
        else process.env.DEPLOY_MODE = originalDeployMode;
      }
    });
});

describe('probeProvider', () => {
  it('memakai rate-limit-header jika billing tidak tersedia', async () => {
    let modelsInit: RequestInit | undefined;
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.endsWith('/models')) {
        modelsInit = init;
        return json(
          {},
          {
            headers: {
              'x-ratelimit-remaining-requests': '40',
              'x-ratelimit-limit-requests': '60',
              'x-ratelimit-remaining-tokens': '5000'
            }
          }
        );
      }
      return new Response('', { status: 404 });
    };
    const result = await probeProvider(target, fetchImpl);
    const headers = modelsInit?.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer sk-test');
    assert.equal(headers['X-Custom'], 'yes');
    assert.ok(modelsInit?.signal instanceof AbortSignal);
    assert.equal(result.quotaSource, 'rate-limit-header');
    assert.equal(result.rateLimitRemaining, '40 / 60 req · 5,000 tokens');
    assert.equal(result.quota?.remainingTokens, 5000);
    assert.equal(typeof result.latencyMs, 'number');
  });

  it('mengembalikan quotaSource manual tanpa data kuota', async () => {
    const result = await probeProvider(target, async (url) =>
      url.endsWith('/models') ? json({}) : new Response('', { status: 404 })
    );
    assert.equal(result.quotaSource, 'manual');
    assert.equal(result.quota, undefined);
  });

  it('menandai inactive untuk HTTP 401 tanpa mengecek billing', async () => {
    const urls: string[] = [];
    const result = await probeProvider(target, async (url) => {
      urls.push(url);
      return new Response('', { status: 401 });
    });
    assert.equal(result.status, 'inactive');
    assert.equal(result.online, true);
    assert.equal(urls.length, 1);
  });

  it('melaporkan timeout sebagai offline dengan quotaSource manual', async () => {
    const fetchImpl: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    const result = await probeProvider(target, fetchImpl, 20);
    assert.equal(result.status, 'error');
    assert.equal(result.online, false);
    assert.match(result.message ?? '', /Timeout setelah 20ms/);
    assert.equal(result.quotaSource, 'manual');
  });

  it('tidak melakukan request jika API key tidak tersedia', async () => {
    let called = false;
    const result = await probeProvider({ ...target, apiKey: undefined }, async () => {
      called = true;
      return new Response();
    });
    assert.equal(called, false);
    assert.equal(result.status, 'unknown');
  });
});
