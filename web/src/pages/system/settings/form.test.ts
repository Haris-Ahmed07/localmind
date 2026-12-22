import { describe, expect, it } from 'vitest';
import type { HarnessSettings } from '../../../lib/harnessApi.js';
import { collectionsText, isDirty, numberOrNaN, parseCollections, patchSection } from './form.js';

const base = { queue: { maxConcurrent: 1 }, cache: { enabled: false, ttlS: 1 }, pinnedModel: '' } as unknown as HarnessSettings;

describe('isDirty', () => {
  it('is false for equal settings and true after a change', () => {
    expect(isDirty(base, structuredClone(base))).toBe(false);
    expect(isDirty(base, patchSection(base, 'cache', { enabled: true }))).toBe(true);
  });
});

describe('patchSection', () => {
  it('keeps the other keys of the section and other sections', () => {
    const next = patchSection(base, 'cache', { enabled: true });
    expect(next.cache).toEqual({ enabled: true, ttlS: 1 });
    expect(next.queue).toBe(base.queue);
  });
});

describe('collections text', () => {
  it('parses, trims, lower-cases and removes duplicates', () => {
    expect(parseCollections(' Docs, notes ,,docs')).toEqual(['docs', 'notes']);
    expect(parseCollections('')).toEqual([]);
  });
  it('round-trips', () => {
    expect(collectionsText(['a', 'b'])).toBe('a, b');
  });
});

describe('numberOrNaN', () => {
  it('turns null into NaN', () => {
    expect(Number.isNaN(numberOrNaN(null))).toBe(true);
    expect(numberOrNaN(3)).toBe(3);
  });
});
