import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import fastify from 'fastify';
import {
  deleteGeminiAccount,
  getGeminiAccountById,
  getGeminiAccounts,
  revealGeminiToken,
  upsertGeminiAccount
} from './accountStore.js';
import {
  ANTIGRAVITY_API_CLIENT_HEADER,
  ANTIGRAVITY_DAILY_ORIGIN,
  ANTIGRAVITY_USER_AGENT,
  GEMINI_DAILY_FETCH_AVAILABLE_MODELS_URL,
  GEMINI_DAILY_LOAD_CODE_ASSIST_URL,
  GEMINI_DAILY_ONBOARD_USER_URL,
  GEMINI_DAILY_RETRIEVE_QUOTA_SUMMARY_URL,
  GEMINI_DAILY_RETRIEVE_QUOTA_URL,
  GEMINI_DAILY_STREAM_GENERATE_CONTENT_URL,
  GEMINI_LOAD_CODE_ASSIST_URL,
  GEMINI_OAUTH_TOKEN_URL,
  clearGeminiStatusCache,
  ensureFreshGeminiToken,
  fetchGeminiQuota,
  isValidCloudProjectId,
  testGeminiModel,
  type FetchLike
} from './geminiProbe.js';
import { registerGeminiRoutes } from './routes.js';
import { parseAgyUsage } from './agyUsage.js';

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'gemini-oauth-test-'));
const originalStorePath = process.env.GEMINI_ACCOUNTS_PATH;
process.env.GEMINI_ACCOUNTS_PATH = path.join(tempDir, 'gemini-accounts.json');

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });

describe('Antigravity CLI quota', () => {
  it('reads the official usage envelope and keeps separate Gemini pools separate', () => {
    const reset = '2026-12-20T10:00:00Z';
    const groups = parseAgyUsage({ command: { name: 'usage', data: { groups: [
      { name: 'Gemini Models', buckets: [
        { id: 'gemini-weekly', remaining_fraction: 0, reset_time: reset },
        { id: 'gemini-5h', remaining_fraction: 0.96 },
        { id: 'gemini-weekly', remaining_fraction: 0, disabled: true }
      ] },
      { name: 'Gemini 4 Argon', buckets: [{ id: 'argon-weekly', remaining_fraction: 0.74 }] },
      { name: 'Claude and GPT', buckets: [{ id: '3p-weekly', remaining_fraction: 1 }] }
    ] } } });
    assert.equal(groups.length, 2);
    assert.deepEqual(groups[0].weekly, { remainingFraction: 0, remainingPercent: 0, resetTime: reset });
    assert.equal(groups[0].fiveHour?.remainingPercent, 96);
    assert.equal(groups[1].weekly?.remainingPercent, 74);
    assert.equal(groups[1].fiveHour, undefined);
  });

  it('leaves remaining-amount quotas and unavailable percentages unset', () => {
    const groups = parseAgyUsage({ groups: [{ name: 'Gemini Models', buckets: [
      { id: 'gemini-weekly', remaining_fraction: null, remaining_amount: 100 },
      { id: 'gemini-5h', remaining_fraction: 1.1 }
    ] }] });
    assert.deepEqual(groups, []);
  });
});

const OAUTH_ENV_NAMES = [
  'ANTIGRAVITY_OAUTH_CLIENT_ID',
  'ANTIGRAVITY_OAUTH_CLIENT_SECRET',
  'GEMINI_OAUTH_CLIENT_ID',
  'GEMINI_OAUTH_CLIENT_SECRET'
] as const;
const originalOAuthEnv = OAUTH_ENV_NAMES.map((name) => [name, process.env[name]] as const);

beforeEach(async () => {
  for (const name of OAUTH_ENV_NAMES) delete process.env[name];
  process.env.GEMINI_OAUTH_CLIENT_ID = 'test-client-id';
  process.env.GEMINI_OAUTH_CLIENT_SECRET = 'test-client-secret';
  clearGeminiStatusCache();
  await rm(process.env.GEMINI_ACCOUNTS_PATH!, { force: true });
});

after(async () => {
  for (const [name, value] of originalOAuthEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  if (originalStorePath === undefined) delete process.env.GEMINI_ACCOUNTS_PATH;
  else process.env.GEMINI_ACCOUNTS_PATH = originalStorePath;
  await rm(tempDir, { recursive: true, force: true });
});

describe('accountStore', () => {
  it('menyimpan, membaca, reveal token, dan menghapus akun langsung dari data/gemini-accounts.json', async () => {
    assert.deepEqual(await getGeminiAccounts(), []);

    await upsertGeminiAccount({
      id: 'acc-oauth-1',
      label: 'Akun Google Pro',
      email: 'pro.user@gmail.com',
      source: 'google-oauth',
      accessToken: 'ya29.stored-access-token',
      refreshToken: '1//stored-refresh-token'
    });

    assert.equal((await getGeminiAccounts()).length, 1);
    assert.equal(await revealGeminiToken('acc-oauth-1'), 'ya29.stored-access-token');
    assert.equal(await deleteGeminiAccount('acc-oauth-1'), true);
    assert.equal((await getGeminiAccounts()).length, 0);
  });
});

describe('geminiProbe', () => {
  it('memberi error jelas saat kredensial OAuth belum diisi di environment', async () => {
    delete process.env.GEMINI_OAUTH_CLIENT_ID;
    delete process.env.GEMINI_OAUTH_CLIENT_SECRET;
    let fetchCalled = false;
    await assert.rejects(
      ensureFreshGeminiToken(
        { id: 'acc-no-env', label: 'Tanpa Env', source: 'google-oauth', accessToken: '', refreshToken: 'refresh' },
        async () => {
          fetchCalled = true;
          return jsonResponse({});
        }
      ),
      /GEMINI_OAUTH_CLIENT_ID dan GEMINI_OAUTH_CLIENT_SECRET/
    );
    assert.equal(fetchCalled, false);
  });

  it('auto-refresh token memakai OAuth client dari environment dan menyimpan ke store', async () => {
    const account = await upsertGeminiAccount({
      id: 'acc-refresh',
      label: 'Akun Refresh',
      source: 'google-oauth',
      accessToken: 'ya29.expired',
      refreshToken: '1//valid-refresh',
      expiryDate: Date.now() + 10_000
    });

    let tokenRequestBody = '';
    const fetchImpl: FetchLike = async (url, init) => {
      assert.equal(url, GEMINI_OAUTH_TOKEN_URL);
      tokenRequestBody = String(init.body ?? '');
      return jsonResponse({ access_token: 'ya29.fresh-token', expires_in: 3600 });
    };

    const refreshed = await ensureFreshGeminiToken(account, fetchImpl);
    assert.equal(refreshed.accessToken, 'ya29.fresh-token');
    assert.ok((refreshed.expiryDate ?? 0) > Date.now() + 3_000_000);
    assert.match(tokenRequestBody, /grant_type=refresh_token/);
    assert.match(tokenRequestBody, /client_id=test-client-id/);

    const persisted = await getGeminiAccountById('acc-refresh');
    assert.equal(persisted?.accessToken, 'ya29.fresh-token');
  });

  it('memprioritaskan daily-cloudcode-pa.sandbox.googleapis.com dengan header Antigravity dan ideType ANTIGRAVITY', async () => {
    assert.equal(isValidCloudProjectId('aicode-consumers'), false);
    assert.equal(isValidCloudProjectId('projects/my-ai-pro'), true);

    const account = await upsertGeminiAccount({
      id: 'acc-quota',
      label: 'Akun Kuota',
      source: 'google-oauth',
      accessToken: 'ya29.live-token',
      refreshToken: '1//refresh',
      expiryDate: Date.now() + 3_600_000
    });

    const calledUrls: string[] = [];
    let loadAssistBody: Record<string, unknown> = {};
    let loadAssistHeaders: Record<string, string> = {};

    const fetchImpl: FetchLike = async (url, init) => {
      calledUrls.push(url);
      const headers = (init.headers ?? {}) as Record<string, string>;
      if (url === GEMINI_DAILY_LOAD_CODE_ASSIST_URL) {
        loadAssistHeaders = headers;
        loadAssistBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse({
          cloudaicompanionProject: 'projects/my-ai-pro',
          currentTier: { id: 'g1-pro-tier', name: 'Google One AI Pro' }
        });
      }
      if (url === GEMINI_DAILY_RETRIEVE_QUOTA_URL) {
        return jsonResponse({
          buckets: [
            {
              modelId: 'gemini-3.1-pro',
              remainingFraction: 0.54,
              resetTime: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
            },
            {
              modelId: 'gemini-3.1-pro',
              remainingFraction: 0.93,
              windowType: 'QUOTA_WINDOW_WEEKLY',
              resetTime: new Date(Date.now() + 30 * 60 * 1000).toISOString()
            }
          ]
        });
      }
      if (url === GEMINI_DAILY_FETCH_AVAILABLE_MODELS_URL) {
        return jsonResponse({
          models: {
            'gemini-4-neon': { displayName: 'Gemini 4 Neon' },
            'gemini-4-carbon': { displayName: 'Gemini 4 Carbon' },
            'gemini-4-hydrogen-sonar': { displayName: 'Gemini 4 Hydrogen Sonar' },
            'claude-opus-5-5-high': { displayName: 'Claude Opus 5.5 (High)' }
          }
        });
      }
      if (url === GEMINI_DAILY_RETRIEVE_QUOTA_SUMMARY_URL) {
        return jsonResponse({
          quotaGroups: [
            {
              groupId: '1p',
              quotaBuckets: [{ period: 'P1W', remainingPercent: 74, resetAt: '2026-12-14T15:57:29Z' }]
            },
            {
              displayName: 'Gemini Models',
              buckets: [
                { bucketId: '1p-weekly' },
                { bucketId: '1p-5h', remainingFraction: 0.54 }
              ]
            },
            {
              displayName: 'Claude and GPT models',
              buckets: [
                {
                  bucketId: '3p-weekly',
                  displayName: 'Weekly Limit Remaining',
                  window: 'weekly',
                  remainingFraction: 0.178,
                  resetTime: '2026-12-14T15:57:29Z'
                },
                {
                  bucketId: '3p-5h',
                  displayName: 'Five Hour Limit Remaining',
                  window: '5h',
                  remainingFraction: 0.9997,
                  resetTime: '2026-12-08T22:29:48Z'
                }
              ]
            }
          ]
        });
      }
      return jsonResponse({}, 404);
    };

    const first = await fetchGeminiQuota(account, { fetchImpl });
    assert.equal(first.online, true);
    assert.equal(first.tierLabel, 'Google One AI Pro');
    // Kedua jendela (5h & weekly) untuk model yang sama harus dipertahankan
    assert.equal(first.buckets.length, 2);
    assert.equal(first.buckets.find((b) => b.windowType === '5h')?.remainingPercent, 54);
    assert.equal(first.buckets.find((b) => b.windowType === 'weekly')?.remainingPercent, 93);
    assert.equal(first.quotaSummary?.claudeGpt?.weekly?.remainingPercent, 18);
    assert.equal(first.quotaSummary?.claudeGpt?.fiveHour?.remainingPercent, 100);
    assert.equal(first.quotaSummary?.gemini?.fiveHour?.remainingPercent, 54);
    assert.equal(first.quotaSummary?.gemini?.weekly?.remainingPercent, 74);
    assert.equal(first.quotaSummary?.gemini?.weekly?.resetTime, '2026-12-14T15:57:29Z');
    const modelKeys = (first.availableModels ?? []).map((m) => m.key);
    assert.ok(modelKeys.includes('gemini-4-neon'));
    assert.ok(modelKeys.includes('gemini-4-carbon'));
    assert.ok(modelKeys.includes('gemini-4-hydrogen-sonar'));
    assert.ok(modelKeys.includes('claude-opus-5-5-high'));
    assert.deepEqual(calledUrls, [
      GEMINI_DAILY_LOAD_CODE_ASSIST_URL,
      GEMINI_DAILY_RETRIEVE_QUOTA_URL,
      GEMINI_DAILY_RETRIEVE_QUOTA_SUMMARY_URL,
      GEMINI_DAILY_FETCH_AVAILABLE_MODELS_URL
    ]);
    assert.equal((loadAssistBody.metadata as Record<string, unknown>).ideType, 'ANTIGRAVITY');
    assert.equal(loadAssistHeaders['User-Agent'], ANTIGRAVITY_USER_AGENT);
    assert.notEqual(ANTIGRAVITY_USER_AGENT, 'antigravity/1.15.0');
    assert.match(ANTIGRAVITY_USER_AGENT, /^antigravity\/\d+\.\d+\.\d+/);
    assert.equal(loadAssistHeaders['X-Goog-Api-Client'], 'google-api-nodejs-client/9.15.1');
    assert.equal(ANTIGRAVITY_API_CLIENT_HEADER, 'google-api-nodejs-client/9.15.1');
  });

  it('mengabaikan aicode-consumers, melakukan polling LRO onboardUser pada daily sandbox hingga done: true, lalu menyimpan projectId asli', async () => {
    const account = await upsertGeminiAccount({
      id: 'acc-onboard',
      label: 'Akun Onboard Pro',
      source: 'google-oauth',
      accessToken: 'ya29.onboard-token',
      refreshToken: '1//refresh',
      expiryDate: Date.now() + 3_600_000,
      projectId: 'aicode-consumers'
    });

    const calledUrls: string[] = [];
    let onboardBody: Record<string, unknown> = {};
    let quotaBody: Record<string, unknown> = {};
    let quotaHeaders: Record<string, string> = {};
    let pollAttempts = 0;

    const fetchImpl: FetchLike = async (url, init) => {
      calledUrls.push(url);
      if (url === GEMINI_DAILY_LOAD_CODE_ASSIST_URL) {
        return jsonResponse({
          cloudaicompanionProject: 'aicode-consumers',
          allowedTiers: [{ id: 'g1-pro-tier', isDefault: true, name: 'Google One AI Pro' }]
        });
      }
      if (url === GEMINI_LOAD_CODE_ASSIST_URL) {
        return jsonResponse({ cloudaicompanionProject: 'aicode-consumers' });
      }
      if (url === GEMINI_DAILY_ONBOARD_USER_URL) {
        onboardBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse({
          name: 'operations/onboard-op-42',
          done: false
        });
      }
      if (url === `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal/operations/onboard-op-42`) {
        assert.equal(init.method, 'GET');
        pollAttempts += 1;
        if (pollAttempts === 1) {
          return jsonResponse({ name: 'operations/onboard-op-42', done: false });
        }
        return jsonResponse({
          name: 'operations/onboard-op-42',
          done: true,
          response: {
            cloudaicompanionProject: { id: 'projects/real-pro-999' }
          }
        });
      }
      if (url === GEMINI_DAILY_RETRIEVE_QUOTA_URL) {
        quotaHeaders = (init.headers ?? {}) as Record<string, string>;
        quotaBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return jsonResponse({
          buckets: [
            { modelId: 'gemini-3.1-pro', remainingFraction: 0.4, resetTime: '2026-12-09T02:00:00Z' },
            { modelId: 'claude-sonnet-4-5', remainingFraction: 0.25, resetTime: '2026-12-09T02:00:00Z' }
          ]
        });
      }
      if (url === GEMINI_DAILY_RETRIEVE_QUOTA_SUMMARY_URL) {
        return jsonResponse({ groups: [] });
      }
      if (url === GEMINI_DAILY_FETCH_AVAILABLE_MODELS_URL) {
        return jsonResponse({ models: {} });
      }
      return jsonResponse({}, 404);
    };

    const status = await fetchGeminiQuota(account, { fetchImpl, pollIntervalMs: 0 });
    assert.equal(status.online, true);
    assert.equal(pollAttempts, 2);
    assert.deepEqual(calledUrls, [
      GEMINI_DAILY_LOAD_CODE_ASSIST_URL,
      GEMINI_LOAD_CODE_ASSIST_URL,
      GEMINI_DAILY_ONBOARD_USER_URL,
      `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal/operations/onboard-op-42`,
      `${ANTIGRAVITY_DAILY_ORIGIN}/v1internal/operations/onboard-op-42`,
      GEMINI_DAILY_RETRIEVE_QUOTA_URL,
      GEMINI_DAILY_RETRIEVE_QUOTA_SUMMARY_URL,
      GEMINI_DAILY_FETCH_AVAILABLE_MODELS_URL
    ]);
    assert.equal(onboardBody.tierId, 'g1-pro-tier');
    assert.equal((onboardBody.metadata as Record<string, unknown>).ideType, 'ANTIGRAVITY');
    assert.equal(quotaBody.project, 'projects/real-pro-999');
    assert.equal(quotaHeaders['User-Agent'], ANTIGRAVITY_USER_AGENT);
    assert.equal(quotaHeaders['X-Goog-Api-Client'], 'google-api-nodejs-client/9.15.1');
    assert.equal(status.buckets.length, 2);

    const persisted = await getGeminiAccountById('acc-onboard');
    assert.equal(persisted?.projectId, 'projects/real-pro-999');
  });

  it('menguji pesan model melalui daily :streamGenerateContent?alt=sse dengan requestId & sessionId serta detail error 429', async () => {
    await upsertGeminiAccount({
      id: 'acc-test-model',
      label: 'Akun Tes Model',
      source: 'google-oauth',
      accessToken: 'ya29.valid',
      refreshToken: '1//refresh',
      expiryDate: Date.now() + 3_600_000,
      projectId: 'projects/demo'
    });

    let sentPayload: Record<string, unknown> = {};
    const sseFetchImpl: FetchLike = async (url, init) => {
      assert.equal(url, GEMINI_DAILY_STREAM_GENERATE_CONTENT_URL);
      sentPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
      const sseBody = [
        `data: ${JSON.stringify({ response: { candidates: [{ content: { parts: [{ text: '2' }] } }] } })}`,
        '',
        'data: [DONE]',
        ''
      ].join('\n');
      return new Response(sseBody, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' }
      });
    };

    const result = await testGeminiModel(
      'acc-test-model',
      'gemini-3.1-pro',
      '1 + 1 = ...... ? jawab hanya dengan angka',
      sseFetchImpl
    );
    assert.equal(result.success, true);
    assert.equal(result.replyText, '2');
    assert.equal(sentPayload.project, 'projects/demo');
    assert.equal(sentPayload.userAgent, 'antigravity');
    assert.equal(sentPayload.requestType, 'agent');
    assert.equal(typeof sentPayload.requestId, 'string');
    assert.equal(typeof (sentPayload.request as Record<string, unknown>).sessionId, 'string');

    // Simulasi error 429 dengan retryDelay & reason dari Google
    const rateLimitedFetch: FetchLike = async () =>
      jsonResponse(
        {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: 'Quota exceeded for model gemini-3.1-pro.',
            details: [
              { reason: 'QUOTA_EXHAUSTED', metadata: { quotaResetDelay: '45s' } },
              { retryDelay: '45s' }
            ]
          }
        },
        429
      );

    const errResult = await testGeminiModel(
      'acc-test-model',
      'gemini-3.1-pro',
      '1 + 1 = ?',
      rateLimitedFetch
    );
    assert.equal(errResult.success, false);
    assert.equal(errResult.statusCode, 429);
    assert.match(errResult.errorMessage ?? '', /RESOURCE_EXHAUSTED/);
    assert.match(errResult.errorMessage ?? '', /QUOTA_EXHAUSTED/);
    assert.match(errResult.errorMessage ?? '', /retryDelay: 45s/);
  });
});

describe('direct Google OAuth routes', () => {
  it('menjalankan start -> callback otomatis /oauth2callback -> status polling success', async () => {
    const fetchImpl: FetchLike = async (url, init) => {
      if (url === GEMINI_OAUTH_TOKEN_URL) {
        const bodyText = String(init.body ?? '');
        assert.match(bodyText, /grant_type=authorization_code/);
        assert.match(bodyText, /code=google-auth-code-123/);
        return jsonResponse({
          access_token: 'ya29.oauth-callback-access-token',
          refresh_token: '1//oauth-callback-refresh-token',
          expires_in: 3600
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
        return jsonResponse({ email: 'direct.oauth@gmail.com' });
      }
      return jsonResponse({}, 404);
    };

    const app = fastify();
    await registerGeminiRoutes(app, { fetchImpl, callbackPort: 0 });

    try {
      const startRes = await app.inject({
        method: 'POST',
        url: '/api/gemini/oauth/start',
        payload: { label: 'Akun Login Langsung' }
      });
      assert.equal(startRes.statusCode, 200);
      const { authUrl, state, redirectUri } = startRes.json() as {
        authUrl: string;
        state: string;
        redirectUri: string;
      };

      const parsedAuthUrl = new URL(authUrl);
      assert.equal(parsedAuthUrl.origin, 'https://accounts.google.com');
      assert.equal(parsedAuthUrl.searchParams.get('response_type'), 'code');
      assert.equal(parsedAuthUrl.searchParams.get('access_type'), 'offline');
      assert.equal(parsedAuthUrl.searchParams.get('prompt'), 'consent');
      assert.equal(parsedAuthUrl.searchParams.get('state'), state);
      assert.equal(parsedAuthUrl.searchParams.get('redirect_uri'), redirectUri);
      assert.match(parsedAuthUrl.searchParams.get('scope') ?? '', /cloud-platform/);
      assert.match(parsedAuthUrl.searchParams.get('scope') ?? '', /userinfo\.email/);

      // Status awal pending
      const pendingRes = await app.inject({
        method: 'GET',
        url: `/api/gemini/oauth/status/${state}`
      });
      assert.equal(pendingRes.json().status, 'pending');

      // Simulasikan redirect browser Google ke listener sementara /oauth2callback
      const callbackUrl = new URL(redirectUri);
      callbackUrl.hostname = '127.0.0.1';
      callbackUrl.searchParams.set('code', 'google-auth-code-123');
      callbackUrl.searchParams.set('state', state);

      const cbRes = await fetch(callbackUrl.toString());
      assert.equal(cbRes.status, 200);
      const html = await cbRes.text();
      assert.match(html, /Login berhasil! Jendela ini akan tertutup otomatis/);
      assert.match(html, /window\.close\(\)/);

      // Status berubah menjadi success dengan akun tersimpan
      const successRes = await app.inject({
        method: 'GET',
        url: `/api/gemini/oauth/status/${state}`
      });
      const statusBody = successRes.json();
      assert.equal(statusBody.status, 'success');
      assert.equal(statusBody.account.label, 'Akun Login Langsung');
      assert.equal(statusBody.account.email, 'direct.oauth@gmail.com');
      assert.equal(statusBody.account.source, 'google-oauth');
      assert.equal(statusBody.account.hasRefreshToken, true);
    } finally {
      await app.close();
    }
  });

  it('mendukung fallback manual POST /api/gemini/oauth/exchange dan input token manual', async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url === GEMINI_OAUTH_TOKEN_URL) {
        return jsonResponse({
          access_token: 'ya29.vps-fallback-token',
          refresh_token: '1//vps-fallback-refresh',
          expires_in: 3600
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v2/userinfo') {
        return jsonResponse({ email: 'vps.user@gmail.com' });
      }
      return jsonResponse({}, 404);
    };

    const app = fastify();
    await registerGeminiRoutes(app, { fetchImpl, callbackPort: 0 });

    try {
      const exchangeRes = await app.inject({
        method: 'POST',
        url: '/api/gemini/oauth/exchange',
        payload: {
          callbackUrlOrCode:
            'http://localhost:8085/oauth2callback?state=abc&code=manual-vps-code-999'
        }
      });
      assert.equal(exchangeRes.statusCode, 201);
      const oauthAccount = exchangeRes.json().account;
      assert.equal(oauthAccount.email, 'vps.user@gmail.com');
      assert.equal(oauthAccount.label, 'vps.user@gmail.com');
      assert.equal(oauthAccount.source, 'google-oauth');

      const manualRes = await app.inject({
        method: 'POST',
        url: '/api/gemini/accounts',
        payload: {
          label: 'Akun Token Manual',
          refreshToken: '1//manual-only-refresh'
        }
      });
      assert.equal(manualRes.statusCode, 201);
      const manualAccount = manualRes.json().account;
      assert.equal(manualAccount.source, 'manual');
      assert.equal(manualAccount.hasRefreshToken, true);

      const listRes = await app.inject({ method: 'GET', url: '/api/gemini/accounts' });
      assert.equal(listRes.statusCode, 200);
      assert.equal(listRes.json().accounts.length, 2);
    } finally {
      await app.close();
    }
  });
});
