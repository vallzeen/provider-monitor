import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { EXCLUDED_PROVIDERS, type ProviderMeta } from '../../shared/types.js';

const providerMetaSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  active: z.boolean(),
  dashboardUrl: z.string(),
  tags: z.array(z.string()).optional(),
  manualCreditNote: z.string().optional(),
  manualLimitTotal: z.number().optional(),
  manualLimitUsed: z.number().optional(),
  currency: z.string().optional(),
  notes: z.string().optional(),
  creditUsed: z.number().optional(),
  creditLimit: z.number().optional(),
  creditRemaining: z.number().optional(),
  creditCurrency: z.string().optional(),
  creditResetAt: z.string().optional()
}).passthrough();

const metadataPath = resolve(process.cwd(), 'data', 'provider-meta.json');
const temporaryPath = `${metadataPath}.tmp`;
let writeQueue: Promise<void> = Promise.resolve();

async function readMetadata(): Promise<Record<string, ProviderMeta>> {
  let contents: string;

  try {
    contents = await readFile(metadataPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {};
    }

    throw error;
  }

  const parsed: unknown = JSON.parse(contents);
  const records = z.record(z.string(), providerMetaSchema).parse(parsed);

  for (const [id, meta] of Object.entries(records)) {
    if (id !== meta.id) {
      throw new Error(`Provider metadata key "${id}" does not match its id`);
    }
  }

  return records;
}

async function writeMetadata(metadata: Record<string, ProviderMeta>): Promise<void> {
  await mkdir(dirname(metadataPath), { recursive: true });

  try {
    await writeFile(temporaryPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, metadataPath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

function serializeWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation);
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function getAllMeta(): Promise<ProviderMeta[]> {
  const metadata = await readMetadata();
  return Object.values(metadata);
}

export async function getMetaById(id: string): Promise<ProviderMeta | undefined> {
  const metadata = await readMetadata();
  return metadata[id];
}

export function upsertMeta(meta: ProviderMeta): Promise<ProviderMeta> {
  const validatedMeta = providerMetaSchema.parse(meta);

  return serializeWrite(async () => {
    const metadata = await readMetadata();
    metadata[validatedMeta.id] = validatedMeta;
    await writeMetadata(metadata);
    return validatedMeta;
  });
}

export function deleteMeta(id: string): Promise<void> {
  return serializeWrite(async () => {
    const metadata = await readMetadata();
    delete metadata[id];
    await writeMetadata(metadata);
  });
}

export function isExcludedProvider(id: string): boolean {
  return EXCLUDED_PROVIDERS.some((providerId) => providerId === id);
}
