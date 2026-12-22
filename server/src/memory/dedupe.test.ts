import { describe, expect, it } from 'vitest';
import { dedupeFacts, isDuplicate } from './dedupe.js';
import type { Memory } from './store.js';

const memory = (text: string, vector?: number[]): Memory => ({ id: text, text, createdAt: '', updatedAt: '', ...(vector && { vector }) });

describe('memory dedupe', () => {
  it('matches equal text with other case and punctuation', () => {
    expect(isDuplicate('User likes Python.', null, [memory('user likes python')])).toBe(true);
    expect(isDuplicate('User likes Rust', null, [memory('user likes python')])).toBe(false);
  });

  it('uses embeddings when both sides have a vector', () => {
    const existing = [memory('The user lives in Lahore', [1, 0, 0])];
    expect(isDuplicate('Lives in Lahore city', [0.99, 0.05, 0], existing)).toBe(true);
    expect(isDuplicate('Likes tea', [0, 1, 0], existing)).toBe(false);
  });

  it('drops duplicates inside one batch too', () => {
    const result = dedupeFacts([{ text: 'Likes tea', vector: null }, { text: 'likes tea.', vector: null }, { text: 'Owns a cat', vector: null }], []);
    expect(result.map((r) => r.text)).toEqual(['Likes tea', 'Owns a cat']);
  });
});
