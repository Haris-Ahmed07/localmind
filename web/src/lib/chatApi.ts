import { apiFetch, apiJson, jsonInit } from './api.js';

export interface StoredStats {
  model?: string;
  evalCount: number | null;
  tokensPerSecond: number | null;
  totalMs: number | null;
}

export interface ToolCallRecord {
  name: string;
  arguments: Record<string, unknown>;
  result: string;
  ok: boolean;
}

/** A knowledge passage that went into the prompt of an answer. `chunk` counts from 1 and is null when the whole file went in. */
export interface SourceRef {
  n: number;
  collection: string;
  docId: string;
  name: string;
  chunk: number | null;
  score: number;
}

/** The answer of another model to the same question, kept next to the chosen answer. */
export interface StoredAlternative {
  model: string;
  content: string;
  thinking?: string;
  thinkingSeconds?: number;
  stats?: StoredStats;
  toolCalls?: ToolCallRecord[];
  sources?: SourceRef[];
}

export interface StoredMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinking?: string;
  thinkingSeconds?: number;
  images?: string[];
  stats?: StoredStats;
  toolCalls?: ToolCallRecord[];
  sources?: SourceRef[];
  alternatives?: StoredAlternative[];
  createdAt: string;
}

export interface StoredSettings {
  system?: string;
  options?: Record<string, unknown>;
  keep_alive?: string | number;
  think?: boolean;
}

export interface StoredChat {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  settings: StoredSettings;
  messages: StoredMessage[];
  /** Set by the server for sessions. Only the compaction marks are used here. */
  session?: { compactions: Array<{ at: number }> };
  projectId?: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  model: string;
  updatedAt: string;
  messageCount: number;
  projectId?: string;
}

export type ChatInput = Pick<StoredChat, 'title' | 'model' | 'settings' | 'messages'>;

/** The server value that means "only the chats that are in no project". */
export const NO_PROJECT = 'none';

/** `project` is a project id, NO_PROJECT, or nothing for all chats. */
export const listChats = (query: string, signal?: AbortSignal, project?: string): Promise<{ total: number; items: ChatSummary[] }> =>
  apiJson(`/admin/chats?limit=200&q=${encodeURIComponent(query)}${project ? `&project=${encodeURIComponent(project)}` : ''}`, undefined, signal);

export const getChat = (id: string, signal?: AbortSignal): Promise<StoredChat> => apiJson(`/admin/chats/${id}`, undefined, signal);

export const createChat = (input: ChatInput, projectId?: string): Promise<StoredChat> =>
  apiJson('/admin/chats', jsonInit('POST', projectId ? { ...input, projectId } : input));

const updateChat = (id: string, input: ChatInput): Promise<StoredChat> => apiJson(`/admin/chats/${id}`, jsonInit('PUT', input));

export const renameChat = (id: string, title: string): Promise<StoredChat> => apiJson(`/admin/chats/${id}`, jsonInit('PATCH', { title }));

export async function deleteChat(id: string): Promise<void> {
  await apiFetch(`/admin/chats/${id}`, { method: 'DELETE' });
}

export async function deleteAllChats(): Promise<void> {
  await apiFetch('/admin/chats?confirm=true', { method: 'DELETE' });
}

/** The export needs the API key header, so a plain link cannot be used. */
export async function downloadChat(id: string, format: 'md' | 'json'): Promise<void> {
  const response = await apiFetch(`/admin/chats/${id}/export?format=${format}`);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `chat-${id}.${format}`;
  link.click();
  URL.revokeObjectURL(url);
}

/** The project only counts for a new chat. An existing chat keeps its project. */
export async function saveChat(id: string | null, input: ChatInput, projectId?: string): Promise<StoredChat> {
  return id === null ? createChat(input, projectId) : updateChat(id, input);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const GROUPS = ['Today', 'Yesterday', 'Previous 7 days', 'Older'] as const;
export type GroupName = (typeof GROUPS)[number];

function groupName(iso: string, now: Date): GroupName {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = new Date(iso).getTime();
  if (time >= startOfToday) return 'Today';
  if (time >= startOfToday - DAY_MS) return 'Yesterday';
  if (time >= startOfToday - 7 * DAY_MS) return 'Previous 7 days';
  return 'Older';
}

export function groupChats(items: ChatSummary[], now = new Date()): Array<{ name: GroupName; items: ChatSummary[] }> {
  return GROUPS.map((name) => ({ name, items: items.filter((item) => groupName(item.updatedAt, now) === name) })).filter((g) => g.items.length > 0);
}
