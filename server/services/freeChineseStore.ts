import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import type { FreeChineseProviderList } from '../../shared/types.js';

/**
 * Penyimpanan daftar kurasi "Free Chinese Provider".
 *
 * Hanya ID provider yang disimpan; detail provider tetap dibaca dari
 * `opencode.json` sehingga kartu di halaman kurasi selalu sinkron dengan
 * halaman OpenCode Providers.
 */

const listSchema = z.object({
  providerIds: z.array(z.string().min(1)),
  updatedAt: z.string().optional()
});

const listPath = resolve(process.cwd(), 'data', 'free-chinese-providers.json');
const temporaryPath = `${listPath}.tmp`;
let writeQueue: Promise<void> = Promise.resolve();

function dedupe(ids: string[]): string[] {
  return Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
}

async function readList(): Promise<FreeChineseProviderList> {
  let contents: string;

  try {
    contents = await readFile(listPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { providerIds: [] };
    }

    throw error;
  }

  const parsed: unknown = JSON.parse(contents);
  const record = listSchema.parse(parsed);

  return { providerIds: dedupe(record.providerIds), updatedAt: record.updatedAt };
}

async function writeList(list: FreeChineseProviderList): Promise<void> {
  await mkdir(dirname(listPath), { recursive: true });

  try {
    await writeFile(temporaryPath, `${JSON.stringify(list, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, listPath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

function serializeWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation);
  writeQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

export async function getFreeChineseProviders(): Promise<FreeChineseProviderList> {
  return readList();
}

export function saveFreeChineseProviders(
  providerIds: string[]
): Promise<FreeChineseProviderList> {
  const list: FreeChineseProviderList = {
    providerIds: dedupe(providerIds),
    updatedAt: new Date().toISOString()
  };

  return serializeWrite(async () => {
    await writeList(list);
    return list;
  });
}
