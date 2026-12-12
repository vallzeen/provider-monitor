import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  DEFAULT_OPENCODE_V2_PACKAGE,
  deleteProvider,
  getProvidersForDashboard,
  migrateProviderToV2,
  normalizeOpenCodePackage,
  resolveApiKey,
  revealApiKey,
  upsertProvider
} from './opencodeSync.js';

const originalConfigDir = process.env.OPENCODE_CONFIG_DIR;
const processEnvName = `OPENCODE_SYNC_TEST_${Date.now()}_KEY`;
const originalProcessEnv = process.env[processEnvName];
const configDir = mkdtempSync(join(tmpdir(), 'opencode-sync-test-'));

after(() => {
  if (originalConfigDir === undefined) {
    delete process.env.OPENCODE_CONFIG_DIR;
  } else {
    process.env.OPENCODE_CONFIG_DIR = originalConfigDir;
  }

  if (originalProcessEnv === undefined) {
    delete process.env[processEnvName];
  } else {
    process.env[processEnvName] = originalProcessEnv;
  }

  rmSync(configDir, { recursive: true, force: true });
});

test('resolves {env:NAME} using the env file before process.env', () => {
  process.env[processEnvName] = 'from-process';
  assert.equal(resolveApiKey(`{env:${processEnvName}}`, { [processEnvName]: 'from-file' }), 'from-file');
  assert.equal(resolveApiKey(`{env:${processEnvName}}`, {}), 'from-process');
  assert.equal(resolveApiKey('{env:MISSING_OPENCODE_SYNC_KEY}', {}), '');
  assert.equal(resolveApiKey('literal-api-key', {}), 'literal-api-key');
});

test('returns provider baseURL fallbacks, masked keys, and resolved reveal keys', () => {
  process.env.OPENCODE_CONFIG_DIR = configDir;
  writeFileSync(join(configDir, '.env'), 'SYNC_FILE_KEY=key-from-env-file\n', 'utf-8');
  writeFileSync(
    join(configDir, 'opencode.json'),
    JSON.stringify({
      providers: {
        settings: {
          settings: { baseURL: 'https://settings.example', apiKey: '{env:SYNC_FILE_KEY}' },
          options: { baseURL: 'https://options.example' },
          baseURL: 'https://root.example'
        },
        options: {
          options: { baseURL: 'https://options.example', apiKey: 'key-from-options' },
          baseURL: 'https://root.example'
        },
        root: {
          baseURL: 'https://root.example',
          apiKey: `{env:${processEnvName}}`
        }
      }
    }),
    'utf-8'
  );
  process.env[processEnvName] = 'key-from-process-env';

  const providers = getProvidersForDashboard();
  assert.equal(providers.find((provider) => provider.id === 'settings')?.baseURL, 'https://settings.example');
  assert.equal(providers.find((provider) => provider.id === 'options')?.baseURL, 'https://options.example');
  assert.equal(providers.find((provider) => provider.id === 'root')?.baseURL, 'https://root.example');
  assert.equal(providers.find((provider) => provider.id === 'settings')?.hasApiKey, true);
  assert.equal(providers.find((provider) => provider.id === 'settings')?.maskedApiKey, 'key-********file');
  assert.equal(revealApiKey('settings'), 'key-from-env-file');
  assert.equal(revealApiKey('root'), 'key-from-process-env');
});

test('upsertProvider writes only {env:VAR_NAME} to opencode.json and stores raw secret in .env', async () => {
  process.env.OPENCODE_CONFIG_DIR = configDir;
  const providerId = `env-only-provider-${Date.now()}`;
  const customEnvVar = `CUSTOM_ENV_ONLY_${Date.now()}_KEY`;
  const rawSecret = 'sk-super-secret-value-9999';

  writeFileSync(join(configDir, 'opencode.json'), JSON.stringify({ providers: {} }), 'utf-8');
  writeFileSync(join(configDir, '.env'), '', 'utf-8');

  try {
    await upsertProvider({
      id: providerId,
      config: {
        name: 'Env Only Provider',
        env: [customEnvVar],
        baseURL: 'https://api.example.com/v1',
        apiKey: rawSecret,
        settings: {
          baseURL: 'https://api.example.com/v1',
          apiKey: rawSecret
        },
        models: { 'gpt-4o': { name: 'GPT-4o', id: 'gpt-4o' } }
      }
    });

    const rawConfigText = readFileSync(join(configDir, 'opencode.json'), 'utf-8');
    const savedConfig = JSON.parse(rawConfigText) as {
      providers: Record<string, { apiKey?: string; env?: string[]; settings?: { apiKey?: string } }>;
    };
    const savedProvider = savedConfig.providers[providerId];
    const envContent = readFileSync(join(configDir, '.env'), 'utf-8');

    assert.equal(rawConfigText.includes(rawSecret), false);
    assert.equal(savedProvider.apiKey, undefined);
    assert.equal(savedProvider.settings?.apiKey, `{env:${customEnvVar}}`);
    assert.deepEqual(savedProvider.env, [customEnvVar]);
    assert.ok(envContent.includes(`${customEnvVar}=${rawSecret}`));
    assert.equal(revealApiKey(providerId), rawSecret);

    const dashboardItem = getProvidersForDashboard().find((item) => item.id === providerId);
    assert.equal(dashboardItem?.envVarName, customEnvVar);
    assert.equal(dashboardItem?.hasApiKey, true);
  } finally {
    await deleteProvider(providerId);
    delete process.env[customEnvVar];
  }
});

test('upsertProvider migrates existing raw apiKey in opencode.json to .env on edit', async () => {
  process.env.OPENCODE_CONFIG_DIR = configDir;
  const providerId = `legacy-raw-${Date.now()}`;
  const expectedEnvVar = `${providerId.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;
  const legacySecret = 'sk-legacy-plaintext-1234';

  writeFileSync(
    join(configDir, 'opencode.json'),
    JSON.stringify({
      providers: {
        [providerId]: {
          name: 'Legacy Raw',
          apiKey: legacySecret,
          settings: {
            baseURL: 'https://legacy.example.com/v1',
            apiKey: legacySecret
          }
        }
      }
    }),
    'utf-8'
  );
  writeFileSync(join(configDir, '.env'), '', 'utf-8');

  try {
    await upsertProvider({
      id: providerId,
      config: {
        name: 'Legacy Raw Updated',
        settings: {
          baseURL: 'https://legacy.example.com/v1'
        }
      }
    });

    const rawConfigText = readFileSync(join(configDir, 'opencode.json'), 'utf-8');
    const savedConfig = JSON.parse(rawConfigText) as {
      providers: Record<string, { apiKey?: string; env?: string[]; settings?: { apiKey?: string } }>;
    };
    const envContent = readFileSync(join(configDir, '.env'), 'utf-8');

    assert.equal(rawConfigText.includes(legacySecret), false);
    assert.equal(savedConfig.providers[providerId].apiKey, undefined);
    assert.equal(savedConfig.providers[providerId].settings?.apiKey, `{env:${expectedEnvVar}}`);
    assert.deepEqual(savedConfig.providers[providerId].env, [expectedEnvVar]);
    assert.ok(envContent.includes(`${expectedEnvVar}=${legacySecret}`));
    assert.equal(revealApiKey(providerId), legacySecret);
  } finally {
    await deleteProvider(providerId);
    delete process.env[expectedEnvVar];
  }
});

test('upsertProvider writes OpenCode V2 package (aisdk:...) and modelID without legacy npm/id', async () => {
  process.env.OPENCODE_CONFIG_DIR = configDir;
  const providerId = `v2-format-${Date.now()}`;

  assert.equal(normalizeOpenCodePackage(undefined, undefined), DEFAULT_OPENCODE_V2_PACKAGE);
  assert.equal(
    normalizeOpenCodePackage(undefined, '@ai-sdk/openai-compatible'),
    'aisdk:@ai-sdk/openai-compatible'
  );
  assert.equal(normalizeOpenCodePackage('@ai-sdk/anthropic'), 'aisdk:@ai-sdk/anthropic');
  assert.equal(normalizeOpenCodePackage('aisdk:@ai-sdk/google'), 'aisdk:@ai-sdk/google');
  assert.equal(normalizeOpenCodePackage('custom:adapter'), 'custom:adapter');

  writeFileSync(join(configDir, 'opencode.json'), JSON.stringify({ providers: {} }), 'utf-8');
  writeFileSync(join(configDir, '.env'), '', 'utf-8');

  try {
    await upsertProvider({
      id: providerId,
      config: {
        name: 'V2 Provider',
        npm: '@ai-sdk/openai-compatible',
        settings: { baseURL: 'https://api.v2.example.com/v1' },
        models: {
          'claude-sonnet': {
            name: 'Claude Sonnet',
            id: 'anthropic/claude-sonnet-4.5',
            limit: { context: 200000, output: 8192 }
          }
        }
      }
    });

    const saved = JSON.parse(readFileSync(join(configDir, 'opencode.json'), 'utf-8')) as {
      providers: Record<
        string,
        {
          package?: string;
          npm?: string;
          models?: Record<string, { id?: string; modelID?: string; name?: string; limit?: { context?: number; output?: number } }>;
        }
      >;
    };

    const entry = saved.providers[providerId];
    assert.equal(entry.package, 'aisdk:@ai-sdk/openai-compatible');
    assert.equal(entry.npm, undefined);
    assert.equal(entry.models?.['claude-sonnet']?.modelID, 'anthropic/claude-sonnet-4.5');
    assert.equal(entry.models?.['claude-sonnet']?.id, undefined);
    assert.deepEqual(entry.models?.['claude-sonnet']?.limit, { context: 200000, output: 8192 });

    const dashboardItem = getProvidersForDashboard().find((item) => item.id === providerId);
    assert.equal(dashboardItem?.package, 'aisdk:@ai-sdk/openai-compatible');
    assert.equal(dashboardItem?.needsV2Migration, false);
  } finally {
    await deleteProvider(providerId);
  }
});

test('getProvidersForDashboard detects legacy entries and migrateProviderToV2 upgrades them to V2', async () => {
  process.env.OPENCODE_CONFIG_DIR = configDir;
  const legacyId = `legacy-v1-${Date.now()}`;

  writeFileSync(
    join(configDir, 'opencode.json'),
    JSON.stringify({
      providers: {
        [legacyId]: {
          name: 'Legacy Relay',
          npm: '@ai-sdk/openai-compatible',
          settings: {
            baseURL: 'https://legacy-relay.example.com/v1',
            apiKey: '{env:LEGACY_RELAY_KEY}'
          },
          models: {
            'gpt-4o-mini': {
              id: 'openai/gpt-4o-mini',
              name: 'GPT-4o Mini'
            }
          }
        }
      }
    }),
    'utf-8'
  );
  writeFileSync(join(configDir, '.env'), 'LEGACY_RELAY_KEY=sk-test-v2-migrate\n', 'utf-8');

  try {
    const before = getProvidersForDashboard().find((item) => item.id === legacyId);
    assert.equal(before?.needsV2Migration, true);
    assert.equal(before?.package, '@ai-sdk/openai-compatible');

    const migrated = await migrateProviderToV2(legacyId);
    assert.ok(migrated);
    assert.equal(migrated.needsV2Migration, false);
    assert.equal(migrated.package, 'aisdk:@ai-sdk/openai-compatible');

    const saved = JSON.parse(readFileSync(join(configDir, 'opencode.json'), 'utf-8')) as {
      providers: Record<
        string,
        {
          package?: string;
          npm?: string;
          models?: Record<string, { id?: string; modelID?: string }>;
        }
      >;
    };
    assert.equal(saved.providers[legacyId].package, 'aisdk:@ai-sdk/openai-compatible');
    assert.equal(saved.providers[legacyId].npm, undefined);
    assert.equal(saved.providers[legacyId].models?.['gpt-4o-mini']?.modelID, 'openai/gpt-4o-mini');
    assert.equal(saved.providers[legacyId].models?.['gpt-4o-mini']?.id, undefined);
  } finally {
    await deleteProvider(legacyId);
  }
});
