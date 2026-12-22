const OWNER_OR_REPO = '[A-Za-z0-9][A-Za-z0-9._-]{0,95}';
const QUANT = '[A-Za-z0-9][A-Za-z0-9_.-]{0,39}';
const HF_HOST = '(?:hf\\.co|huggingface\\.co)';
const PREFIX = `^(?:https?://(?:www\\.)?)?${HF_HOST}/`;
const HF_INPUT = new RegExp(PREFIX, 'i');
const HF_NAME = new RegExp(`${PREFIX}(${OWNER_OR_REPO})/(${OWNER_OR_REPO})(?::(${QUANT}))?/?$`, 'i');
const REPO_ID = new RegExp(`^(${OWNER_OR_REPO})/(${OWNER_OR_REPO})$`);

export interface HfRepo {
  owner: string;
  repo: string;
}

export function isHfInput(raw: string): boolean {
  return HF_INPUT.test(raw.trim());
}

/**
 * Turns hf.co/..., huggingface.co/... and https://huggingface.co/... into hf.co/<user>/<repo>[:<quant>].
 * Returns null when the text has the host but not a strict user/repo[:quant] shape.
 */
export function normalizeHfName(raw: string): string | null {
  const match = HF_NAME.exec(raw.trim());
  if (!match) return null;
  const [, owner, repo, quant] = match;
  return `hf.co/${owner}/${repo}${quant ? `:${quant}` : ''}`;
}

/** Reads "user/repo", or any form that normalizeHfName accepts, into its two parts. */
export function parseHfRepo(raw: string): HfRepo | null {
  const text = raw.trim();
  // The host check comes first, so "hf.co/user" is not read as the repo "hf.co" + "user".
  const match = isHfInput(text) ? HF_NAME.exec(text) : REPO_ID.exec(text);
  return match ? { owner: match[1] ?? '', repo: match[2] ?? '' } : null;
}
