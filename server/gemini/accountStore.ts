import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import type { GeminiAccountConfig } from '../../shared/types.js';

const geminiAccountSourceSchema = z
  .enum(['google-oauth', 'manual', 'antigravity-local', 'gemini-cli'])
  .transform((value): 'google-oauth' | 'manual' =>
    value === 'manual' ? 'manual' : 'google-oauth'
  );

const geminiAccountSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  email: z.string().optional(),
  source: geminiAccountSourceSchema,
  accessToken: z.string().default(''),
  refreshToken: z.string().default(''),
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
  expiryDate: z.number().optional(),
  projectId: z.string().optional()
});

let writeQueue: Promise<void> = Promise.resolve();

function getStorePath(): string {
  return (
    process.env.GEMINI_ACCOUNTS_PATH?.trim() ||
    resolve(process.cwd(), 'data', 'gemini-accounts.json')
  );
}

async function readAccountsMap(): Promise<Record<string, GeminiAccountConfig>> {
  const storePath = getStorePath();
  let contents: string;
  try {
    contents = await readFile(storePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {};
    }
    throw error;
  }

  if (!contents.trim()) return {};

  const parsed: unknown = JSON.parse(contents);
  if (Array.isArray(parsed)) {
    const result: Record<string, GeminiAccountConfig> = {};
    for (const item of parsed) {
      const valid = geminiAccountSchema.safeParse(item);
      if (valid.success) {
        result[valid.data.id] = valid.data;
      }
    }
    return result;
  }

  return z.record(z.string(), geminiAccountSchema).parse(parsed);
}

async function writeAccountsMap(accounts: Record<string, GeminiAccountConfig>): Promise<void> {
  const storePath = getStorePath();
  const temporaryPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  await mkdir(dirname(storePath), { recursive: true });

  try {
    await writeFile(temporaryPath, `${JSON.stringify(accounts, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, storePath);
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

function serializeWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation);
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

export function maskGeminiToken(token: string | undefined): string {
  if (!token) return 'Belum diatur';
  if (token.length <= 12) return '••••••••••••';
  return `${token.slice(0, 6)}••••••••${token.slice(-4)}`;
}

export async function getGeminiAccounts(): Promise<GeminiAccountConfig[]> {
  const map = await readAccountsMap();
  return Object.values(map);
}

export async function getGeminiAccountById(id: string): Promise<GeminiAccountConfig | undefined> {
  const map = await readAccountsMap();
  return map[id];
}

export async function upsertGeminiAccount(
  account: GeminiAccountConfig
): Promise<GeminiAccountConfig> {
  const validated = geminiAccountSchema.parse(account);
  return serializeWrite(async () => {
    const map = await readAccountsMap();
    map[validated.id] = validated;
    await writeAccountsMap(map);
    return validated;
  });
}

export async function deleteGeminiAccount(id: string): Promise<boolean> {
  return serializeWrite(async () => {
    const map = await readAccountsMap();
    if (!map[id]) return false;
    delete map[id];
    await writeAccountsMap(map);
    return true;
  });
}

export async function revealGeminiToken(id: string): Promise<string | null> {
  const account = await getGeminiAccountById(id);
  if (!account) return null;
  return account.accessToken || null;
}
