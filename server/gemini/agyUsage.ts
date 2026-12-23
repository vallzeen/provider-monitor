import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import type { AntigravityCliUsage } from '../../shared/types.js';

type UsageGroup = AntigravityCliUsage['groups'][number];

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function parseAgyUsage(payload: unknown): UsageGroup[] {
  const result = record(payload);
  const command = record(result?.command);
  if (command && command.name !== 'usage' && command.name !== 'quota') return [];
  const data = record(command?.data) ?? record(result?.data) ?? result;
  if (!Array.isArray(data?.groups)) return [];
  const groups: UsageGroup[] = [];

  for (const entry of data.groups) {
    const group = record(entry);
    const label = text(group?.display_name ?? group?.displayName ?? group?.name ?? group?.label ?? group?.id);
    if (!label || !/gemini|argon/i.test(label) || !Array.isArray(group?.buckets)) continue;
    const parsed: UsageGroup = { label };

    for (const entryBucket of group.buckets) {
      const bucket = record(entryBucket);
      if (!bucket || bucket.disabled === true) continue;
      const cadence = [bucket.window, bucket.kind, bucket.id, bucket.bucketId, bucket.bucket_id, bucket.display_name, bucket.displayName, bucket.label]
        .map((part) => text(part) ?? '').join(' ').toLowerCase();
      const field = /weekly|\bweek\b|7.days?/.test(cadence) ? 'weekly'
        : /5[ -]?h|five[ -]?hour/.test(cadence) ? 'fiveHour' : undefined;
      const raw = bucket.remaining_fraction ?? bucket.remainingFraction;
      const fraction = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
      if (!field || typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction < 0 || fraction > 1) continue;
      const current = parsed[field];
      if (current && current.remainingFraction <= fraction) continue;
      const resetTime = text(bucket.reset_time ?? bucket.resetTime);
      parsed[field] = { remainingFraction: fraction, remainingPercent: Math.round(fraction * 100),
        ...(resetTime && Number.isFinite(Date.parse(resetTime)) ? { resetTime } : {}) };
    }

    if (parsed.weekly || parsed.fiveHour) groups.push(parsed);
  }
  return groups;
}

const run = promisify(execFile);
const intervalMs = 60_000;
let cached: AntigravityCliUsage | undefined;
let pending: Promise<AntigravityCliUsage> | undefined;

export function readAgyUsage(): Promise<AntigravityCliUsage> {
  if (cached && Date.now() - Date.parse(cached.checkedAt) < intervalMs) return Promise.resolve(cached);
  return pending ??= loadAgyUsage().then((result) => (cached = result)).finally(() => { pending = undefined; });
}

async function loadAgyUsage(): Promise<AntigravityCliUsage> {
  const configured = process.env.ANTIGRAVITY_CLI_PATH?.trim();
  const home = homedir();
  const executable = configured && isAbsolute(configured) ? configured
    : process.platform === 'win32' ? join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'agy', 'bin', 'agy.exe')
    : 'agy';
  try {
    const { stdout } = await run(executable, ['usage', '--json'], {
      cwd: home, timeout: 15_000, windowsHide: true, maxBuffer: 256 * 1024
    });
    const groups = parseAgyUsage(JSON.parse(stdout));
    return { groups, checkedAt: new Date().toISOString(), status: groups.length ? 'ok' : 'unavailable' };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { groups: [], checkedAt: new Date().toISOString(), status: code === 'ENOENT' ? 'not-installed' : 'unavailable' };
  }
}
