import { apiJson } from './api.js';

// The same strict shape as server/src/hf/names.ts.
const OWNER_OR_REPO = '[A-Za-z0-9][A-Za-z0-9._-]{0,95}';
const QUANT = '[A-Za-z0-9][A-Za-z0-9_.-]{0,39}';
const PREFIX = '^(?:https?://(?:www\\.)?)?(?:hf\\.co|huggingface\\.co)/';
const HF_INPUT = new RegExp(PREFIX, 'i');
const HF_NAME = new RegExp(`${PREFIX}(${OWNER_OR_REPO})/(${OWNER_OR_REPO})(?::(${QUANT}))?/?$`, 'i');

export type HfCheck = { kind: 'plain' } | { kind: 'hf'; name: string } | { kind: 'invalid'; reason: string };

/** A model name that is not from Hugging Face stays as it is. An HF name becomes hf.co/<user>/<repo>[:<quant>]. */
export function checkPullName(raw: string): HfCheck {
  const text = raw.trim();
  if (!HF_INPUT.test(text)) return { kind: 'plain' };
  const match = HF_NAME.exec(text);
  if (!match) return { kind: 'invalid', reason: 'Use hf.co/<user>/<repo> or hf.co/<user>/<repo>:<quant>.' };
  return { kind: 'hf', name: `hf.co/${match[1]}/${match[2]}${match[3] ? `:${match[3]}` : ''}` };
}

/** The "user/repo" part of an HF name, or null. */
export function repoOf(name: string): string | null {
  const match = HF_NAME.exec(name.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

export type Fit = 'fits' | 'partial' | 'too-big';

export interface Quant {
  tag: string;
  sizeBytes: number;
  files: number;
  fit: Fit;
  pullName: string;
}

export const FIT_LABEL: Record<Fit, string> = {
  fits: 'fits in 8 GB VRAM',
  partial: 'partial offload to RAM (slower)',
  'too-big': 'too big for 8 GB VRAM + 32 GB RAM',
};

export const loadQuants = (repo: string, signal?: AbortSignal): Promise<{ repo: string; quants: Quant[] }> =>
  apiJson(`/admin/hf/quants?repo=${encodeURIComponent(repo)}`, undefined, signal);
