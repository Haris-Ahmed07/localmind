const CHARS_PER_TOKEN = 4;
const CHUNK_TOKENS = 800;
const OVERLAP_TOKENS = 100;
const BREAKS = ['\n\n', '\n', '. ', ' '];

export interface ChunkOptions {
  chunkTokens?: number;
  overlapTokens?: number;
}

/** Cuts at the last paragraph, line, sentence or word break in the last fifth of the window. */
function cutPoint(text: string, start: number, hardEnd: number): number {
  if (hardEnd >= text.length) return text.length;
  const floor = start + Math.floor((hardEnd - start) * 0.8);
  for (const mark of BREAKS) {
    const found = text.lastIndexOf(mark, hardEnd - mark.length);
    if (found >= floor) return found + mark.length;
  }
  return hardEnd;
}

/** About 800 tokens per chunk with about 100 tokens of overlap. Token size is estimated from characters. */
export function chunkText(text: string, { chunkTokens = CHUNK_TOKENS, overlapTokens = OVERLAP_TOKENS }: ChunkOptions = {}): string[] {
  const size = chunkTokens * CHARS_PER_TOKEN;
  const overlap = Math.min(overlapTokens * CHARS_PER_TOKEN, Math.floor(size / 2));
  const clean = text.replace(/\r\n/g, '\n').trim();
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    const end = cutPoint(clean, start, start + size);
    const piece = clean.slice(start, end).trim();
    if (piece !== '') chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}
