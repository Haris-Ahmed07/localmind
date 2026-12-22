import { describe, expect, it } from 'vitest';
import { HfQuantClient, type FetchLike } from './client.js';
import { isHfInput, normalizeHfName, parseHfRepo } from './names.js';
import { fitOf, parseQuants, quantTagOf } from './quants.js';

const GIB = 1024 ** 3;

describe('normalizeHfName', () => {
  it.each([
    ['hf.co/unsloth/Qwen3-4B-GGUF', 'hf.co/unsloth/Qwen3-4B-GGUF'],
    ['hf.co/unsloth/Qwen3-4B-GGUF:Q4_K_M', 'hf.co/unsloth/Qwen3-4B-GGUF:Q4_K_M'],
    ['huggingface.co/unsloth/Qwen3-4B-GGUF:IQ4_XS', 'hf.co/unsloth/Qwen3-4B-GGUF:IQ4_XS'],
    ['https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF', 'hf.co/bartowski/Llama-3.2-3B-Instruct-GGUF'],
    ['  http://www.huggingface.co/a/b/  ', 'hf.co/a/b'],
    ['HF.CO/a/b:UD-Q4_K_XL', 'hf.co/a/b:UD-Q4_K_XL'],
  ])('accepts %s', (input, expected) => {
    expect(normalizeHfName(input)).toBe(expected);
  });

  it.each([
    'hf.co/user', 'hf.co/', 'hf.co/a/b/c', 'hf.co/a/b:', 'hf.co/a/b:Q4 K', 'hf.co/a/../b', 'hf.co/-a/b', 'https://huggingface.co/a/b/tree/main',
    'https://evil.com/huggingface.co/a/b', 'https://huggingface.co.evil.com/a/b', 'ftp://huggingface.co/a/b', 'hf.co/a/b?x=1', 'hf.co/a/b#c', 'hf.co/a b/c', 'qwen3:8b', '',
  ])('rejects %s', (input) => {
    expect(normalizeHfName(input)).toBeNull();
  });

  it('tells an HF name from an Ollama name', () => {
    expect(isHfInput('hf.co/a')).toBe(true);
    expect(isHfInput('https://huggingface.co/a')).toBe(true);
    expect(isHfInput('qwen3:8b')).toBe(false);
    expect(isHfInput('library/hf.co')).toBe(false);
  });

  it('reads the repo from user/repo and from the URL forms', () => {
    expect(parseHfRepo('unsloth/Qwen3-4B-GGUF')).toEqual({ owner: 'unsloth', repo: 'Qwen3-4B-GGUF' });
    expect(parseHfRepo('hf.co/unsloth/Qwen3-4B-GGUF:Q4_K_M')).toEqual({ owner: 'unsloth', repo: 'Qwen3-4B-GGUF' });
    expect(parseHfRepo('https://huggingface.co/a/b')).toEqual({ owner: 'a', repo: 'b' });
    expect(parseHfRepo('hf.co/user')).toBeNull();
    expect(parseHfRepo('../etc/passwd')).toBeNull();
    expect(parseHfRepo('a/b/c')).toBeNull();
  });
});

describe('quant parsing', () => {
  it.each([
    ['Qwen3-4B-Q4_K_M.gguf', 'Q4_K_M'],
    ['Qwen3-4B-IQ4_XS.gguf', 'IQ4_XS'],
    ['model.Q8_0.gguf', 'Q8_0'],
    ['Qwen3-4B-UD-Q4_K_XL.gguf', 'UD-Q4_K_XL'],
    ['BF16/Qwen3-4B-BF16-00001-of-00002.gguf', 'BF16'],
    ['Llama-3.2-3B-Instruct-f16.gguf', 'F16'],
    ['Q5_K_M.gguf', 'Q5_K_M'],
    ['Qwen3-4B-Q6_K_L.gguf', 'Q6_K_L'],
  ])('reads the tag of %s', (file, tag) => {
    expect(quantTagOf(file)).toBe(tag);
  });

  it('returns null for other files', () => {
    expect(quantTagOf('README.md')).toBeNull();
    expect(quantTagOf('Qwen3-4B.gguf')).toBeNull();
    expect(quantTagOf('config.json')).toBeNull();
  });

  it('classifies by size for 8 GB VRAM and 32 GB RAM', () => {
    expect(fitOf(2 * GIB)).toBe('fits');
    expect(fitOf(7 * GIB - 1)).toBe('fits');
    expect(fitOf(7 * GIB)).toBe('partial');
    expect(fitOf(30 * GIB)).toBe('partial');
    expect(fitOf(30 * GIB + 1)).toBe('too-big');
  });

  it('sums split files, skips mmproj and non-gguf files, and sorts by size', () => {
    const quants = parseQuants('u', 'r', [
      { rfilename: 'r-Q8_0-00001-of-00002.gguf', size: 20 * GIB },
      { rfilename: 'r-Q8_0-00002-of-00002.gguf', size: 15 * GIB },
      { rfilename: 'r-Q4_K_M.gguf', size: 3 * GIB },
      { rfilename: 'r-Q5_K_M.gguf', size: 8 * GIB },
      { rfilename: 'mmproj-F16.gguf', size: 1 * GIB },
      { rfilename: 'README.md', size: 10 },
      { rfilename: 'r-IQ4_XS.gguf' },
      'junk',
    ]);
    expect(quants.map((q) => [q.tag, q.fit, q.files])).toEqual([['Q4_K_M', 'fits', 1], ['Q5_K_M', 'partial', 1], ['Q8_0', 'too-big', 2]]);
    expect(quants[0]?.pullName).toBe('hf.co/u/r:Q4_K_M');
    expect(parseQuants('u', 'r', undefined)).toEqual([]);
  });
});

describe('HfQuantClient', () => {
  const body = JSON.stringify({ siblings: [{ rfilename: 'r-Q4_K_M.gguf', size: 3 * GIB }] });
  const reply = (text: string, status = 200): Response => new Response(text, { status, headers: { 'content-type': 'application/json' } });

  it('asks the fixed host with a timeout and no redirects, and caches for 10 minutes', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl: FetchLike = async (url, init) => { calls.push({ url, init }); return reply(body); };
    let now = 1_000;
    const client = new HfQuantClient(fetchImpl, () => now);
    await client.quants({ owner: 'u', repo: 'r' });
    now += 9 * 60 * 1000;
    expect((await client.quants({ owner: 'u', repo: 'r' }))[0]?.tag).toBe('Q4_K_M');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://huggingface.co/api/models/u/r?blobs=true');
    expect(calls[0]?.init.redirect).toBe('error');
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
    now += 2 * 60 * 1000;
    await client.quants({ owner: 'u', repo: 'r' });
    expect(calls).toHaveLength(2);
  });

  it('turns failures into clear errors', async () => {
    const make = (impl: FetchLike): HfQuantClient => new HfQuantClient(impl);
    await expect(make(async () => reply('', 404)).quants({ owner: 'u', repo: 'r' })).rejects.toMatchObject({ status: 404 });
    await expect(make(async () => reply('', 500)).quants({ owner: 'u', repo: 'r' })).rejects.toMatchObject({ status: 502 });
    await expect(make(async () => { throw new Error('offline'); }).quants({ owner: 'u', repo: 'r' })).rejects.toMatchObject({ status: 502 });
    await expect(make(async () => reply('not json')).quants({ owner: 'u', repo: 'r' })).rejects.toMatchObject({ status: 502 });
  });

  it('stops an answer that is too large', async () => {
    const huge = reply('x'.repeat(3 * 1024 * 1024));
    await expect(new HfQuantClient(async () => huge).quants({ owner: 'u', repo: 'r' })).rejects.toThrow(/too large/);
  });
});
