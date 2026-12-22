import { HttpError } from '../errors.js';
import { validateSettings } from '../harness/settings.js';
import { parseCollection } from '../knowledge/store.js';
import { isPlainObject, parsePresetMap } from '../presets.js';
import { parsePromptMap } from '../prompts.js';
import { parseProjectMap } from '../projects.js';
import { validateAlias, validateProfile } from '../turbo/profiles.js';
import { parseDayFile } from '../usage/store.js';

function parseTurbo(raw: unknown): void {
  if (!isPlainObject(raw)) throw new Error('file must hold a JSON object');
  for (const [alias, profile] of Object.entries(raw)) {
    validateAlias(alias);
    validateProfile(profile);
  }
}

function parseMemory(raw: unknown): void {
  if (!isPlainObject(raw)) throw new Error('file must hold a JSON object');
  if (raw.instructions !== undefined && typeof raw.instructions !== 'string') throw new Error('"instructions" must be a string');
  if (raw.memories !== undefined && !(Array.isArray(raw.memories) && raw.memories.every(isPlainObject))) throw new Error('"memories" must be a list of objects');
}

function checkerFor(rel: string): ((raw: unknown, text: string) => void) | null {
  if (rel === 'harness.json') return (raw) => void validateSettings(raw);
  if (rel === 'presets.json') return (raw) => void parsePresetMap(raw);
  if (rel === 'turbo.json') return parseTurbo;
  if (rel === 'projects.json') return (raw) => void parseProjectMap(raw);
  if (rel === 'prompts.json') return (raw) => void parsePromptMap(raw);
  if (rel === 'memory.json') return parseMemory;
  if (/^knowledge\/[^/]+\.json$/.test(rel)) return (raw) => void parseCollection(raw, rel);
  if (rel.startsWith('usage/')) return (_raw, text) => void parseDayFile(text);
  if (rel.startsWith('chats/')) return (raw) => { if (!isPlainObject(raw)) throw new Error('file must hold a JSON object'); };
  return null;
}

/** Runs the parser that the store uses at startup. A file that the store would refuse must not be restored. */
export function validateStagedFile(rel: string, text: string): void {
  const check = checkerFor(rel);
  if (check === null) return;
  try {
    check(JSON.parse(text) as unknown, text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new HttpError(400, `${rel} is not valid and cannot be restored: ${reason}`);
  }
}
