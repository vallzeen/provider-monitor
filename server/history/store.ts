import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type {
  HealthLogEntry,
  HealthLogKind,
  HealthLogSource,
  HealthLogStatus
} from '../../shared/types.js';

function getHistoryPath(): string {
  return (
    process.env.HEALTH_HISTORY_PATH?.trim() ||
    resolve(process.cwd(), 'data', 'health-history.json')
  );
}

export const MAX_HISTORY_ENTRIES = 5000;

let cache: HealthLogEntry[] | null = null;
let writeQueue: Promise<void> = Promise.resolve();

interface HistoryFileShape {
  entries: HealthLogEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeEntry(raw: unknown): HealthLogEntry | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : randomUUID();
  const timestamp =
    typeof raw.timestamp === 'string' && !Number.isNaN(Date.parse(raw.timestamp))
      ? raw.timestamp
      : new Date().toISOString();
  const providerId = typeof raw.providerId === 'string' ? raw.providerId : '';
  if (!providerId) return null;
  const status = (typeof raw.status === 'string' ? raw.status : 'unknown') as HealthLogStatus;
  const source = (raw.source === 'gemini' ? 'gemini' : 'opencode') as HealthLogSource;
  const kind = (raw.kind === 'model-test' ? 'model-test' : 'health-check') as HealthLogKind;
  return {
    id,
    timestamp,
    providerId,
    providerName:
      typeof raw.providerName === 'string' && raw.providerName ? raw.providerName : providerId,
    source,
    kind,
    ...(typeof raw.modelId === 'string' && raw.modelId ? { modelId: raw.modelId } : {}),
    ...(typeof raw.latencyMs === 'number' && Number.isFinite(raw.latencyMs)
      ? { latencyMs: Math.max(0, Math.round(raw.latencyMs)) }
      : {}),
    status,
    ...(typeof raw.httpStatus === 'number' ? { httpStatus: raw.httpStatus } : {}),
    ...(typeof raw.message === 'string' && raw.message ? { message: raw.message } : {})
  };
}

async function loadHistory(): Promise<HealthLogEntry[]> {
  if (cache) return cache;
  const historyPath = getHistoryPath();
  try {
    const content = await readFile(historyPath, 'utf8');
    const parsed: unknown = JSON.parse(content);
    const rawEntries = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && Array.isArray(parsed.entries)
        ? parsed.entries
        : [];
    cache = rawEntries
      .map(normalizeEntry)
      .filter((entry): entry is HealthLogEntry => entry !== null)
      .slice(-MAX_HISTORY_ENTRIES);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      // File rusak tidak boleh mematikan server; mulai dari riwayat kosong.
      console.error('Gagal membaca health-history.json:', error);
    }
    cache = [];
  }
  return cache;
}

async function writeHistory(entries: HealthLogEntry[]): Promise<void> {
  const historyPath = getHistoryPath();
  const tempPath = `${historyPath}.tmp`;
  await mkdir(dirname(historyPath), { recursive: true });
  const payload: HistoryFileShape = { entries };
  try {
    await writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    await rename(tempPath, historyPath);
  } finally {
    await rm(tempPath, { force: true });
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

export interface RecordHealthLogInput {
  providerId: string;
  providerName: string;
  source: HealthLogSource;
  kind: HealthLogKind;
  modelId?: string;
  latencyMs?: number;
  status: HealthLogStatus;
  httpStatus?: number;
  message?: string;
  timestamp?: string;
}

export function recordHealthLog(input: RecordHealthLogInput): Promise<HealthLogEntry> {
  return serializeWrite(async () => {
    const entries = await loadHistory();
    const entry: HealthLogEntry = {
      id: randomUUID(),
      timestamp: input.timestamp ?? new Date().toISOString(),
      providerId: input.providerId,
      providerName: input.providerName,
      source: input.source,
      kind: input.kind,
      status: input.status,
      ...(input.modelId ? { modelId: input.modelId } : {}),
      ...(typeof input.latencyMs === 'number'
        ? { latencyMs: Math.max(0, Math.round(input.latencyMs)) }
        : {}),
      ...(typeof input.httpStatus === 'number' ? { httpStatus: input.httpStatus } : {}),
      ...(input.message ? { message: input.message } : {})
    };

    cache = [...entries, entry].slice(-MAX_HISTORY_ENTRIES);
    await writeHistory(cache);
    return entry;
  });
}

export async function readHealthLogs(): Promise<HealthLogEntry[]> {
  const entries = await loadHistory();
  return [...entries];
}

export interface ListHealthLogsFilter {
  status?: string;
  providerId?: string;
  source?: string;
  limit?: number;
}

export function listHealthLogs(filter: ListHealthLogsFilter = {}): Promise<HealthLogEntry[]> {
  return readHealthLogs().then((entries) => {
    let result = entries.slice().reverse();
    if (filter.status && filter.status !== 'all') {
      result = result.filter((entry) => entry.status === filter.status);
    }
    if (filter.providerId) {
      result = result.filter((entry) => entry.providerId === filter.providerId);
    }
    if (filter.source) {
      result = result.filter((entry) => entry.source === filter.source);
    }
    const limit = filter.limit && filter.limit > 0 ? Math.min(filter.limit, MAX_HISTORY_ENTRIES) : 500;
    return result.slice(0, limit);
  });
}

export function clearHealthLogs(): Promise<void> {
  return serializeWrite(async () => {
    cache = [];
    await writeHistory([]);
  });
}

export function classifyHealthStatus(input: {
  success?: boolean;
  httpStatus?: number;
  errorMessage?: string;
}): HealthLogStatus {
  if (input.success === true) return 'online';
  const httpStatus = input.httpStatus;
  if (httpStatus === 429) return 'rate_limit';
  if (httpStatus === 503 || httpStatus === 502 || httpStatus === 504) return 'unavailable';
  const message = input.errorMessage ?? '';
  if (/timeout|timed out|abort/i.test(message)) return 'timeout';
  if (httpStatus === undefined && /timeout|timed out|abort/i.test(message)) return 'timeout';
  return 'error';
}
