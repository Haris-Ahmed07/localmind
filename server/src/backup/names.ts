import { HttpError } from '../errors.js';

const BACKUP_KINDS = ['auto', 'manual', 'pre-restore'] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

const NAME_PATTERN = /^(auto|manual|pre-restore)-\d{8}-\d{6}(?:-\d{1,3})?\.zip$/;
const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

export function isBackupName(name: string): boolean {
  return NAME_PATTERN.test(name);
}

/** The name goes into a path. Only this exact shape passes, so no slash or dot-dot can get in. */
export function validateBackupName(name: unknown): string {
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) throw new HttpError(400, 'Invalid backup name');
  return name;
}

export function kindOfName(name: string): BackupKind {
  const kind = BACKUP_KINDS.find((item) => name.startsWith(`${item}-`));
  if (kind === undefined) throw new HttpError(400, 'Invalid backup name');
  return kind;
}

/** Local time, because the person who restores a backup thinks in local time. */
function stampOf(date: Date): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function backupName(kind: BackupKind, date: Date, suffix = 0): string {
  return `${kind}-${stampOf(date)}${suffix > 0 ? `-${suffix}` : ''}.zip`;
}

export function downloadName(date: Date): string {
  return `localmind-backup-${stampOf(date).slice(0, 13)}.zip`;
}
