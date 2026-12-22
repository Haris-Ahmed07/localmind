import { apiJson } from './api.js';

// Mirrors server/src/modelsDir.ts.
export interface ModelsDirInfo {
  path: string;
  exists: boolean;
  freeBytes: number | null;
  usedBytes: number | null;
  inSync: boolean;
}

export const loadModelsDir = (signal?: AbortSignal): Promise<ModelsDirInfo> => apiJson<ModelsDirInfo>('/admin/models-dir', undefined, signal);
