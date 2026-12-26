import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastify, { type FastifyInstance } from 'fastify';
import { registerCoreRoutes } from '../db/routes.js';
import { registerSyncRoutes } from '../sync/routes.js';
import { normalizePath } from './auth.js';
import { registerOriginPolicy } from './origin.js';

const PASSWORD = 'test-password';
const SECRET = 'demo-value';
const INDEX = '<title>demo</title>';
const ENV_NAMES = [
  'DASHBOARD_ORIGIN',
  'DASHBOARD_PASSWORD',
  'DEPLOY_MODE',
  'HOST',
  'OPENCODE_CONFIG_DIR',
  'PORT'
] as const;
const originalEnv = ENV_NAMES.map((name) => [name, process.env[name]] as const);
const tempDir = mkdtempSync(join(tmpdir(), 'auth-test-'));
mkdirSync(join(tempDir, 'client'));
writeFileSync(join(tempDir, 'client', 'index.html'), INDEX);
writeFileSync(
  join(tempDir, 'opencode.json'),
  JSON.stringify({
    providers: { demo: { settings: { baseURL: 'https://demo.example/v1', apiKey: SECRET } } }
  })
);

// Varian yang tetap mengarah ke route API setelah router men-decode path.
const ROUTED_VARIANTS = [
  '/api/providers/demo/reveal-key',
  '/%61pi/providers/demo/reveal-key',
  '/%61%70%69/providers/demo/reveal-key',
  '/api/provider%73/demo/reveal-%6bey',
  '/api/providers/%64emo/reveal-key?x=/api/health',
  '/api/providers',
  '/%61pi/providers',
  '/api/auth/me'
];
const OTHER_VARIANTS = [
  '/api%2Fproviders%2Fdemo%2Freveal-key',
  '/api%2fproviders',
  '/%2561pi/providers/demo/reveal-key',
  '/%252561pi/providers',
  '/api%252Fproviders',
  '/./api/providers/demo/reveal-key',
  '/assets/../api/providers/demo/reveal-key',
  '/assets/%2e%2e/api/providers',
  '/assets/%252e%252e/api/providers',
  '//api/providers/demo/reveal-key',
  '/api//providers/demo/reveal-key',
  '///api///providers',
  '/API/providers/demo/reveal-key',
  '/Api/Providers',
  '/%41PI/providers',
  '/api\\providers',
  '/api%5Cproviders',
  '/api/health/../providers',
  '/api/health%2F..%2Fproviders',
  '/api/auth/login/../../providers/demo/reveal-key',
  '/api/health/',
  '/api/HEALTH',
  '/api/unknown',
  `/%${'25'.repeat(20)}61pi/providers`
];

let app: FastifyInstance;

async function start(): Promise<void> {
  app = fastify();
  await registerOriginPolicy(app);
  await app.register(cookie);
  await registerCoreRoutes(app);
  await registerSyncRoutes(app);
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.register(fastifyStatic, { root: join(tempDir, 'client'), prefix: '/' });
  app.setNotFoundHandler((request, reply) =>
    request.method === 'GET' && !request.url.startsWith('/api')
      ? reply.sendFile('index.html')
      : reply.code(404).send({ error: 'Not Found' })
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
}

interface RawResponse {
  status: number;
  body: string;
  cookie?: string;
}

// app.inject menormalkan URL, jadi path dikirim apa adanya lewat soket.
function send(
  path: string,
  options: { method?: string; cookie?: string; json?: unknown } = {}
): Promise<RawResponse> {
  const payload = options.json === undefined ? undefined : JSON.stringify(options.json);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port: (app.server.address() as AddressInfo).port,
        path,
        method: options.method ?? 'GET',
        agent: false,
        headers: {
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(payload
            ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }
            : {})
        }
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (body += chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            body,
            cookie: response.headers['set-cookie']?.[0]?.split(';')[0]
          })
        );
      }
    );
    request.on('error', reject);
    request.end(payload);
  });
}

function login(password: string): Promise<RawResponse> {
  return send('/api/auth/login', { method: 'POST', json: { password } });
}

beforeEach(() => {
  for (const name of ENV_NAMES) delete process.env[name];
  process.env.OPENCODE_CONFIG_DIR = tempDir;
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

describe('normalizePath', () => {
  it('menghasilkan bentuk kanonik', () => {
    assert.equal(normalizePath('/Api//x/%2e%2e/%2570roviders?y=1'), '/api/providers');
    assert.equal(normalizePath('/assets/app%20a.js'), '/assets/app a.js');
    assert.equal(normalizePath('/100%'), '/100%');
    assert.equal(normalizePath(`/%${'25'.repeat(20)}61`), undefined);
  });
});

describe('autentikasi mode VPS', () => {
  beforeEach(async () => {
    process.env.DEPLOY_MODE = 'vps';
    process.env.DASHBOARD_PASSWORD = PASSWORD;
    await start();
  });

  it('mewajibkan sesi untuk semua bentuk path API', async () => {
    for (const path of [...ROUTED_VARIANTS, ...OTHER_VARIANTS]) {
      const response = await send(path);
      assert.equal(response.status, 401, path);
      assert.ok(!response.body.includes(SECRET), path);
    }
  });

  it('mewajibkan sesi untuk metode selain GET', async () => {
    for (const [method, path] of [
      ['HEAD', '/%61pi/providers'],
      ['POST', '/%61pi/providers'],
      ['DELETE', '/api/providers/demo'],
      ['DELETE', '/api/providers/..%2Fhealth'],
      ['DELETE', '/api/providers/..%2Fauth%2Flogin']
    ]) {
      assert.equal((await send(path, { method })).status, 401, `${method} ${path}`);
    }
  });

  it('menolak sesi yang tidak valid', async () => {
    for (const cookieHeader of ['oc_session=', 'oc_session=9999999999.abc']) {
      assert.equal((await send('/api/providers', { cookie: cookieHeader })).status, 401);
    }
  });

  it('membuka health, login, dan halaman statis tanpa sesi', async () => {
    assert.equal((await send('/api/health')).status, 200);
    assert.equal((await send('/api/health?x=1')).status, 200);
    assert.equal((await login('salah')).status, 401);
    assert.equal((await login(PASSWORD)).status, 200);
    for (const path of ['/', '/index.html', '/halaman']) {
      const response = await send(path);
      assert.equal(response.status, 200, path);
      assert.equal(response.body, INDEX);
    }
  });

  it('melayani route yang sama setelah login, lalu logout', async () => {
    const { cookie: session } = await login(PASSWORD);
    assert.ok(session);
    for (const path of ROUTED_VARIANTS) {
      assert.equal((await send(path, { cookie: session })).status, 200, path);
    }
    const logout = await send('/api/auth/logout', { method: 'POST', cookie: session });
    assert.equal(logout.status, 200);
    assert.equal(logout.cookie, 'oc_session=');
  });
});

describe('autentikasi mode lokal', () => {
  it('tidak memerlukan login', async () => {
    await start();
    for (const path of [...ROUTED_VARIANTS, '/api/health', '/']) {
      assert.equal((await send(path)).status, 200, path);
    }
  });
});
