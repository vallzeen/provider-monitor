import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  loadProbeTargets,
  parseRateLimit,
  probeBilling,
  probeProvider,
  resolveSecret,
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
  it('membaca header sisa request dan token', () => {
    const quota = parseRateLimit(
      new Headers({ 'x-ratelimit-remaining-requests': '99', 'x-ratelimit-remaining-tokens': '5000' })
    );
    assert.deepEqual(quota, { remainingRequests: 99, remainingTokens: 5000 });
  });

  it('mengembalikan undefined tanpa header kuota', () => {
    assert.equal(parseRateLimit(new Headers()), undefined);
  });
});

describe('probeBilling', () => {
  it('menghitung sisa saldo dari subscription dan usage', async () => {
    const urls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      urls.push(url);
      if (url.endsWith('/subscription')) return json({ hard_limit_usd: 20 });
      return json({ total_usage: 1250 });
    };
    const quota = await probeBilling('https://api.demo.test/v1', {}, fetchImpl);
    assert.deepEqual(quota, { hardLimitUsd: 20, usedUsd: 12.5, remainingUsd: 7.5 });
    assert.equal(urls[0], 'https://api.demo.test/v1/dashboard/billing/subscription');
    assert.match(urls[1], /\/v1\/dashboard\/billing\/usage\?start_date=\d{4}-\d{2}-\d{2}&end_date=/);
  });

  it('menambahkan /v1 jika baseURL tidak berakhiran /v1', async () => {
    let first = '';
    await probeBilling('https://coarena.ai/api', {}, async (url) => {
      first ||= url;
      return new Response('', { status: 404 });
    });
    assert.equal(first, 'https://coarena.ai/api/v1/dashboard/billing/subscription');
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
  it('memakai data billing jika tersedia', async () => {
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
    assert.equal(result.quotaSource, 'billing');
    assert.deepEqual(result.quota, {
      remainingRequests: 10,
      remainingTokens: undefined,
      hardLimitUsd: 5,
      usedUsd: 1,
      remainingUsd: 4
    });
  });

  it('memakai rate-limit headers jika billing tidak tersedia', async () => {
    let modelsInit: RequestInit | undefined;
    const fetchImpl: FetchLike = async (url, init) => {
      if (url.endsWith('/models')) {
        modelsInit = init;
        return json({}, { headers: { 'x-ratelimit-remaining-tokens': '5000' } });
      }
      return new Response('', { status: 404 });
    };
    const result = await probeProvider(target, fetchImpl);
    const headers = modelsInit?.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer sk-test');
    assert.equal(headers['X-Custom'], 'yes');
    assert.ok(modelsInit?.signal instanceof AbortSignal);
    assert.equal(result.quotaSource, 'rate-limit');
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
