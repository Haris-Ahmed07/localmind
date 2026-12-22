import { describe, expect, it } from 'vitest';
import { isEmbeddingOnly } from './useModels.js';

describe('isEmbeddingOnly', () => {
  it('flags a model that only embeds', () => {
    expect(isEmbeddingOnly(['embedding'])).toBe(true);
  });

  it('keeps chat models', () => {
    expect(isEmbeddingOnly(['completion', 'tools', 'thinking'])).toBe(false);
    expect(isEmbeddingOnly([])).toBe(false);
  });

  it('keeps a model that both chats and embeds', () => {
    expect(isEmbeddingOnly(['completion', 'embedding'])).toBe(false);
  });
});
