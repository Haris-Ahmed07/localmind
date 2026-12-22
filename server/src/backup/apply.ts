import { access, mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../atomicFile.js';
import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';
import { extractValidated } from './extract.js';
import { BACKUP_GROUPS, GROUP_TARGETS, isGroup, type BackupGroup } from './groups.js';
import type { Manifest } from './manifest.js';
import { mergeMemory, mergeSettings, missingNames } from './merge.js';
import { isBackupName } from './names.js';
import { validateStagedFile } from './validate.js';

const PENDING_DIR = '.restore-pending';
const OLD_DIR = '.restore-old';
const ROLLBACK_DIR = '.restore-rollback';
const PLAN_FILE = 'plan.json';
const STAGED_FILES = 'files';
const PLAN_VERSION = 1;
const FILES_FOLDER = 'files';

export type RestoreMode = 'merge' | 'replace';

export interface RestorePlan {
  version: typeof PLAN_VERSION;
  mode: RestoreMode;
  groups: BackupGroup[];
  createdAt: string;
  /** File name in BACKUP_DIR. The rollback reads it. */
  preRestore: string;
  state: 'staged' | 'applying';
}

export interface StageOptions {
  dataDir: string;
  zipPath: string;
  mode: RestoreMode;
  /** Groups to restore. Empty means every group in the backup. */
  groups: BackupGroup[];
  /** Runs after the zip passed every check, and before the plan is written. It saves the safety backup and returns its name. */
  makePreRestore: () => Promise<string>;
  maxBytes: number;
}

const exists = (target: string): Promise<boolean> => access(target).then(() => true, () => false);
const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8')) as unknown;
const writeJson = (file: string, value: unknown): Promise<void> => writeFileAtomic(file, JSON.stringify(value));

/** Unpacks and checks the zip into DATA_DIR/.restore-pending. The live files stay untouched. */
export async function stageRestore(options: StageOptions): Promise<{ manifest: Manifest; groups: BackupGroup[]; preRestore: string }> {
  const pending = path.join(options.dataDir, PENDING_DIR);
  await rm(pending, { recursive: true, force: true });
  const filesDir = path.join(pending, STAGED_FILES);
  try {
    await mkdir(filesDir, { recursive: true });
    const manifest = await extractValidated(options.zipPath, filesDir, options.maxBytes);
    const groups = options.groups.length > 0 ? options.groups : manifest.groups;
    const missing = groups.find((group) => !manifest.groups.includes(group));
    if (missing !== undefined) throw new HttpError(400, `The backup has no "${missing}" group`);
    for (const file of manifest.files) {
      if (!groups.includes(file.group)) await rm(path.join(filesDir, file.path), { force: true });
      else if (file.path.endsWith('.json')) validateStagedFile(file.path, await readFile(path.join(filesDir, file.path), 'utf8'));
    }
    const preRestore = await options.makePreRestore();
    const plan: RestorePlan = {
      version: PLAN_VERSION, mode: options.mode, groups, createdAt: new Date().toISOString(), preRestore, state: 'staged',
    };
    // The plan comes last. A staging folder without a plan is never applied.
    await writeJson(path.join(pending, PLAN_FILE), plan);
    return { manifest, groups, preRestore };
  } catch (error) {
    await rm(pending, { recursive: true, force: true });
    throw error;
  }
}

async function swapIn(dataDir: string, staged: string, target: string): Promise<void> {
  const live = path.join(dataDir, target);
  const old = path.join(dataDir, OLD_DIR, target);
  if (await exists(live)) {
    await mkdir(path.dirname(old), { recursive: true });
    await rename(live, old);
  }
  if (await exists(staged)) await rename(staged, live);
}

async function mergeFolder(dataDir: string, staged: string, target: string): Promise<void> {
  if (!(await exists(staged))) return;
  const live = path.join(dataDir, target);
  await mkdir(live, { recursive: true });
  for (const name of missingNames(await readdir(live), await readdir(staged))) await rename(path.join(staged, name), path.join(live, name));
}

/** Collections are merged by name. The uploaded files of an added collection come with it. */
async function mergeKnowledge(dataDir: string, staged: string, target: string): Promise<void> {
  if (!(await exists(staged))) return;
  const live = path.join(dataDir, target);
  await mkdir(live, { recursive: true });
  const added = missingNames(await readdir(live), (await readdir(staged)).filter((name) => name !== FILES_FOLDER));
  for (const name of added) await rename(path.join(staged, name), path.join(live, name));
  const stagedFiles = path.join(staged, FILES_FOLDER);
  if (!(await exists(stagedFiles))) return;
  const liveFiles = path.join(live, FILES_FOLDER);
  await mkdir(liveFiles, { recursive: true });
  const addedNames = new Set(added.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length).toLowerCase()));
  const present = await readdir(liveFiles);
  for (const folder of (await readdir(stagedFiles)).filter((name) => addedNames.has(name.toLowerCase()))) {
    if (missingNames(present, [folder]).length > 0) await rename(path.join(stagedFiles, folder), path.join(liveFiles, folder));
  }
}

async function mergeFile(dataDir: string, staged: string, target: string, group: BackupGroup): Promise<void> {
  if (!(await exists(staged))) return;
  const live = path.join(dataDir, target);
  const current: unknown = (await exists(live)) ? await readJson(live) : null;
  const merged = group === 'memory' ? mergeMemory(current, await readJson(staged)) : mergeSettings(current, await readJson(staged));
  await writeJson(staged, merged);
  await swapIn(dataDir, staged, target);
}

async function applyGroup(dataDir: string, filesDir: string, group: BackupGroup, mode: RestoreMode): Promise<void> {
  for (const target of GROUP_TARGETS[group]) {
    const staged = path.join(filesDir, target);
    if (mode === 'replace') await swapIn(dataDir, staged, target);
    else if (group === 'knowledge') await mergeKnowledge(dataDir, staged, target);
    else if (group === 'chats' || group === 'usage') await mergeFolder(dataDir, staged, target);
    else await mergeFile(dataDir, staged, target, group);
  }
}

/** Puts the pre-restore backup back for the groups that the restore touched. */
async function rollback(dataDir: string, backupDir: string, plan: RestorePlan, maxBytes: number): Promise<void> {
  if (!isBackupName(plan.preRestore)) throw new Error('The plan names no valid pre-restore backup');
  const filesDir = path.join(dataDir, ROLLBACK_DIR, STAGED_FILES);
  await rm(path.join(dataDir, ROLLBACK_DIR), { recursive: true, force: true });
  await mkdir(filesDir, { recursive: true });
  await extractValidated(path.join(backupDir, plan.preRestore), filesDir, maxBytes);
  for (const group of plan.groups) {
    for (const target of GROUP_TARGETS[group]) {
      await rm(path.join(dataDir, target), { recursive: true, force: true });
      const saved = path.join(filesDir, target);
      if (await exists(saved)) await rename(saved, path.join(dataDir, target));
    }
  }
}

function parsePlan(raw: unknown): RestorePlan {
  if (!isPlainObject(raw) || raw.version !== PLAN_VERSION) throw new Error('unknown plan version');
  const { mode, groups, createdAt, preRestore, state } = raw;
  if ((mode !== 'merge' && mode !== 'replace') || !Array.isArray(groups) || !groups.every(isGroup) || groups.length === 0) throw new Error('invalid plan');
  if (typeof createdAt !== 'string' || typeof preRestore !== 'string' || (state !== 'staged' && state !== 'applying')) throw new Error('invalid plan');
  return { version: PLAN_VERSION, mode, groups: groups.filter((group) => BACKUP_GROUPS.includes(group)), createdAt, preRestore, state };
}

export interface ApplyOptions {
  dataDir: string;
  backupDir: string;
  maxBytes: number;
  log?: (message: string) => void;
}

export type ApplyResult = 'none' | 'applied' | 'rolled-back' | 'failed';

/** Runs at startup before the stores load. Swaps by rename. A failure restores the pre-restore backup. */
export async function applyPendingRestore({ dataDir, backupDir, maxBytes, log = console.log }: ApplyOptions): Promise<ApplyResult> {
  const pending = path.join(dataDir, PENDING_DIR);
  if (!(await exists(pending))) return 'none';
  const cleanup = async (): Promise<void> => {
    for (const dir of [PENDING_DIR, OLD_DIR, ROLLBACK_DIR]) await rm(path.join(dataDir, dir), { recursive: true, force: true });
  };
  let plan: RestorePlan;
  try {
    plan = parsePlan(await readJson(path.join(pending, PLAN_FILE)));
  } catch (error) {
    log(`Restore: ignoring an incomplete staged restore (${error instanceof Error ? error.message : String(error)}).`);
    await cleanup();
    return 'none';
  }
  const rollBack = async (reason: string): Promise<ApplyResult> => {
    log(`Restore FAILED (${reason}). Rolling back from ${plan.preRestore}.`);
    try {
      await rollback(dataDir, backupDir, plan, maxBytes);
      log('Restore: rollback finished. Your data is as before the restore.');
      await cleanup();
      return 'rolled-back';
    } catch (error) {
      console.error(`Restore: ROLLBACK FAILED (${error instanceof Error ? error.message : String(error)}). Restore ${path.join(backupDir, plan.preRestore)} by hand.`);
      return 'failed';
    }
  };
  // "applying" on disk means an earlier start died halfway.
  if (plan.state === 'applying') return rollBack('the previous start stopped halfway');
  try {
    await writeJson(path.join(pending, PLAN_FILE), { ...plan, state: 'applying' });
    for (const group of plan.groups) await applyGroup(dataDir, path.join(pending, STAGED_FILES), group, plan.mode);
    await cleanup();
    log(`Restore applied (${plan.mode}): ${plan.groups.join(', ')}.`);
    return 'applied';
  } catch (error) {
    return rollBack(error instanceof Error ? error.message : String(error));
  }
}
