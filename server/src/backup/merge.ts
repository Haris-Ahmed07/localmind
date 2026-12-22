import { isPlainObject, type JsonObject } from '../presets.js';

/** Settings merge: the backup overwrites only the keys it has. Nested objects merge the same way. */
export function mergeSettings(live: unknown, backup: unknown): JsonObject {
  const base: JsonObject = isPlainObject(live) ? { ...live } : {};
  if (!isPlainObject(backup)) return base;
  for (const [key, value] of Object.entries(backup)) {
    const current = base[key];
    base[key] = isPlainObject(value) && isPlainObject(current) ? mergeSettings(current, value) : value;
  }
  return base;
}

function memoryList(raw: unknown): JsonObject[] {
  return isPlainObject(raw) && Array.isArray(raw.memories) ? raw.memories.filter(isPlainObject) : [];
}

/** Memory merge: keep every live memory, add backup memories with an unknown id. Instructions stay when set. */
export function mergeMemory(live: unknown, backup: unknown): JsonObject {
  const liveMemories = memoryList(live);
  const known = new Set(liveMemories.map((memory) => memory.id));
  const added = memoryList(backup).filter((memory) => !known.has(memory.id));
  const liveInstructions = isPlainObject(live) && typeof live.instructions === 'string' ? live.instructions : '';
  const backupInstructions = isPlainObject(backup) && typeof backup.instructions === 'string' ? backup.instructions : '';
  return { instructions: liveInstructions !== '' ? liveInstructions : backupInstructions, memories: [...liveMemories, ...added] };
}

/** Chats and collections are whole files. A name that is already live stays as it is. */
export function missingNames(liveNames: readonly string[], backupNames: readonly string[]): string[] {
  const live = new Set(liveNames.map((name) => name.toLowerCase()));
  return backupNames.filter((name) => !live.has(name.toLowerCase()));
}
