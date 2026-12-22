import { access, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../errors.js';
import { readManifest } from './extract.js';
import type { BackupGroup } from './groups.js';
import { backupName, isBackupName, kindOfName, type BackupKind } from './names.js';
import { writeBackupZip } from './zipWrite.js';

export interface BackupInfo {
  name: string;
  size: number;
  createdAt: string;
  kind: BackupKind;
  /** Null when the manifest cannot be read. */
  groups: BackupGroup[] | null;
}

const exists = (target: string): Promise<boolean> => access(target).then(() => true, () => false);

async function describe(dir: string, name: string, maxBytes: number): Promise<BackupInfo | null> {
  const file = path.join(dir, name);
  const info = await stat(file).catch(() => null);
  if (info === null || !info.isFile()) return null;
  const groups = await readManifest(file, maxBytes).then((manifest) => manifest.groups, () => null);
  return { name, size: info.size, createdAt: info.mtime.toISOString(), kind: kindOfName(name), groups };
}

/** Newest first. Files with other names, and temp files, are not listed. */
export async function listBackups(dir: string, maxBytes: number): Promise<BackupInfo[]> {
  const names = (await readdir(dir).catch(() => [])).filter(isBackupName);
  const infos = await Promise.all(names.map((name) => describe(dir, name, maxBytes)));
  return infos.filter((info): info is BackupInfo => info !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

async function freeName(dir: string, kind: BackupKind, now: Date): Promise<string> {
  for (let suffix = 0; suffix < 1000; suffix += 1) {
    const name = backupName(kind, now, suffix);
    if (!(await exists(path.join(dir, name)))) return name;
  }
  throw new HttpError(500, 'No free backup name');
}

/** Writes to a temp name first, then renames. A listing never shows a half written backup. */
export async function createBackupFile(
  dataDir: string, dir: string, kind: BackupKind, groups: BackupGroup[], maxBytes: number, now = new Date(),
): Promise<BackupInfo> {
  await mkdir(dir, { recursive: true });
  const name = await freeName(dir, kind, now);
  const temp = path.join(dir, `.${name}.tmp`);
  await rm(temp, { force: true });
  const manifest = await writeBackupZip(dataDir, groups, temp, maxBytes, now);
  await rename(temp, path.join(dir, name));
  const info = await stat(path.join(dir, name));
  return { name, size: info.size, createdAt: info.mtime.toISOString(), kind, groups: manifest.groups };
}

/** Keeps the newest `keep` auto backups. Manual and pre-restore backups are never touched. */
export async function pruneAutoBackups(dir: string, keep: number): Promise<string[]> {
  const names = (await readdir(dir).catch(() => [])).filter((name) => isBackupName(name) && kindOfName(name) === 'auto');
  const dated = await Promise.all(names.map(async (name) => ({ name, time: (await stat(path.join(dir, name))).mtimeMs })));
  const doomed = dated.sort((a, b) => b.time - a.time || b.name.localeCompare(a.name)).slice(keep).map((item) => item.name);
  await Promise.all(doomed.map((name) => rm(path.join(dir, name), { force: true })));
  return doomed;
}

export async function newestAutoBackup(dir: string): Promise<Date | null> {
  const names = (await readdir(dir).catch(() => [])).filter((name) => isBackupName(name) && kindOfName(name) === 'auto');
  const times = await Promise.all(names.map(async (name) => (await stat(path.join(dir, name))).mtimeMs));
  return times.length === 0 ? null : new Date(Math.max(...times));
}
