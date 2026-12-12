import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';

export function getOpenCodeConfigDir(): string {
  const envDir = process.env.OPENCODE_CONFIG_DIR;
  if (envDir) return envDir;
  return join(homedir(), '.config', 'opencode');
}

export function getEnvFilePath(): string {
  return join(getOpenCodeConfigDir(), '.env');
}

export function readEnvFile(): Record<string, string> {
  const envPath = getEnvFilePath();
  if (!existsSync(envPath)) return {};

  const content = readFileSync(envPath, 'utf-8');
  const result: Record<string, string> = {};

  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (key) result[key] = value;
  }

  return result;
}

export function writeEnvFile(envVars: Record<string, string>): void {
  const envPath = getEnvFilePath();
  const configDir = getOpenCodeConfigDir();

  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  const existing = readEnvFile();
  const merged = { ...existing, ...envVars };

  const lines = Object.entries(merged).map(([key, value]) => `${key}=${value}`);
  writeFileSync(envPath, lines.join('\n') + '\n', 'utf-8');
}

export function setEnvVar(key: string, value: string): void {
  const envVars = readEnvFile();
  envVars[key] = value;
  writeEnvFile(envVars);
  process.env[key] = value;

  if (process.env.NODE_TEST_CONTEXT || process.env.OPENCODE_SKIP_OS_ENV === 'true') {
    return;
  }

  if (process.platform === 'win32') {
    execFile('setx', [key, value], { windowsHide: true }, (err) => {
      if (err) console.error(`Failed to setx ${key}:`, err);
    });
  } else {
    ensureBashrcSource();
  }
}

function ensureBashrcSource(): void {
  const bashrcPath = join(homedir(), '.bashrc');
  const envFilePath = getEnvFilePath();
  const sourceLine = `set -a; [ -f "${envFilePath}" ] && . "${envFilePath}"; set +a`;

  let content = '';
  if (existsSync(bashrcPath)) {
    content = readFileSync(bashrcPath, 'utf-8');
  }

  if (!content.includes(sourceLine)) {
    const newContent = content.trimEnd() + '\n' + sourceLine + '\n';
    writeFileSync(bashrcPath, newContent, 'utf-8');
  }
}