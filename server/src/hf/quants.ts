import { isPlainObject } from '../presets.js';

const GIB = 1024 ** 3;
/** An 8 GB card also holds the context cache, so a file must stay under about 7 GB to load fully. */
const FIT_VRAM_BYTES = 7 * GIB;
/** 8 GB VRAM + 32 GB RAM, minus about 10 GB for the system and the context cache. */
const FIT_PARTIAL_BYTES = 30 * GIB;

export type Fit = 'fits' | 'partial' | 'too-big';

export interface Quant {
  tag: string;
  sizeBytes: number;
  files: number;
  fit: Fit;
  /** The name to paste into the Pull tab. */
  pullName: string;
}

const QUANT_TAG = /(?:^|[-_.])((?:UD-)?(?:IQ|Q)\d+(?:_[A-Z0-9]+)*|BF16|F16|F32)$/i;
const SHARD_SUFFIX = /-\d{5}-of-\d{5}$/i;

export function fitOf(sizeBytes: number): Fit {
  if (sizeBytes < FIT_VRAM_BYTES) return 'fits';
  return sizeBytes <= FIT_PARTIAL_BYTES ? 'partial' : 'too-big';
}

/** "dir/Qwen3-4B-UD-Q4_K_XL-00001-of-00002.gguf" gives "UD-Q4_K_XL". Null when there is no quant tag. */
export function quantTagOf(filePath: string): string | null {
  const base = filePath.split('/').pop() ?? '';
  if (!/\.gguf$/i.test(base)) return null;
  const stem = base.slice(0, -'.gguf'.length).replace(SHARD_SUFFIX, '');
  return QUANT_TAG.exec(stem)?.[1]?.toUpperCase() ?? null;
}

/**
 * Reads the "siblings" of the Hugging Face model API. Split files of one quant are summed.
 * The projector files of vision models (mmproj) are not models, so they stay out.
 */
export function parseQuants(owner: string, repo: string, siblings: unknown): Quant[] {
  const groups = new Map<string, { sizeBytes: number; files: number }>();
  for (const item of Array.isArray(siblings) ? siblings : []) {
    if (!isPlainObject(item) || typeof item.rfilename !== 'string' || typeof item.size !== 'number') continue;
    if (/mmproj/i.test(item.rfilename)) continue;
    const tag = quantTagOf(item.rfilename);
    if (tag === null) continue;
    const group = groups.get(tag) ?? { sizeBytes: 0, files: 0 };
    groups.set(tag, { sizeBytes: group.sizeBytes + item.size, files: group.files + 1 });
  }
  return [...groups]
    .map(([tag, { sizeBytes, files }]): Quant => ({ tag, sizeBytes, files, fit: fitOf(sizeBytes), pullName: `hf.co/${owner}/${repo}:${tag}` }))
    .sort((a, b) => a.sizeBytes - b.sizeBytes || a.tag.localeCompare(b.tag));
}
