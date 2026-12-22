import { describe, expect, it } from 'vitest';
import { cleanTitle } from './chatTitle.js';

describe('cleanTitle', () => {
  it('strips quotes and the final dot', () => {
    expect(cleanTitle('  "Favorite colors list." ')).toBe('Favorite colors list');
  });

  it('rejects sentences and multi-line text', () => {
    expect(cleanTitle('Okay, the user wants me to create a title of 3 to 6 words')).toBeNull();
    expect(cleanTitle('Title\nmore')).toBeNull();
    expect(cleanTitle('   ')).toBeNull();
  });
});
