import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import cookie from '@fastify/cookie';
import fastify, { type FastifyInstance } from 'fastify';
import { registerConfigRoutes } from '../config/routes.js';
import { registerCoreRoutes } from '../db/routes.js';
import { registerGeminiRoutes } from '../gemini/routes.js';
import { registerSyncRoutes } from '../sync/routes.js';
import { createSessionCookie } from './auth.js';
import { getAllowedOrigins, registerOriginPolicy } from './origin.js';

const ENV_NAMES = [
  'DASHBOARD_ORIGIN',
  'DASHBOARD_PASSWORD',
  'DEPLOY_MODE',
  'GEMINI_ACCOUNTS_PATH',
  'HOST',
  'OPENCODE_CONFIG_DIR',
  'PORT'
] as const;
const originalEnv = ENV_NAMES.map((name) => [name, process.env[name]] as const);
const tempDir = mkdtempSync(join(tmpdir(), 'origin-policy-test-'));
writeFileSync(
  join(tempDir, 'opencode.json'),
  JSON.stringify({
    providers: { demo: { settings: { baseURL: 'https://demo.example/v1', apiKey: 'demo-value' } } }
  })
);
writeFileSync(
  join(tempDir, 'gemini-accounts.json'),
  JSON.stringify([
    { id: 'demo', label: 'Demo', source: 'manual', accessToken: 'demo-value', refreshToken: '' }
  ])
);

const REVEAL_KEY = '/api/providers/demo/reveal-key';
const CREDENTIAL_ROUTES = [
  REVEAL_KEY,
  '/api/gemini/accounts/demo/reveal-token',
  '/api/config',
  '/api/config/export',
  '/api/config/raw'
];
const UNTRUSTED = 'https://evil.example';

let app: FastifyInstance;

async function buildApp(): Promise<FastifyInstance> {
  const instance = fastify();
  await registerOriginPolicy(instance);
  await instance.register(cookie);
  await registerCoreRoutes(instance);
  await registerSyncRoutes(instance);
  await registerGeminiRoutes(instance);
  await registerConfigRoutes(instance);
  return instance;
}

function get(url: string, headers: Record<string, string> = {}, remoteAddress = '127.0.0.1') {
  return app.inject({ method: 'GET', url, headers, remoteAddress });
}

beforeEach(() => {
  for (const name of ENV_NAMES) delete process.env[name];
  process.env.OPENCODE_CONFIG_DIR = tempDir;
  process.env.GEMINI_ACCOUNTS_PATH = join(tempDir, 'gemini-accounts.json');
});

afterEach(async () => {
  await app?.close();
});

after(() => {
  for (const [name, value] of originalEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(tempDir, { recursive: true, force: true });
});

describe('getAllowedOrigins', () => {
  it('mengikuti PORT, HOST, dan DASHBOARD_ORIGIN', () => {
    const origins = getAllowedOrigins({
      PORT: '5000',
      HOST: '192.0.2.10',
      DASHBOARD_ORIGIN: 'https://monitor.example/, bukan-url'
    });
    assert.deepEqual([...origins].sort(), [
      'http://127.0.0.1:5000',
      'http://127.0.0.1:5173',
      'http://192.0.2.10:5000',
      'http://localhost:5000',
      'http://localhost:5173',
      'https://monitor.example'
    ]);
  });

  it('tidak memasukkan host wildcard, dan melewati origin dev di mode VPS', () => {
    assert.deepEqual([...getAllowedOrigins({ HOST: '0.0.0.0', DEPLOY_MODE: 'vps' })].sort(), [
      'http://127.0.0.1:4090',
      'http://localhost:4090'
    ]);
  });
});

describe('kebijakan origin', () => {
  it('menolak origin asing tanpa header CORS', async () => {
    app = await buildApp();
    for (const url of CREDENTIAL_ROUTES) {
      for (const origin of [UNTRUSTED, 'null', 'http://localhost:4090.evil.example']) {
        const response = await get(url, { origin });
        assert.equal(response.statusCode, 403, `${url} dari ${origin}`);
        assert.equal(response.headers['access-control-allow-origin'], undefined);
        assert.doesNotMatch(response.body, /demo-value/);
      }
    }
  });

  it('menolak preflight dan request tulis dari origin asing', async () => {
    app = await buildApp();
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: REVEAL_KEY,
      headers: { origin: UNTRUSTED, 'access-control-request-method': 'GET' }
    });
    assert.equal(preflight.statusCode, 403);
    assert.equal(preflight.headers['access-control-allow-origin'], undefined);

    const write = await app.inject({
      method: 'DELETE',
      url: '/api/providers/demo',
      headers: { origin: UNTRUSTED }
    });
    assert.equal(write.statusCode, 403);
    assert.equal((await get(REVEAL_KEY)).statusCode, 200);
  });

  it('berlaku untuk semua path', async () => {
    app = await buildApp();
    for (const url of ['/', '/api/health', '/halaman-lain']) {
      assert.equal((await get(url, { origin: UNTRUSTED })).statusCode, 403, url);
    }
  });

  it('melayani origin dashboard, dev client, dan DASHBOARD_ORIGIN', async () => {
    process.env.DASHBOARD_ORIGIN = 'https://monitor.example';
    app = await buildApp();
    for (const origin of [
      'http://127.0.0.1:4090',
      'http://localhost:4090',
      'http://localhost:5173',
      'https://monitor.example'
    ]) {
      const response = await get(REVEAL_KEY, { origin });
      assert.equal(response.statusCode, 200, origin);
      assert.equal(response.headers['access-control-allow-origin'], origin);
    }
  });

  it('melayani request tanpa Origin dari loopback', async () => {
    app = await buildApp();
    for (const url of CREDENTIAL_ROUTES) {
      for (const address of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
        const response = await get(url, {}, address);
        assert.equal(response.statusCode, 200, `${url} dari ${address}`);
        assert.equal(response.headers['access-control-allow-origin'], undefined);
      }
    }
  });

  it('menolak route kredensial dari alamat non-loopback di mode lokal', async () => {
    app = await buildApp();
    for (const url of CREDENTIAL_ROUTES) {
      assert.equal((await get(url, {}, '192.0.2.20')).statusCode, 403, url);
      assert.equal(
        (await get(url, { origin: 'http://localhost:4090' }, '192.0.2.20')).statusCode,
        403,
        url
      );
    }
  });

  it('mempertahankan autentikasi sesi di mode VPS', async () => {
    process.env.DEPLOY_MODE = 'vps';
    process.env.DASHBOARD_PASSWORD = 'test-password';
    app = await buildApp();
    assert.equal((await get(REVEAL_KEY, {}, '192.0.2.20')).statusCode, 401);

    const session = `oc_session=${createSessionCookie('test-password').value}`;
    assert.equal((await get(REVEAL_KEY, { cookie: session }, '192.0.2.20')).statusCode, 200);

    const crossOrigin = await get(REVEAL_KEY, { cookie: session, origin: UNTRUSTED }, '192.0.2.20');
    assert.equal(crossOrigin.headers['access-control-allow-origin'], undefined);
  });
});
