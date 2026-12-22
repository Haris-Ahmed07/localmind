import { HttpError } from '../errors.js';
import { isChatId } from '../chats.js';
import { isWindowsReservedName } from '../windowsNames.js';

export const BACKUP_GROUPS = ['chats', 'settings', 'knowledge', 'memory', 'usage'] as const;
export type BackupGroup = (typeof BACKUP_GROUPS)[number];

/** DATA_DIR-relative files and folders of each group. A restore replaces exactly these. */
export const GROUP_TARGETS: Record<BackupGroup, readonly string[]> = {
  chats: ['chats'],
  settings: ['presets.json', 'turbo.json', 'harness.json', 'projects.json', 'prompts.json'],
  knowledge: ['knowledge'],
  memory: ['memory.json'],
  usage: ['usage'],
};

const SETTINGS_FILES = new Set(GROUP_TARGETS.settings);
const COLLECTION_FILE = /^knowledge\/([a-z0-9][a-z0-9_-]{0,63})\.json$/;
// Original uploads and their extracted text: knowledge/files/<collection>/<docId>.<ext> and <docId>.extracted.txt.
const KNOWLEDGE_FILE = /^knowledge\/files\/([a-z0-9][a-z0-9_-]{0,63})\/[0-9a-f-]{36}(?:\.extracted\.txt|\.[a-z0-9]{1,8})?$/;
const CHAT_FILE = /^chats\/([^/]+)\.json$/;
const USAGE_FILE = /^usage\/(?:\d{4}-\d{2}-\d{2}|devices)\.json$/;

/** Only these paths may be in a backup. Every other name is rejected. */
export function groupOfPath(rel: string): BackupGroup | null {
  if (SETTINGS_FILES.has(rel)) return 'settings';
  if (rel === 'memory.json') return 'memory';
  const collection = COLLECTION_FILE.exec(rel)?.[1];
  if (collection !== undefined) return isWindowsReservedName(collection) ? null : 'knowledge';
  if (USAGE_FILE.test(rel)) return 'usage';
  const uploaded = KNOWLEDGE_FILE.exec(rel)?.[1];
  if (uploaded !== undefined) return isWindowsReservedName(uploaded) ? null : 'knowledge';
  const chatId = CHAT_FILE.exec(rel)?.[1];
  return chatId !== undefined && isChatId(chatId) ? 'chats' : null;
}

export function isGroup(value: unknown): value is BackupGroup {
  return typeof value === 'string' && (BACKUP_GROUPS as readonly string[]).includes(value);
}

/** Reads "chats,settings". No value means all groups. */
export function parseGroups(raw: unknown): BackupGroup[] {
  if (raw === undefined || raw === '') return [...BACKUP_GROUPS];
  if (typeof raw !== 'string') throw new HttpError(400, '"groups" must be a comma separated list');
  const names = [...new Set(raw.split(',').map((item) => item.trim()).filter(Boolean))];
  const unknown = names.find((name) => !isGroup(name));
  if (unknown !== undefined) throw new HttpError(400, `Unknown group "${unknown}". Use ${BACKUP_GROUPS.join(', ')}.`);
  if (names.length === 0) throw new HttpError(400, 'Choose at least one group');
  return names.filter(isGroup);
}
