import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import fastify from 'fastify';
import type { ProbeTarget, ProviderProbeResult } from '../providers/probeProvider.js';
import { StatusPoller } from './index.js';
import { registerStatusRoutes } from './routes.js';
import {
  ConcurrencyLimiter,
  setCachedProviderStatus,
  sharedStatusCache,
  StatusCache
} from './statusCache.js';

// Riwayat health check ditulis oleh route status. Arahkan ke file sementara
// agar pengujian tidak menyentuh data/health-history.json milik aplikasi.
const testHistoryPath = join(tmpdir(), `ocm-status-poller-${process.pid}-${Date.now()}.json`);
process.env.HEALTH_HISTORY_PATH = testHistoryPath;

after(() => {
  delete process.env.HEALTH_HISTORY_PATH;
  rmSync(testHistoryPath, { force: true });
  rmSync(`${testHistoryPath}.tmp`, { force: true });
});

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

  it('menyimpan hasil uji koneksi dan mempertahankan data kuota sebelumnya', () => {
    const id = `connection-test-${Date.now()}`;
    const checkedAt = new Date().toISOString();
    sharedStatusCache.set(id, {
      ...okResult(checkedAt),
      quotaSource: 'billing-api',
      remainingCredits: 7.5,
      totalCredits: 20,
      creditUnit: 'USD',
      quota: { remainingRequests: 12, remainingTokens: 300 }
    });

    const updated = setCachedProviderStatus(id, {
      status: 'inactive',
      online: false,
      latencyMs: 125,
      lastChecked: checkedAt,
      errorMessage: 'Unauthorized'
    });

    assert.equal(updated.online, false);
    assert.equal(updated.latencyMs, 125);
    assert.equal(updated.checkedAt, checkedAt);
    assert.equal(updated.quotaSource, 'billing-api');
    assert.equal(updated.remainingCredits, 7.5);
    assert.equal(updated.totalCredits, 20);
    assert.deepEqual(updated.quota, { remainingRequests: 12, remainingTokens: 300 });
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
    const body = first.json();
    assert.equal(body.providers.length, 2);
    assert.equal(body.statuses.a.providerId, 'a');
    assert.equal(body.statuses.a.online, true);
    assert.equal(body.statuses.a.lastChecked, body.statuses.a.checkedAt);
    assert.equal(body.statuses.b.providerId, 'b');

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
