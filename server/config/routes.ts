import type { FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import type {
  ConfigBackupInfo,
  ConfigFileView,
  ConfigValidateResponse,
  OpenCodeConfigFile
} from '../../shared/types.js';
import { requireLoopback } from '../middleware/origin.js';
import { getOpenCodeConfigDir } from '../os/platformAdapter.js';
import { readOpenCodeConfig, writeOpenCodeConfig } from '../sync/opencodeSync.js';

const BACKUP_DIR = resolve(process.cwd(), 'data', 'config-backups');
const MAX_BACKUPS = 25;
const BACKUP_NAME_PATTERN = /^[A-Za-z0-9._-]+$/;

const saveConfigSchema = z.object({
  content: z.string().min(1)
});

const validateConfigSchema = z.object({
  content: z.string()
});

function getConfigPath(): string {
  return join(getOpenCodeConfigDir(), 'opencode.json');
}

function getLegacyBackupPath(): string {
  return join(getOpenCodeConfigDir(), 'opencode.json.bak');
}

function timestampName(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `opencode-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}.json`;
}

function parseConfigObject(content: string): OpenCodeConfigFile {
  const parsed: unknown = JSON.parse(content);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Konfigurasi harus berupa objek JSON.');
  }
  return parsed as OpenCodeConfigFile;
}

async function createSnapshot(sourcePath: string): Promise<ConfigBackupInfo | null> {
  if (!existsSync(sourcePath)) return null;
  await mkdir(BACKUP_DIR, { recursive: true });
  const name = timestampName();
  const target = join(BACKUP_DIR, name);
  await copyFile(sourcePath, target);
  await pruneBackups();
  const info = await stat(target);
  return { name, size: info.size, createdAt: info.mtime.toISOString() };
}

async function pruneBackups(): Promise<void> {
  const entries = await readdir(BACKUP_DIR).catch(() => [] as string[]);
  const backups = entries.filter((name) => name.endsWith('.json')).sort();
  while (backups.length > MAX_BACKUPS) {
    const oldest = backups.shift();
    if (!oldest) break;
    await rm(join(BACKUP_DIR, oldest), { force: true });
  }
}

async function readBackupInfo(name: string): Promise<ConfigBackupInfo | null> {
  const target = join(BACKUP_DIR, name);
  try {
    const info = await stat(target);
    return { name, size: info.size, createdAt: info.mtime.toISOString() };
  } catch {
    return null;
  }
}

async function listBackups(): Promise<ConfigBackupInfo[]> {
  const entries = await readdir(BACKUP_DIR).catch(() => [] as string[]);
  const infos = await Promise.all(
    entries.filter((name) => name.endsWith('.json')).map((name) => readBackupInfo(name))
  );
  const result = infos.filter((info): info is ConfigBackupInfo => info !== null);
  result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const legacyPath = getLegacyBackupPath();
  if (existsSync(legacyPath)) {
    try {
      const info = await stat(legacyPath);
      result.push({
        name: 'opencode.json.bak',
        size: info.size,
        createdAt: info.mtime.toISOString()
      });
    } catch {
      // Abaikan backup legacy yang tidak terbaca.
    }
  }
  return result;
}

async function buildConfigView(): Promise<ConfigFileView> {
  const path = getConfigPath();
  const backups = await listBackups();
  let content = '';
  let updatedAt: string | undefined;
  let size = 0;
  let exists = false;

  if (existsSync(path)) {
    exists = true;
    content = await readFile(path, 'utf8');
    const info = await stat(path);
    updatedAt = info.mtime.toISOString();
    size = info.size;
  }

  return {
    path,
    exists,
    content,
    ...(updatedAt ? { updatedAt } : {}),
    size,
    backupCount: backups.length,
    ...(backups[0] ? { lastBackupAt: backups[0].createdAt } : {})
  };
}

export async function registerConfigRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/config', { onRequest: requireLoopback }, async (request, reply) => {
    try {
      const view = await buildConfigView();
      return reply.send(view);
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca opencode.json');
      return reply.code(500).send({ error: 'Gagal membaca opencode.json.' });
    }
  });

  app.post('/api/config/validate', async (request, reply) => {
    const parsed = validateConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Konten konfigurasi wajib dikirim.' });
    }
    try {
      parseConfigObject(parsed.data.content);
      const response: ConfigValidateResponse = { valid: true };
      return reply.send(response);
    } catch (error) {
      const response: ConfigValidateResponse = {
        valid: false,
        error: error instanceof Error ? error.message : 'JSON tidak valid.'
      };
      return reply.send(response);
    }
  });

  app.post('/api/config', async (request, reply) => {
    const parsed = saveConfigSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Konten konfigurasi wajib dikirim.' });
    }

    let config: OpenCodeConfigFile;
    try {
      config = parseConfigObject(parsed.data.content);
    } catch (error) {
      return reply.code(400).send({
        error: error instanceof Error ? error.message : 'JSON tidak valid.'
      });
    }

    try {
      await createSnapshot(getConfigPath());
      writeOpenCodeConfig(config);
      const view = await buildConfigView();
      return reply.send({ success: true, config: view });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal menulis opencode.json');
      return reply.code(500).send({ error: 'Gagal menulis opencode.json.' });
    }
  });

  app.get('/api/config/export', { onRequest: requireLoopback }, async (request, reply) => {
    try {
      const view = await buildConfigView();
      if (!view.exists) {
        return reply.code(404).send({ error: 'opencode.json belum tersedia.' });
      }
      return reply.send({ path: view.path, content: view.content });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal mengekspor opencode.json');
      return reply.code(500).send({ error: 'Gagal mengekspor opencode.json.' });
    }
  });

  app.get('/api/config/backups', async (request, reply) => {
    try {
      const backups = await listBackups();
      return reply.send({ backups });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca daftar backup');
      return reply.code(500).send({ error: 'Gagal membaca daftar backup.' });
    }
  });

  app.post('/api/config/backups', async (request, reply) => {
    try {
      const backup = await createSnapshot(getConfigPath());
      return reply.code(201).send({ backup });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membuat backup konfigurasi');
      return reply.code(500).send({ error: 'Gagal membuat backup konfigurasi.' });
    }
  });

  app.post<{ Params: { name: string } }>(
    '/api/config/backups/:name/restore',
    async (request, reply) => {
      const { name } = request.params;
      if (!BACKUP_NAME_PATTERN.test(name)) {
        return reply.code(400).send({ error: 'Nama backup tidak valid.' });
      }

      const sourcePath =
        name === 'opencode.json.bak' ? getLegacyBackupPath() : join(BACKUP_DIR, name);
      if (!existsSync(sourcePath)) {
        return reply.code(404).send({ error: 'Berkas backup tidak ditemukan.' });
      }

      try {
        const content = await readFile(sourcePath, 'utf8');
        const config = parseConfigObject(content);
        await createSnapshot(getConfigPath());
        writeOpenCodeConfig(config);
        const view = await buildConfigView();
        return reply.send({ success: true, config: view });
      } catch (error) {
        request.log.error({ err: error }, 'Gagal memulihkan backup konfigurasi');
        return reply.code(500).send({ error: 'Gagal memulihkan backup konfigurasi.' });
      }
    }
  );

  app.get('/api/config/raw', { onRequest: requireLoopback }, async (request, reply) => {
    try {
      const config = readOpenCodeConfig();
      return reply.send({ config });
    } catch (error) {
      request.log.error({ err: error }, 'Gagal membaca objek konfigurasi');
      return reply.code(500).send({ error: 'Gagal membaca objek konfigurasi.' });
    }
  });
}
