import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';
import { groupOfPath, isGroup, type BackupGroup } from './groups.js';

const APP_NAME = 'localmind';
// Backups made before the rename use this name. They must still restore.
const LEGACY_APP_NAME = 'ai-server';
const FORMAT_VERSION = 1;
export const MANIFEST_NAME = 'manifest.json';
export const MAX_ENTRIES = 100_000;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const MAX_PATH_LENGTH = 200;

export interface ManifestFile {
  path: string;
  group: BackupGroup;
  size: number;
  sha256: string;
}

export interface Manifest {
  app: typeof APP_NAME;
  formatVersion: number;
  createdAt: string;
  groups: BackupGroup[];
  files: ManifestFile[];
}

export function buildManifest(groups: BackupGroup[], files: ManifestFile[], now: Date): Manifest {
  return { app: APP_NAME, formatVersion: FORMAT_VERSION, createdAt: now.toISOString(), groups, files };
}

/** Rejects every path that could leave the data folder, before the group whitelist runs. */
export function validateEntryPath(name: string): BackupGroup {
  const bad = (reason: string): never => {
    throw new HttpError(400, `Unsafe path in the backup (${reason}): ${JSON.stringify(name.slice(0, 80))}`);
  };
  if (name === '' || name.length > MAX_PATH_LENGTH) bad('empty or too long');
  if (name.includes('\\')) bad('backslash');
  // eslint-disable-next-line no-control-regex -- control characters are the thing to reject
  if (/[\u0000-\u001f]/.test(name)) bad('control character');
  if (name.startsWith('/')) bad('absolute path');
  if (/^[a-zA-Z]:/.test(name)) bad('drive letter');
  if (name.split('/').some((part) => part === '' || part === '.' || part === '..')) bad('relative segment');
  const group = groupOfPath(name);
  if (group === null) return bad('name is not allowed');
  return group;
}

export function parseManifest(raw: unknown): Manifest {
  if (!isPlainObject(raw) || (raw.app !== APP_NAME && raw.app !== LEGACY_APP_NAME)) throw new HttpError(400, 'This file is not a LocalMind backup');
  if (raw.formatVersion !== FORMAT_VERSION) throw new HttpError(400, `Unsupported backup format version ${String(raw.formatVersion)}. Supported: ${FORMAT_VERSION}`);
  if (typeof raw.createdAt !== 'string' || Number.isNaN(Date.parse(raw.createdAt))) throw new HttpError(400, 'The manifest has no valid createdAt');
  if (!Array.isArray(raw.groups) || !raw.groups.every(isGroup)) throw new HttpError(400, 'The manifest has invalid groups');
  if (!Array.isArray(raw.files) || raw.files.length > MAX_ENTRIES) throw new HttpError(400, 'The manifest has an invalid file list');
  const seen = new Set<string>();
  const files = raw.files.map((item: unknown): ManifestFile => {
    if (!isPlainObject(item) || typeof item.path !== 'string') throw new HttpError(400, 'The manifest has an invalid file entry');
    const group = validateEntryPath(item.path);
    const { size, sha256 } = item;
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) throw new HttpError(400, `Invalid size for ${item.path}`);
    if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) throw new HttpError(400, `Invalid sha256 for ${item.path}`);
    if (item.group !== group) throw new HttpError(400, `Wrong group for ${item.path}`);
    if (seen.has(item.path)) throw new HttpError(400, `Duplicate file in the manifest: ${item.path}`);
    seen.add(item.path);
    return { path: item.path, group, size, sha256 };
  });
  const groups = raw.groups as BackupGroup[];
  if (files.some((file) => !groups.includes(file.group))) throw new HttpError(400, 'A file belongs to a group that the manifest does not list');
  return { app: APP_NAME, formatVersion: FORMAT_VERSION, createdAt: raw.createdAt, groups, files };
}
