import { apiFetch, apiJson, jsonInit } from '../lib/api.js';
import type { StoredStats } from '../lib/chatApi.js';
import { lanBaseUrl } from '../lib/format.js';
import type { ServerInfo } from '../lib/types.js';

export interface ShareSummary {
  id: string;
  title: string;
  sharedAt: string;
  messageCount: number;
}

export interface SharedMessage {
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  thinkingSeconds?: number;
  stats?: StoredStats;
  createdAt: string;
}

export interface SharedChat {
  id: string;
  title: string;
  model: string;
  sharedAt: string;
  messages: SharedMessage[];
}

const SHARE_PATH = /^\/s\/([0-9a-f]{32})\/?$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** The id in a share address (/s/<id>), or null when the address is not a share link. */
export const shareIdFromPath = (pathname: string): string | null => SHARE_PATH.exec(pathname)?.[1] ?? null;

/** Another device cannot open "localhost", so the LAN address of the server replaces it. */
export function shareLink(id: string, location: Pick<Location, 'origin' | 'hostname'>, info: ServerInfo | null): string {
  const base = LOCAL_HOSTS.has(location.hostname) && info?.lanAddresses[0] ? lanBaseUrl(info) : location.origin;
  return `${base}/s/${id}`;
}

export const createShare = (chatId: string): Promise<ShareSummary> => apiJson('/admin/shares', jsonInit('POST', { chatId }));

export const listShares = (signal?: AbortSignal): Promise<ShareSummary[]> => apiJson('/admin/shares', undefined, signal);

export async function revokeShare(id: string): Promise<void> {
  await apiFetch(`/admin/shares/${id}`, { method: 'DELETE' });
}

export const loadServerInfo = (): Promise<ServerInfo> => apiJson('/admin/info');

/** The public page has no API key, so this call must not use apiFetch. It would ask for a key on a 401 of another request. */
export async function loadSharedChat(id: string, signal: AbortSignal): Promise<SharedChat> {
  const response = await fetch(`/public/shares/${id}`, { signal });
  if (response.status === 404) throw new Error('This link does not exist or was revoked.');
  if (!response.ok) throw new Error(`The page could not load (HTTP ${response.status}).`);
  return (await response.json()) as SharedChat;
}
