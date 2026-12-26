import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import fastify, { type FastifyInstance } from 'fastify';
import { registerHostPolicy } from './host.js';
import { registerOriginPolicy } from './origin.js';

const ENV_NAMES = ['DASHBOARD_ORIGIN', 'DEPLOY_MODE', 'HOST', 'PORT'] as const;
const originalEnv = ENV_NAMES.map((name) => [name, process.env[name]] as const);

const LOCAL_HOSTS = [
  'localhost',
  'localhost:4090',
  'LOCALHOST:5000',
  '127.0.0.1',
  '127.0.0.1:4090',
  '[::1]',
  '[::1]:4090'
];
const FOREIGN_HOSTS = [
  'evil.example',
  'evil.example:4090',
  'localhost.evil.example:4090',
  '127.0.0.1.evil.example',
  'localhost@evil.example',
  'evil.example@localhost',
  '192.0.2.10:4090',
  '0.0.0.0:4090',
  '[::2]:4090',
  'localhost:4090:80',
  ':4090'
];

let app: FastifyInstance;

async function expectStatus(hosts: string[], statusCode: number): Promise<void> {
  app = fastify();
  registerHostPolicy(app);
  await registerOriginPolicy(app);
  app.get('/api/health', async () => ({ status: 'ok' }));
  for (const host of hosts) {
    for (const url of ['/api/health', '/tidak-ada']) {
      const response = await app.inject({ url, headers: { host } });
      const expected = statusCode === 200 && url === '/tidak-ada' ? 404 : statusCode;
      assert.equal(response.statusCode, expected, `${host} ${url}`);
    }
  }
}

beforeEach(() => {
  for (const name of ENV_NAMES) delete process.env[name];
});

afterEach(async () => {
  await app?.close();
});

after(() => {
  for (const [name, value] of originalEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('kebijakan host mode lokal', () => {
  it('menerima hostname lokal dengan port apa pun', () => expectStatus(LOCAL_HOSTS, 200));

  it('menolak host lain', () => expectStatus(FOREIGN_HOSTS, 403));

  it('tetap hanya menerima hostname lokal walau DASHBOARD_ORIGIN diisi', async () => {
    process.env.DASHBOARD_ORIGIN = 'https://monitor.example';
    await expectStatus(['monitor.example'], 403);
  });
});

describe('kebijakan host mode VPS', () => {
  beforeEach(() => {
    process.env.DEPLOY_MODE = 'vps';
  });

  it('tidak membatasi host jika DASHBOARD_ORIGIN kosong atau tidak valid', async () => {
    await expectStatus(['monitor.example', '192.0.2.10:4090', 'localhost'], 200);
    await app.close();
    process.env.DASHBOARD_ORIGIN = 'monitor.example';
    await expectStatus(['monitor.example'], 200);
  });

  it('menerima host dari DASHBOARD_ORIGIN dan hostname lokal', async () => {
    process.env.DASHBOARD_ORIGIN = 'https://monitor.example, https://alt.example:8443';
    await expectStatus(
      ['monitor.example', 'monitor.example:443', 'alt.example', '127.0.0.1:4090'],
      200
    );
  });

  it('menolak host di luar DASHBOARD_ORIGIN', async () => {
    process.env.DASHBOARD_ORIGIN = 'https://monitor.example';
    await expectStatus(['evil.example', 'sub.monitor.example', 'monitor.example.evil.example'], 403);
  });
});
