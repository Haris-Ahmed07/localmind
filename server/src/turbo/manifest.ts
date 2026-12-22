import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';

const MODEL_MEDIA_TYPE = 'application/vnd.ollama.image.model';
const PROJECTOR_MEDIA_TYPE = 'application/vnd.ollama.image.projector';
const DEFAULT_REGISTRY = 'registry.ollama.ai';
const DEFAULT_NAMESPACE = 'library';
const DEFAULT_TAG = 'latest';
const NAME_PART = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const DIGEST = /^sha256:([0-9a-f]{64})$/;

export interface ModelRef {
  registry: string;
  namespace: string;
  name: string;
  tag: string;
}

export interface ResolvedModel {
  modelPath: string;
  mmprojPath: string | null;
  sizeBytes: number;
}

/** Accepts "name", "name:tag", "ns/name:tag" and "host/ns/name:tag". Every part is checked. */
export function parseModelName(input: string): ModelRef {
  if (typeof input !== 'string' || input.length > 200) throw new HttpError(400, 'Invalid model name');
  const [pathPart = '', tag = DEFAULT_TAG, ...extra] = input.split(':');
  const parts = pathPart.split('/');
  if (extra.length > 0 || parts.length > 3 || ![...parts, tag].every((part) => NAME_PART.test(part))) {
    throw new HttpError(400, `Invalid model name "${input}"`);
  }
  const name = parts.at(-1) as string;
  if (parts.length === 3) return { registry: parts[0] as string, namespace: parts[1] as string, name, tag };
  return { registry: DEFAULT_REGISTRY, namespace: parts.length === 2 ? (parts[0] as string) : DEFAULT_NAMESPACE, name, tag };
}

function insideDir(dir: string, target: string): boolean {
  const relative = path.relative(dir, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function blobPath(modelsDir: string, digest: string): string {
  const match = DIGEST.exec(digest);
  if (!match) throw new HttpError(500, `Manifest has an invalid layer digest "${digest}"`);
  const file = path.resolve(modelsDir, 'blobs', `sha256-${match[1]}`);
  if (!insideDir(modelsDir, file)) throw new HttpError(400, 'Model path is outside the Ollama models folder');
  return file;
}

function layerDigest(layers: unknown[], mediaType: string): string | null {
  for (const layer of layers) {
    if (isPlainObject(layer) && layer.mediaType === mediaType && typeof layer.digest === 'string') return layer.digest;
  }
  return null;
}

/** Finds the GGUF file (and the optional projector) of an Ollama model. No second download is needed. */
export async function resolveOllamaModel(modelsDir: string, modelName: string): Promise<ResolvedModel> {
  const ref = parseModelName(modelName);
  const root = path.resolve(modelsDir);
  const manifestPath = path.resolve(root, 'manifests', ref.registry, ref.namespace, ref.name, ref.tag);
  if (!insideDir(root, manifestPath)) throw new HttpError(400, 'Model path is outside the Ollama models folder');

  let manifest: unknown;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch {
    throw new HttpError(404, `Ollama model "${modelName}" was not found in ${root}`);
  }
  const layers = isPlainObject(manifest) && Array.isArray(manifest.layers) ? manifest.layers : [];
  const modelDigest = layerDigest(layers, MODEL_MEDIA_TYPE);
  if (modelDigest === null) throw new HttpError(404, `Model "${modelName}" has no GGUF layer`);
  const modelPath = blobPath(root, modelDigest);
  const projectorDigest = layerDigest(layers, PROJECTOR_MEDIA_TYPE);

  let sizeBytes: number;
  try {
    sizeBytes = (await stat(modelPath)).size;
  } catch {
    throw new HttpError(404, `The model file for "${modelName}" is missing: ${modelPath}`);
  }
  return { modelPath, mmprojPath: projectorDigest === null ? null : blobPath(root, projectorDigest), sizeBytes };
}
