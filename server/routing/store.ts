import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { RoutingConfig, RoutingNode, RoutingSavePayload } from '../../shared/types.js';
import { readOpenCodeConfig, writeOpenCodeConfig } from '../sync/opencodeSync.js';

const ROUTING_PATH = resolve(process.cwd(), 'data', 'routing.json');
const TEMP_PATH = `${ROUTING_PATH}.tmp`;

type RoutingFileShape = RoutingConfig;

let writeQueue: Promise<void> = Promise.resolve();

const DEFAULT_TRIGGERS = [429, 503];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeNode(raw: unknown): RoutingNode | null {
  if (!isRecord(raw)) return null;
  const providerId = typeof raw.providerId === 'string' ? raw.providerId.trim() : '';
  const modelKey = typeof raw.modelKey === 'string' ? raw.modelKey.trim() : '';
  if (!providerId || !modelKey) return null;
  const providerName =
    typeof raw.providerName === 'string' && raw.providerName.trim()
      ? raw.providerName.trim()
      : providerId;
  return { providerId, providerName, modelKey };
}

function normalizeRouting(raw: unknown): RoutingConfig {
  if (!isRecord(raw)) {
    return { chain: [], triggerStatuses: DEFAULT_TRIGGERS };
  }
  const chain = Array.isArray(raw.chain)
    ? raw.chain.map(normalizeNode).filter((node): node is RoutingNode => node !== null)
    : [];
  const triggerStatuses = Array.isArray(raw.triggerStatuses)
    ? raw.triggerStatuses
        .map((value) => (typeof value === 'number' ? value : Number(value)))
        .filter((value) => Number.isFinite(value) && value >= 100 && value <= 599)
    : DEFAULT_TRIGGERS;
  return {
    chain,
    triggerStatuses: triggerStatuses.length > 0 ? Array.from(new Set(triggerStatuses)) : DEFAULT_TRIGGERS,
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
    ...(typeof raw.appliedDefault === 'string' ? { appliedDefault: raw.appliedDefault } : {})
  };
}

async function writeRouting(config: RoutingConfig): Promise<void> {
  await mkdir(dirname(ROUTING_PATH), { recursive: true });
  try {
    await writeFile(TEMP_PATH, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
    await rename(TEMP_PATH, ROUTING_PATH);
  } finally {
    await rm(TEMP_PATH, { force: true });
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

export async function readRouting(): Promise<RoutingConfig> {
  try {
    const content = await readFile(ROUTING_PATH, 'utf8');
    return normalizeRouting(JSON.parse(content));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('Gagal membaca routing.json:', error);
    }
    return { chain: [], triggerStatuses: DEFAULT_TRIGGERS };
  }
}

export function saveRouting(payload: RoutingSavePayload): Promise<RoutingConfig> {
  return serializeWrite(async () => {
    const previous = await readRouting();
    const config = normalizeRouting({
      chain: payload.chain,
      triggerStatuses: payload.triggerStatuses ?? previous.triggerStatuses,
      updatedAt: new Date().toISOString(),
      appliedDefault: previous.appliedDefault
    });
    await writeRouting(config);
    return config;
  });
}

export function applyRoutingDefault(node: RoutingNode): Promise<RoutingConfig> {
  return serializeWrite(async () => {
    const previous = await readRouting();
    const config: RoutingConfig = {
      ...previous,
      updatedAt: new Date().toISOString(),
      appliedDefault: `${node.providerId}/${node.modelKey}`
    };

    const openCodeConfig = readOpenCodeConfig();
    openCodeConfig.model = `${node.providerId}/${node.modelKey}`;
    writeOpenCodeConfig(openCodeConfig);

    await writeRouting(config);
    return config;
  });
}
