import type { Tone } from '../../../../ui/Badge.js';
import type { BackupGroup, BackupKind, ManifestSummary, RestoreMode } from '../../../../lib/backupApi.js';

export const KIND_TONE: Record<BackupKind, Tone> = { auto: 'neutral', manual: 'success', 'pre-restore': 'warning' };

export const MODE_OPTIONS: Array<{ value: RestoreMode; label: string; description: string }> = [
  { value: 'merge', label: 'Merge', description: 'Safe. Keeps what you have now and adds what is missing. For settings, only the values in the backup change.' },
  { value: 'replace', label: 'Replace', description: 'Deletes the chosen data on the server and puts the backup data in its place. The server saves a safety copy first.' },
];

/** Groups the user may pick: the ones in the backup, or all when the backup does not say. */
export function pickableGroups(all: readonly BackupGroup[], inBackup: BackupGroup[] | null): BackupGroup[] {
  return inBackup === null ? [...all] : all.filter((group) => inBackup.includes(group));
}

export function canRestore(groups: BackupGroup[], busy: boolean): boolean {
  return groups.length > 0 && !busy;
}

/** Total size of the files of one group in a manifest. */
export function groupSize(group: BackupGroup, files: ManifestSummary['files']): number {
  return files.filter((file) => file.group === group).reduce((sum, file) => sum + file.size, 0);
}
