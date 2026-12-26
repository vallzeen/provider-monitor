import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import fastify, { type FastifyInstance } from 'fastify';

const ENV_NAMES = ['DEPLOY_MODE', 'GEMINI_ACCOUNTS_PATH', 'HEALTH_HISTORY_PATH', 'OPENCODE_CONFIG_DIR'] as const;
const originalEnv = ENV_NAMES.map((name) => [name, process.env[name]] as const);
const originalCwd = process.cwd();
const originalFetch = globalThis.fetch;
const tempDir = mkdtempSync(join(tmpdir(), 'validation-test-'));
const accountsPath = join(tempDir, 'gemini-accounts.json');
const configPath = join(tempDir, 'opencode.json');

for (const name of ENV_NAMES) delete process.env[name];
process.env.OPENCODE_CONFIG_DIR = tempDir;

// Beberapa store menghitung path data/ saat modul dimuat, jadi pindah folder sebelum import.
process.chdir(tempDir);
const { registerGeminiRoutes } = await import('./gemini/routes.js');
const { registerPlaygroundRoutes } = await import('./playground/routes.js');
const { registerPollerRoutes } = await import('./pollers/routes.js');
const { registerFreeChineseRoutes } = await import('./providers/freeChineseRoutes.js');
const { registerRoutingRoutes } = await import('./routing/routes.js');
const { registerSyncRoutes } = await import('./sync/routes.js');
const { getAllMeta } = await import('./db/metaStore.js');

const NODE = { providerId: 'demo', providerName: 'Demo', modelKey: 'demo-model' };
const TARGET = { source: 'opencode', providerId: 'tidak-ada', modelKey: 'demo-model' };

let app: FastifyInstance;
let fetchedUrls: string[] = [];

interface ErrorBody {
  error: string;
  details?: { formErrors: string[]; fieldErrors: Record<string, string[]> };
}

function send(method: 'POST' | 'PUT', url: string, payload: unknown) {
  return app.inject({
    method,
    url,
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify(payload)
  });
}

async function expectInvalid(
  method: 'POST' | 'PUT',
  url: string,
  payload: unknown,
  error: string,
  fields?: string[]
): Promise<ErrorBody> {
  const response = await send(method, url, payload);
  const label = `${url} ${JSON.stringify(payload)?.slice(0, 120)}`;
  assert.equal(response.statusCode, 400, label);
  const body = response.json<ErrorBody>();
  assert.equal(body.error, error, label);
  if (fields) {
    assert.ok(Array.isArray(body.details?.formErrors), label);
    assert.deepEqual(Object.keys(body.details.fieldErrors).sort(), [...fields].sort(), label);
  } else {
    assert.equal(body.details, undefined, label);
  }
  return body;
}

before(async () => {
  app = fastify();
  await registerSyncRoutes(app);
  await registerPollerRoutes(app);
  await registerFreeChineseRoutes(app);
  await registerGeminiRoutes(app);
  await registerRoutingRoutes(app);
  await registerPlaygroundRoutes(app);
});

beforeEach(() => {
  fetchedUrls = [];
  globalThis.fetch = async (input) => {
    fetchedUrls.push(String(input));
    throw new Error('jaringan dinonaktifkan dalam test');
  };
  writeFileSync(configPath, JSON.stringify({ providers: {} }));
  rmSync(accountsPath, { force: true });
  process.env.GEMINI_ACCOUNTS_PATH = accountsPath;
  process.env.HEALTH_HISTORY_PATH = join(tempDir, 'health-history.json');
});

after(async () => {
  await app.close();
  globalThis.fetch = originalFetch;
  process.chdir(originalCwd);
  for (const [name, value] of originalEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(tempDir, { recursive: true, force: true });
});

describe('validasi /api/providers', () => {
  const url = '/api/providers';

  it('menyimpan provider beserta field tambahan', async () => {
    const response = await send('POST', url, {
      id: 'demo',
      config: {
        name: 'Demo',
        settings: { baseURL: 'https://demo.example/v1', tambahan: { a: 1 } },
        headers: { 'X-Demo': 'ya' },
        body: { suhu: 0.5, daftar: [1, 'dua'] },
        fieldBaru: ['x']
      },
      meta: { name: 'Demo', active: true, tags: ['uji'], creditLimit: 10.5, fieldMeta: 'y' },
      dashboardUrl: 'https://demo.example'
    });
    assert.equal(response.statusCode, 201, response.body);
    assert.deepEqual(fetchedUrls, []);

    const saved = JSON.parse(readFileSync(configPath, 'utf8')).providers.demo;
    assert.equal(saved.settings.baseURL, 'https://demo.example/v1');
    assert.deepEqual(saved.settings.tambahan, { a: 1 });
    assert.deepEqual(saved.headers, { 'X-Demo': 'ya' });
    assert.deepEqual(saved.body, { suhu: 0.5, daftar: [1, 'dua'] });
    assert.deepEqual(saved.fieldBaru, ['x']);

    const meta = (await getAllMeta()).find((item) => item.id === 'demo');
    assert.equal(meta?.dashboardUrl, 'https://demo.example');
    assert.deepEqual(meta?.tags, ['uji']);
    assert.equal(meta?.creditLimit, 10.5);
  });

  it('menolak payload tidak valid', async () => {
    const invalid: Array<[unknown, string[]]> = [
      [{}, ['id', 'config']],
      [{ id: '', config: {} }, ['id']],
      [{ id: 'x', config: { baseURL: 'bukan url' } }, ['config']],
      [{ id: 'x', config: { settings: { baseURL: '{env:URL}' } } }, ['config']],
      [{ id: 'x', config: { headers: { a: 1 } } }, ['config']],
      [{ id: 'x', config: { headers: ['a'] } }, ['config']],
      [{ id: 'x', config: { models: 'a' } }, ['config']],
      [{ id: 'x', config: {}, meta: { active: 'ya' } }, ['meta']],
      [{ id: 'x', config: {}, dashboardUrl: 1 }, ['dashboardUrl']],
      [[], []]
    ];
    for (const [payload, fields] of invalid) {
      await expectInvalid('POST', url, payload, 'Invalid payload', fields);
    }
  });
});

describe('batas panjang array', () => {
  it('menolak array yang terlalu panjang tanpa memeriksa tiap isinya', async () => {
    const many = Array(5000).fill(null);
    const cases: Array<[string, unknown, string, string]> = [
      ['/api/providers', { id: 'x', config: { env: many } }, 'Invalid payload', 'config'],
      ['/api/providers', { id: 'x', config: {}, meta: { tags: many } }, 'Invalid payload', 'meta'],
      ['/api/routing', { chain: many }, 'Payload routing tidak valid.', 'chain'],
      ['/api/routing', { chain: [], triggerStatuses: many }, 'Payload routing tidak valid.', 'triggerStatuses'],
      ['/api/playground/compare', { prompt: 'a', targets: many }, 'Payload perbandingan model tidak valid.', 'targets']
    ];
    for (const [url, payload, error, field] of cases) {
      const body = await expectInvalid('POST', url, payload, error, [field]);
      assert.equal(body.details?.fieldErrors[field].length, 1, `${url} ${field}`);
    }
  });

  it('menerima array tepat di batasnya', async () => {
    const response = await send('POST', '/api/routing', { chain: [], triggerStatuses: Array(100).fill(429) });
    assert.equal(response.statusCode, 200, response.body);
  });
});

describe('validasi /api/providers/test-connection', () => {
  const url = '/api/providers/test-connection';

  it('meneruskan payload valid ke pengujian', async () => {
    const response = await send('POST', url, {
      baseURL: 'https://demo.example/v1',
      apiKey: 'demo',
      headers: { 'X-Demo': 'ya' }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().success, false);
    assert.ok(fetchedUrls.length > 0);
    assert.ok(fetchedUrls.every((item) => item.startsWith('https://demo.example/v1')));
  });

  it('menolak payload tidak valid', async () => {
    for (const payload of [{ baseURL: 'bukan url' }, { headers: { a: 1 } }, { apiKey: 1 }, []]) {
      await expectInvalid('POST', url, payload, 'Body uji koneksi tidak valid.');
    }
    assert.deepEqual(fetchedUrls, []);
  });
});

describe('validasi /api/routing', () => {
  const url = '/api/routing';

  it('menyimpan rantai dan status pemicu', async () => {
    const response = await send('POST', url, { chain: [NODE], triggerStatuses: [429, 500] });
    assert.equal(response.statusCode, 200, response.body);
    const { routing } = response.json();
    assert.deepEqual(routing.chain, [NODE]);
    assert.deepEqual(routing.triggerStatuses, [429, 500]);
    assert.equal((await send('POST', url, { chain: [] })).statusCode, 200);
  });

  it('menolak payload tidak valid', async () => {
    const invalid: Array<[unknown, string[]]> = [
      [{}, ['chain']],
      [{ chain: Array(11).fill(NODE) }, ['chain']],
      [{ chain: [{ ...NODE, modelKey: '' }] }, ['chain']],
      [{ chain: [], triggerStatuses: [99] }, ['triggerStatuses']],
      [{ chain: [], triggerStatuses: [600] }, ['triggerStatuses']],
      [{ chain: [], triggerStatuses: [429.5] }, ['triggerStatuses']]
    ];
    for (const [payload, fields] of invalid) {
      await expectInvalid('POST', url, payload, 'Payload routing tidak valid.', fields);
    }
  });
});

describe('validasi /api/playground/compare', () => {
  const url = '/api/playground/compare';

  it('menjalankan payload valid', async () => {
    const response = await send('POST', url, { prompt: ' halo ', targets: [TARGET, TARGET] });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().results.length, 2);
    assert.deepEqual(fetchedUrls, []);
  });

  it('menolak payload tidak valid', async () => {
    const invalid: Array<[unknown, string[]]> = [
      [{}, ['prompt', 'targets']],
      [{ prompt: '   ', targets: [TARGET] }, ['prompt']],
      [{ prompt: 'a', targets: [] }, ['targets']],
      [{ prompt: 'a', targets: Array(5).fill(TARGET) }, ['targets']],
      [{ prompt: 'a', targets: [{ ...TARGET, source: 'lain' }] }, ['targets']]
    ];
    for (const [payload, fields] of invalid) {
      await expectInvalid('POST', url, payload, 'Payload perbandingan model tidak valid.', fields);
    }
  });
});

describe('validasi /api/free-chinese-providers', () => {
  const url = '/api/free-chinese-providers';

  it('menyimpan daftar valid', async () => {
    const response = await send('PUT', url, { providerIds: ['a', 'b'] });
    assert.equal(response.statusCode, 200);
    const saved = await app.inject({ url });
    assert.deepEqual(saved.json().providerIds, ['a', 'b']);
  });

  it('menolak payload tidak valid', async () => {
    for (const payload of [{}, { providerIds: [''] }, { providerIds: Array(501).fill('a') }]) {
      await expectInvalid('PUT', url, payload, 'Daftar provider tidak valid.');
    }
  });
});

describe('validasi /api/gemini/accounts', () => {
  const url = '/api/gemini/accounts';

  it('menyimpan akun valid dan merapikan spasi', async () => {
    const response = await send('POST', url, { label: '  Demo  ', accessToken: ' demo-value ' });
    assert.equal(response.statusCode, 201, response.body);
    assert.equal(response.json().account.label, 'Demo');
    assert.ok(readFileSync(accountsPath, 'utf8').includes('"demo-value"'));
  });

  it('menolak payload tidak valid dengan pesan khusus', async () => {
    const error = 'Payload akun Google Gemini tidak valid.';
    await expectInvalid('POST', url, {}, error, ['label']);
    await expectInvalid('POST', url, { label: 'a', expiryDate: 'besok' }, error, ['expiryDate']);
    const body = await expectInvalid('POST', url, { label: ' ' }, error, ['label']);
    assert.deepEqual(body.details?.fieldErrors.label, ['Label akun wajib diisi.']);
  });

  it('membaca file akun berbentuk array maupun objek', async () => {
    const account = { id: 'demo', label: 'Demo', source: 'gemini-cli', accessToken: 'demo-value' };
    const contents = [
      [account, { id: 'rusak' }],
      { demo: account }
    ];
    for (const content of contents) {
      writeFileSync(accountsPath, JSON.stringify(content));
      const response = await app.inject({ url });
      assert.equal(response.statusCode, 200);
      const { accounts } = response.json();
      assert.equal(accounts.length, 1);
      assert.equal(accounts[0].id, 'demo');
      assert.equal(accounts[0].source, 'google-oauth');
      assert.equal(accounts[0].hasRefreshToken, false);
    }
  });
});
