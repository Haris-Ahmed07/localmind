import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../errors.js';
import { stageRestore, type RestoreMode } from './apply.js';
import { BACKUP_GROUPS, type BackupGroup } from './groups.js';
import { createBackupFile, listBackups, newestAutoBackup, pruneAutoBackups, type BackupInfo } from './store.js';
import { BackupScheduler } from './scheduler.js';
import { validateBackupName } from './names.js';
import { writeBackupZip } from './zipWrite.js';

export const RESTART_EXIT_CODE = 75;
const RESTART_DELAY_MS = 300;
const BYTES_PER_MB = 1024 * 1024;

export interface BackupSettings {
  dir: string;
  auto: boolean;
  keep: number;
  maxMb: number;
}

export interface RestoreResult {
  restartRequired: true;
  mode: RestoreMode;
  groups: BackupGroup[];
  preRestore: string;
}

export interface BackupServiceDeps {
  settings: BackupSettings;
  dataDir: string;
  isIdle: () => boolean;
  /** Stops the server and exits with RESTART_EXIT_CODE. */
  onRestart: () => void;
}

export class BackupService {
  readonly startedAt = new Date().toISOString();
  readonly scheduler: BackupScheduler;
  private busy = false;
  private restartPending = false;

  constructor(private readonly deps: BackupServiceDeps) {
    this.scheduler = new BackupScheduler({
      enabled: deps.settings.auto,
      lastRun: () => newestAutoBackup(deps.settings.dir),
      run: async () => {
        await this.createStored('auto', [...BACKUP_GROUPS]);
      },
      isIdle: () => !this.busy && !this.restartPending && deps.isIdle(),
    });
  }

  /** Uploads wait here, on the same disk as the other backups. */
  get uploadDir(): string {
    return path.join(this.deps.settings.dir, '.uploads');
  }

  get maxBytes(): number {
    return this.deps.settings.maxMb * BYTES_PER_MB;
  }

  private async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.restartPending) throw new HttpError(409, 'A restore is waiting for the server restart');
    if (this.busy) throw new HttpError(409, 'Another backup or restore is running. Try again in a moment.');
    this.busy = true;
    try {
      return await work();
    } finally {
      this.busy = false;
    }
  }

  list(): Promise<BackupInfo[]> {
    return listBackups(this.deps.settings.dir, this.maxBytes);
  }

  async status(): Promise<{ auto: Awaited<ReturnType<BackupScheduler['status']>> & { keep: number }; maxMb: number; startedAt: string }> {
    return { auto: { ...(await this.scheduler.status()), keep: this.deps.settings.keep }, maxMb: this.deps.settings.maxMb, startedAt: this.startedAt };
  }

  createStored(kind: 'auto' | 'manual', groups: BackupGroup[]): Promise<BackupInfo> {
    return this.exclusive(async () => {
      const info = await createBackupFile(this.deps.dataDir, this.deps.settings.dir, kind, groups, this.maxBytes);
      if (kind === 'auto') await pruneAutoBackups(this.deps.settings.dir, this.deps.settings.keep);
      return info;
    });
  }

  /** Builds a zip in a temp file, hands it to `use`, then deletes it. */
  async withDownload<T>(groups: BackupGroup[], use: (file: string, size: number) => Promise<T>): Promise<T> {
    const file = path.join(this.deps.settings.dir, `.download-${randomUUID()}.tmp`);
    try {
      await this.exclusive(async () => {
        await mkdir(this.deps.settings.dir, { recursive: true });
        await writeBackupZip(this.deps.dataDir, groups, file, this.maxBytes, new Date());
      });
      return await use(file, (await stat(file)).size);
    } finally {
      await rm(file, { force: true });
    }
  }

  /** The stored file for a name. Throws 404 when it is missing. */
  async storedPath(rawName: unknown): Promise<string> {
    const file = path.join(this.deps.settings.dir, validateBackupName(rawName));
    const info = await stat(file).catch(() => null);
    if (info === null || !info.isFile()) throw new HttpError(404, 'Backup not found');
    return file;
  }

  async remove(rawName: unknown): Promise<void> {
    await rm(await this.storedPath(rawName));
  }

  /** Checks and stages the restore, and saves a safety backup of the live data. Nothing live changes. The caller sends the answer and calls scheduleRestart. */
  restore(zipPath: string, mode: RestoreMode, groups: BackupGroup[]): Promise<RestoreResult> {
    return this.exclusive(async () => {
      const staged = await stageRestore({
        dataDir: this.deps.dataDir, zipPath, mode, groups, maxBytes: this.maxBytes,
        makePreRestore: async () => (await createBackupFile(this.deps.dataDir, this.deps.settings.dir, 'pre-restore', [...BACKUP_GROUPS], this.maxBytes)).name,
      });
      this.restartPending = true;
      return { restartRequired: true, mode, groups: staged.groups, preRestore: staged.preRestore };
    });
  }

  scheduleRestart(): void {
    setTimeout(() => this.deps.onRestart(), RESTART_DELAY_MS).unref();
  }
}
