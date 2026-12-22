import { apiFetch, apiJson } from './api.js';
import { formatBytes } from './format.js';

export type BackupGroup = 'chats' | 'settings' | 'knowledge' | 'memory' | 'usage';
export type BackupKind = 'auto' | 'manual' | 'pre-restore';
export type RestoreMode = 'merge' | 'replace';

export const BACKUP_GROUPS: ReadonlyArray<{ id: BackupGroup; label: string; help: string }> = [
  { id: 'chats', label: 'Chats', help: 'All saved chats.' },
  { id: 'settings', label: 'Settings', help: 'Presets, Turbo profiles, Harness settings and projects.' },
  { id: 'knowledge', label: 'Knowledge', help: 'Collections, documents and vectors.' },
  { id: 'memory', label: 'Memory', help: 'Instructions and long-term memories.' },
  { id: 'usage', label: 'Usage', help: 'Usage statistics and device names.' },
];

export const RESTORE_CONFIRM_WORD = 'RESTORE';

export interface StoredBackup {
  name: string;
  size: number;
  createdAt: string;
  kind: BackupKind;
  groups: BackupGroup[] | null;
}

export interface BackupOverview {
  backups: StoredBackup[];
  auto: { enabled: boolean; lastRun: string | null; nextRun: string | null; keep: number };
  maxMb: number;
  startedAt: string;
}

export interface ManifestSummary {
  createdAt: string;
  groups: BackupGroup[];
  files: Array<{ path: string; group: BackupGroup; size: number }>;
}

export interface RestoreResult {
  restartRequired: boolean;
  preRestore: string;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const MAX_DIRECTORY_BYTES = 64 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const LOCAL_HEADER_SIZE = 30;
const RESTART_POLL_MS = 1000;
const RESTART_TIMEOUT_MS = 180_000;
const FIRST_POLL_DELAY_MS = 1500;

export function formatSize(bytes: number): string {
  const kb = 1024;
  return bytes < kb * kb ? `${Math.max(1, Math.round(bytes / kb))} KB` : formatBytes(bytes);
}

const isGroup = (value: unknown): value is BackupGroup => BACKUP_GROUPS.some((group) => group.id === value);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const groupsQuery = (groups: BackupGroup[]): string => `groups=${encodeURIComponent(groups.join(','))}`;

export const loadBackups = (signal: AbortSignal): Promise<BackupOverview> => apiJson<BackupOverview>('/admin/backups', undefined, signal);

async function saveResponse(path: string, init: RequestInit | undefined, fallbackName: string): Promise<void> {
  const response = await apiFetch(path, init);
  const blob = await response.blob();
  const match = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = match?.[1] ?? fallbackName;
  link.click();
  URL.revokeObjectURL(link.href);
}

export const downloadBackup = (groups: BackupGroup[]): Promise<void> => saveResponse(`/admin/backup?${groupsQuery(groups)}`, undefined, 'localmind-backup.zip');
export const downloadStored = (name: string): Promise<void> => saveResponse(`/admin/backups/${encodeURIComponent(name)}`, undefined, name);
export const saveBackupOnServer = (groups: BackupGroup[]): Promise<StoredBackup> => apiJson<StoredBackup>(`/admin/backups?${groupsQuery(groups)}`, { method: 'POST' });

export async function deleteStored(name: string): Promise<void> {
  await apiFetch(`/admin/backups/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

function restoreQuery(mode: RestoreMode, groups: BackupGroup[]): string {
  return `mode=${mode}&${groupsQuery(groups)}`;
}

/** The file goes up as the raw body, so the browser streams it from disk. */
export const restoreUpload = (file: File, mode: RestoreMode, groups: BackupGroup[]): Promise<RestoreResult> =>
  apiFetch(`/admin/restore?${restoreQuery(mode, groups)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }).then((r) => r.json() as Promise<RestoreResult>);

export const restoreStored = (name: string, mode: RestoreMode, groups: BackupGroup[]): Promise<RestoreResult> =>
  apiJson<RestoreResult>(`/admin/backups/${encodeURIComponent(name)}/restore?${restoreQuery(mode, groups)}`, { method: 'POST' });

/** Waits until the server answers again. A new startedAt proves it is a new process. */
export async function waitForRestart(oldStartedAt: string, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + RESTART_TIMEOUT_MS;
  await sleep(FIRST_POLL_DELAY_MS);
  while (Date.now() < deadline && !signal.aborted) {
    try {
      await apiFetch('/admin/info', { signal });
      const overview = await apiJson<BackupOverview>('/admin/backups', undefined, signal);
      if (overview.startedAt !== oldStartedAt) return;
    } catch {
      // The server is down or starting. Try again.
    }
    await sleep(RESTART_POLL_MS);
  }
  throw new Error('The server did not come back in time. Check the server console, then reload this page.');
}

/** Reads manifest.json from the end of a zip file in the browser, so the upload can wait for the user. */
export async function readManifestSummary(file: File): Promise<ManifestSummary> {
  const bad = (reason: string): Error => new Error(`This is not a LocalMind backup (${reason}).`);
  const tailLength = Math.min(file.size, EOCD_SIZE + MAX_COMMENT);
  const tail = new DataView(await file.slice(file.size - tailLength).arrayBuffer());
  let eocd = -1;
  for (let at = tailLength - EOCD_SIZE; at >= 0 && eocd < 0; at -= 1) {
    if (tail.getUint32(at, true) === EOCD_SIGNATURE) eocd = at;
  }
  if (eocd < 0) throw bad('no zip directory');
  const count = tail.getUint16(eocd + 10, true);
  const directorySize = tail.getUint32(eocd + 12, true);
  const directoryOffset = tail.getUint32(eocd + 16, true);
  if (directorySize > MAX_DIRECTORY_BYTES || directoryOffset + directorySize > file.size) throw bad('damaged zip directory');
  const directory = new DataView(await file.slice(directoryOffset, directoryOffset + directorySize).arrayBuffer());
  const decoder = new TextDecoder();
  let at = 0;
  for (let index = 0; index < count && at + 46 <= directory.byteLength; index += 1) {
    if (directory.getUint32(at, true) !== CENTRAL_SIGNATURE) break;
    const nameLength = directory.getUint16(at + 28, true);
    const name = decoder.decode(new Uint8Array(directory.buffer, at + 46, nameLength));
    if (name === 'manifest.json') {
      const method = directory.getUint16(at + 10, true);
      const compressed = directory.getUint32(at + 20, true);
      const offset = directory.getUint32(at + 42, true);
      if (compressed > MAX_MANIFEST_BYTES) throw bad('manifest too big');
      const local = new DataView(await file.slice(offset, offset + LOCAL_HEADER_SIZE).arrayBuffer());
      const start = offset + LOCAL_HEADER_SIZE + local.getUint16(26, true) + local.getUint16(28, true);
      const data = file.slice(start, start + compressed);
      const text = method === 0 ? await data.text() : await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      return parseSummary(JSON.parse(text) as unknown, bad);
    }
    at += 46 + nameLength + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
  }
  throw bad('no manifest.json');
}

function parseSummary(raw: unknown, bad: (reason: string) => Error): ManifestSummary {
  if (typeof raw !== 'object' || raw === null) throw bad('manifest is not an object');
  const manifest = raw as Record<string, unknown>;
  if (manifest.app !== 'localmind' && manifest.app !== 'ai-server') throw bad('wrong app name');
  if (manifest.formatVersion !== 1) throw new Error(`This backup uses format version ${String(manifest.formatVersion)}. This server supports version 1.`);
  if (typeof manifest.createdAt !== 'string' || !Array.isArray(manifest.groups) || !Array.isArray(manifest.files)) throw bad('manifest is incomplete');
  const files = manifest.files.flatMap((item: unknown) => {
    const entry = item as Record<string, unknown> | null;
    return entry && typeof entry.path === 'string' && isGroup(entry.group) && typeof entry.size === 'number' ? [{ path: entry.path, group: entry.group, size: entry.size }] : [];
  });
  return { createdAt: manifest.createdAt, groups: manifest.groups.filter(isGroup), files };
}

/** "12 chats", "3 settings files", "2 collections", "memory". */
export function describeGroup(group: BackupGroup, files: ManifestSummary['files']): string {
  const count = files.filter((file) => file.group === group).length;
  if (group === 'chats') return `${count} ${count === 1 ? 'chat' : 'chats'}`;
  if (group === 'knowledge') return `${count} ${count === 1 ? 'collection' : 'collections'}`;
  if (group === 'settings') return `${count} settings ${count === 1 ? 'file' : 'files'}`;
  if (group === 'usage') return `${count} usage ${count === 1 ? 'file' : 'files'}`;
  return count > 0 ? 'memory and instructions' : 'no memory';
}
