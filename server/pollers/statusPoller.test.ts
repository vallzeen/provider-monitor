import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fastify from 'fastify';
import type { ProbeTarget, ProviderProbeResult } from '../providers/probeProvider.js';
import { StatusPoller } from './index.js';
import { registerStatusRoutes } from './routes.js';
import { ConcurrencyLimiter, StatusCache } from './statusCache.js';

const okResult = (checkedAt = new Date().toISOString()): ProviderProbeResult => ({
  status: 'active',
  online: true,
  checkedAt,
  quotaSource: 'manual'
});

const targets: ProbeTarget[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({
  id,
  name: id.toUpperCase(),
  baseURL: `https://${id}.test/v1`,
  apiKey: 'k',
  headers: {}
}));

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('StatusCache', () => {
  it('membuang entri setelah TTL 5 menit berdasarkan checkedAt', () => {
    let now = Date.parse('2026-01-01T00:00:00.000Z');
    const cache = new StatusCache(5 * 60 * 1000, () => now);
    cache.set('a', okResult('2026-01-01T00:00:00.000Z'));
    now += 5 * 60 * 1000 - 1;
    assert.ok(cache.get('a'));
    now += 1;
    assert.equal(cache.get('a'), undefined);
    assert.equal(cache.size, 0);
  });

  it('retain menghapus provider yang tidak lagi dikonfigurasi', () => {
    const cache = new StatusCache();
    cache.set('a', okResult());
    cache.set('b', okResult());
    cache.retain(['a']);
    assert.equal(cache.size, 1);
    assert.ok(cache.get('a'));
  });
});

describe('ConcurrencyLimiter', () => {
  it('tidak pernah melebihi batas dan tetap menyelesaikan semua tugas', async () => {
    const limiter = new ConcurrencyLimiter(4);
    let active = 0;
    let peak = 0;
    const results = await Promise.all(
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
        limiter.run(async () => {
          active++;
          peak = Math.max(peak, active);
          await delay(5);
          active--;
          return n * 2;
        })
      )
    );
    assert.equal(peak, 4);
    assert.deepEqual(results, [2, 4, 6, 8, 10, 12, 14, 16, 18]);
  });

  it('melepas slot meskipun tugas gagal', async () => {
    const limiter = new ConcurrencyLimiter(1);
    await assert.rejects(limiter.run(async () => Promise.reject(new Error('gagal'))));
    assert.equal(await limiter.run(async () => 'ok'), 'ok');
  });
});

describe('StatusPoller', () => {
  it('memakai cache pada panggilan kedua dan probe ulang saat refresh', async () => {
    let probes = 0;
    const poller = new StatusPoller({
      loadTargets: async () => targets.slice(0, 2),
      probe: async () => {
        probes++;
        return okResult();
      }
    });

    const first = await poller.getAll();
    assert.equal(probes, 2);
    assert.ok(first.every((entry) => !entry.cached));

    const second = await poller.getAll();
    assert.equal(probes, 2);
    assert.ok(second.every((entry) => entry.cached));

    await poller.getAll(true);
    assert.equal(probes, 4);
  });

  it('membatasi probe paralel maksimal 4, juga antar-request yang bersamaan', async () => {
    let active = 0;
    let peak = 0;
    const poller = new StatusPoller({
      loadTargets: async () => targets,
      probe: async () => {
        active++;
        peak = Math.max(peak, active);
        await delay(5);
        active--;
        return okResult();
      }
    });
    await Promise.all([poller.getAll(true), poller.refreshOne('a'), poller.refreshOne('f')]);
    assert.equal(peak, 4);
  });

  it('menggabungkan probe yang bersamaan untuk provider yang sama', async () => {
    let probes = 0;
    const poller = new StatusPoller({
      loadTargets: async () => targets.slice(0, 1),
      probe: async () => {
        probes++;
        await delay(5);
        return okResult();
      }
    });
    await Promise.all([poller.refreshOne('a'), poller.refreshOne('a')]);
    assert.equal(probes, 1);
  });
});

describe('routes', () => {
  const buildApp = async () => {
    let probes = 0;
    const app = fastify();
    const poller = new StatusPoller({
      loadTargets: async () => targets.slice(0, 2),
      probe: async () => {
        probes++;
        return okResult();
      }
    });
    await registerStatusRoutes(app, poller);
    return { app, probeCount: () => probes };
  };

  it('GET /api/status mengembalikan semua provider dan menghormati ?refresh=true', async () => {
    const { app, probeCount } = await buildApp();
    const first = await app.inject({ method: 'GET', url: '/api/status' });
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().providers.length, 2);

    await app.inject({ method: 'GET', url: '/api/status' });
    assert.equal(probeCount(), 2);

    await app.inject({ method: 'GET', url: '/api/status?refresh=true' });
    assert.equal(probeCount(), 4);
    await app.close();
  });

  it('POST /api/status/:id/refresh mem-probe satu provider atau 404', async () => {
    const { app, probeCount } = await buildApp();
    const ok = await app.inject({ method: 'POST', url: '/api/status/a/refresh' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().id, 'a');
    assert.equal(probeCount(), 1);

    const missing = await app.inject({ method: 'POST', url: '/api/status/zzz/refresh' });
    assert.equal(missing.statusCode, 404);
    await app.close();
  });
});
