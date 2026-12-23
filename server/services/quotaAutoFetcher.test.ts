import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  fetchQuotaFromApis,
  inspectQuotaHeaders,
  type FetchLike
} from './quotaAutoFetcher.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

describe('inspectQuotaHeaders', () => {
  it('membaca header rate-limit token, request, dan saldo kredit dengan simbol mata uang', () => {
    const headers = new Headers({
      'x-ratelimit-remaining-requests': '45',
      'x-ratelimit-limit-requests': '60',
      'x-ratelimit-remaining-tokens': '120,000',
      'x-ratelimit-limit-tokens': '200,000',
      'x-balance': '$18.75'
    });

    const result = inspectQuotaHeaders(headers);
    assert.deepEqual(result.quota, {
      remainingRequests: 45,
      limitRequests: 60,
      remainingTokens: 120000,
      limitTokens: 200000
    });
    assert.equal(result.remainingCredits, 18.75);
    assert.equal(result.creditUnit, 'USD');
  });

  it('mengembalikan objek kosong jika tidak ada header kuota', () => {
    const result = inspectQuotaHeaders(new Headers({ 'content-type': 'application/json' }));
    assert.deepEqual(result, {});
  });
});

describe('fetchQuotaFromApis', () => {
  it('combines independent credit and token responses on the configured base path', async () => {
    const mockFetch: FetchLike = async (url, init) => {
      assert.equal(new URL(url).origin, 'https://relay.example.com');
      assert.equal(init.redirect, 'manual');
      if (url.endsWith('/tenant/v1/credits')) return jsonResponse({ remaining_credits: 7 });
      if (url.endsWith('/tenant/v1/limits')) {
        return jsonResponse({ limits: { remaining_tokens: 0, limit_tokens: 50000 } });
      }
      return jsonResponse({}, 404);
    };
    const result = await fetchQuotaFromApis('https://relay.example.com/tenant/v1', {}, mockFetch);
    assert.equal(result?.remainingCredits, 7);
    assert.deepEqual(result?.quota, { remainingTokens: 0, limitTokens: 50000 });
  });

  it('uses the documented OpenRouter per-key remainder if account credits are unavailable', async () => {
    const mockFetch: FetchLike = async (url) => url === 'https://openrouter.ai/api/v1/key'
      ? jsonResponse({ data: { limit: 10, limit_remaining: 2.5, usage: 123 } })
      : jsonResponse({}, 403);
    const result = await fetchQuotaFromApis('https://openrouter.ai/api/v1', {}, mockFetch);
    assert.deepEqual(result, { remainingCredits: 2.5, totalCredits: 10, creditUnit: 'USD' });
  });

  it('does not report a full balance from a limit with no usage or remaining field', async () => {
    const mockFetch: FetchLike = async () => jsonResponse({ data: { total_credits: 25 } });
    assert.equal(await fetchQuotaFromApis('https://relay.example.com/v1', {}, mockFetch), undefined);
  });
  it('membaca saldo OpenRouter dari /v1/credits', async () => {
    const mockFetch: FetchLike = async (url) => {
      if (url === 'https://openrouter.ai/v1/credits') {
        return jsonResponse({
          data: { total_credits: 25, total_usage: 6.25 }
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const result = await fetchQuotaFromApis(
      'https://openrouter.ai/api/v1',
      { Authorization: 'Bearer sk-test' },
      mockFetch
    );

    assert.ok(result);
    assert.equal(result.totalCredits, 25);
    assert.equal(result.usedCredits, 6.25);
    assert.equal(result.remainingCredits, 18.75);
    assert.equal(result.creditUnit, 'USD');
  });

  it('memprioritaskan totalBalance dibanding chargeBalance pada respons SiliconFlow', async () => {
    const mockFetch: FetchLike = async (url) => {
      if (url === 'https://api.siliconflow.cn/v1/user/info') {
        return jsonResponse({
          code: 20000,
          status: true,
          data: {
            balance: '14.00',
            chargeBalance: '0.00',
            totalBalance: '14.00'
          }
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const result = await fetchQuotaFromApis(
      'https://api.siliconflow.cn/v1',
      { Authorization: 'Bearer sk-sf' },
      mockFetch
    );

    assert.ok(result);
    assert.equal(result.remainingCredits, 14);
    assert.equal(result.creditUnit, 'CNY');
  });

  it('membaca balance_infos DeepSeek dari /user/balance', async () => {
    const mockFetch: FetchLike = async (url) => {
      if (url === 'https://api.deepseek.com/user/balance') {
        return jsonResponse({
          is_available: true,
          balance_infos: [
            {
              currency: 'CNY',
              total_balance: '32.50',
              granted_balance: '10.00',
              topped_up_balance: '22.50'
            }
          ]
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const result = await fetchQuotaFromApis(
      'https://api.deepseek.com/v1',
      { Authorization: 'Bearer sk-ds' },
      mockFetch
    );

    assert.ok(result);
    assert.equal(result.remainingCredits, 32.5);
    assert.equal(result.creditUnit, 'CNY');
  });

  it('mengonversi remain_quota dan used_quota One-API dari /api/status', async () => {
    const mockFetch: FetchLike = async (url) => {
      if (url === 'https://relay.example.com/api/status') {
        return jsonResponse({
          success: true,
          data: { remain_quota: 2500000, used_quota: 500000 }
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const result = await fetchQuotaFromApis(
      'https://relay.example.com/v1',
      { Authorization: 'Bearer sk-relay' },
      mockFetch
    );

    assert.ok(result);
    assert.equal(result.remainingCredits, 5);
    assert.equal(result.usedCredits, 1);
    assert.equal(result.totalCredits, 6);
    assert.equal(result.creditUnit, 'USD');
  });

  it('mengabaikan respons HTTP 200 dengan success: false dan mengembalikan undefined jika semua 404', async () => {
    const mockFetch: FetchLike = async (url) => {
      if (url.endsWith('/api/user/self')) {
        return jsonResponse({ success: false, message: 'unauthorized', data: { quota: 0 } });
      }
      return new Response('Not Found', { status: 404 });
    };

    const result = await fetchQuotaFromApis(
      'https://empty.example.com/v1',
      { Authorization: 'Bearer sk-none' },
      mockFetch
    );

    assert.equal(result, undefined);
  });
});
