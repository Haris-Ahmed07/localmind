import { access, readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { ollamaGet } from './ollama.js';
import { isPlainObject } from './presets.js';

export interface ModelsDirInfo {
  path: string;
  exists: boolean;
  freeBytes: number | null;
  usedBytes: number | null;
  /** True when every model of /api/tags has a manifest in the folder. */
  inSync: boolean;
}

const exists = (target: string): Promise<boolean> => access(target).then(() => true, () => false);

async function folderSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await folderSize(file);
    else if (entry.isFile()) total += (await stat(file).catch(() => null))?.size ?? 0;
  }
  return total;
}

/** "qwen3:4b" lives at manifests/registry.ollama.ai/library/qwen3/4b. "hf.co/u/r:Q4" at manifests/hf.co/u/r/Q4. */
export function manifestPathOf(modelsDir: string, name: string): string {
  const [ref = '', tag = 'latest'] = name.split(/:(?=[^/:]*$)/);
  const parts = ref.split('/');
  const segments = parts.length === 1 ? ['registry.ollama.ai', 'library', ...parts] : parts.length === 2 ? ['registry.ollama.ai', ...parts] : parts;
  return path.join(modelsDir, 'manifests', ...segments, tag);
}

export async function readModelsDir(modelsDir: string, installed: readonly string[]): Promise<ModelsDirInfo> {
  const present = await exists(modelsDir);
  const manifests = await Promise.all(installed.map((name) => exists(manifestPathOf(modelsDir, name))));
  const space = present ? await statfs(modelsDir).catch(() => null) : null;
  return {
    path: modelsDir,
    exists: present,
    freeBytes: space === null ? null : space.bavail * space.bsize,
    usedBytes: present ? await folderSize(modelsDir) : null,
    inSync: present && manifests.every(Boolean),
  };
}

export function createModelsDirRouter(modelsDir: string, ollamaUrl: string): Router {
  const router = Router();
  router.get('/models-dir', async (_req, res) => {
    const tags = await ollamaGet(ollamaUrl, '/api/tags');
    const models = isPlainObject(tags) && Array.isArray(tags.models) ? tags.models.filter(isPlainObject) : [];
    const names = models.flatMap((model) => (typeof model.name === 'string' ? [model.name] : []));
    res.json(await readModelsDir(modelsDir, names));
  });
  return router;
}
