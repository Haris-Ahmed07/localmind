import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';
import { type HfRepo } from './names.js';
import { parseQuants, type Quant } from './quants.js';

// The host is fixed. Only the validated user and repo reach the path, so a request cannot go anywhere else.
const HF_API = 'https://huggingface.co/api/models';
const TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const CACHE_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

async function readLimited(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) throw new HttpError(502, 'The Hugging Face answer is too large');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(502, 'The Hugging Face answer is too large');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** Lists the GGUF quants of a public repo. The answer is cached for 10 minutes. */
export class HfQuantClient {
  private readonly cache = new Map<string, { at: number; quants: Quant[] }>();

  constructor(private readonly fetchImpl: FetchLike = fetch, private readonly now: () => number = Date.now) {}

  async quants({ owner, repo }: HfRepo): Promise<Quant[]> {
    const key = `${owner}/${repo}`.toLowerCase();
    const cached = this.cache.get(key);
    if (cached && this.now() - cached.at < CACHE_MS) return cached.quants;
    const quants = parseQuants(owner, repo, await this.fetchSiblings(owner, repo));
    if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.delete(this.cache.keys().next().value ?? key);
    this.cache.set(key, { at: this.now(), quants });
    return quants;
  }

  private async fetchSiblings(owner: string, repo: string): Promise<unknown> {
    let response: Response;
    try {
      // redirect: 'error' keeps a redirect from leading to another host. blobs=true adds the file sizes.
      response = await this.fetchImpl(`${HF_API}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}?blobs=true`, {
        headers: { accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new HttpError(502, 'Cannot reach huggingface.co. Check the internet connection.');
    }
    if (response.status === 404 || response.status === 401) throw new HttpError(404, 'Repo not found, or it is private or gated.');
    if (!response.ok) throw new HttpError(502, `Hugging Face answered HTTP ${response.status}`);
    let data: unknown;
    try {
      data = JSON.parse(await readLimited(response));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, 'Hugging Face sent an answer that is not JSON');
    }
    return isPlainObject(data) ? data.siblings : undefined;
  }
}
