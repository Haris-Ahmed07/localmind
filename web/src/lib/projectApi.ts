import { apiFetch, apiJson, jsonInit } from './api.js';
import { postFile } from '../pages/knowledge/api.js';

export type MemoryScope = 'global' | 'project' | 'off';

export interface ProjectOptions {
  temperature?: number;
  num_ctx?: number;
}

/** Mirrors the server. `chatCount` is added by the routes. */
export interface Project {
  id: string;
  name: string;
  /** An emoji, or the name of an icon of the app. */
  icon: string;
  description: string;
  systemPrompt: string;
  model?: string;
  think?: boolean;
  options?: ProjectOptions;
  collection?: string;
  memoryScope: MemoryScope;
  createdAt: string;
  updatedAt: string;
  chatCount: number;
}

export type ProjectInput = Pick<Project, 'name' | 'icon' | 'description' | 'systemPrompt' | 'memoryScope' | 'model' | 'think' | 'options'>;

export interface ProjectTemplate {
  id: string;
  name: string;
  icon: string;
  description: string;
  systemPrompt: string;
}

/** Same limit as the server. */
export const MAX_SYSTEM_PROMPT_CHARS = 20_000;
export type ChatChoice = 'move' | 'delete';

const segment = encodeURIComponent;

export const listProjects = (signal?: AbortSignal): Promise<Project[]> => apiJson('/agent/projects', undefined, signal);

export const createProject = (input: ProjectInput): Promise<Project> => apiJson('/agent/projects', jsonInit('POST', input));

export const updateProject = (id: string, input: ProjectInput): Promise<Project> => apiJson(`/agent/projects/${segment(id)}`, jsonInit('PUT', input));

export const listTemplates = (signal?: AbortSignal): Promise<ProjectTemplate[]> => apiJson('/agent/project-templates', undefined, signal);

/** The server refuses a project with chats until `chats` says what happens to them. */
export const deleteProject = (id: string, chats: ChatChoice): Promise<{ deletedChats: number; movedChats: number }> =>
  apiJson(`/agent/projects/${segment(id)}?chats=${chats}`, { method: 'DELETE' });

/** Moves a chat into a project, or out with null. */
export async function moveChat(chatId: string, projectId: string | null): Promise<void> {
  await apiFetch(`/agent/sessions/${segment(chatId)}/project`, jsonInit('PUT', { project_id: projectId }));
}

export const uploadProjectFile = (projectId: string, file: File, onProgress: (fraction: number) => void): Promise<{ embedded: boolean }> =>
  postFile(`/agent/projects/${segment(projectId)}/files?filename=${segment(file.name)}`, file, onProgress);
