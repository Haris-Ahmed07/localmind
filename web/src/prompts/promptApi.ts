import { apiFetch, apiJson, jsonInit } from '../lib/api.js';

export interface SavedPrompt {
  id: string;
  name: string;
  /** The slash command with its "/". */
  command: string;
  /** May hold {{selection}} and {{input}}. */
  text: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export type PromptInput = Pick<SavedPrompt, 'name' | 'command' | 'text' | 'tags'>;

export const MAX_PROMPT_TEXT = 20_000;
export const MAX_PROMPT_NAME = 80;

export const listPrompts = (signal?: AbortSignal): Promise<SavedPrompt[]> => apiJson('/admin/prompts', undefined, signal);

export const createPrompt = (input: PromptInput): Promise<SavedPrompt> => apiJson('/admin/prompts', jsonInit('POST', input));

export const updatePrompt = (id: string, input: PromptInput): Promise<SavedPrompt> => apiJson(`/admin/prompts/${id}`, jsonInit('PUT', input));

export async function deletePrompt(id: string): Promise<void> {
  await apiFetch(`/admin/prompts/${id}`, { method: 'DELETE' });
}
