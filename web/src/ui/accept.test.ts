import { describe, expect, it } from 'vitest';
import { filterByAccept } from './accept.js';

const files = [
  { name: 'model.GGUF', type: '' },
  { name: 'notes.txt', type: 'text/plain' },
  { name: 'photo.png', type: 'image/png' },
];

describe('filterByAccept', () => {
  it('allows everything without a rule', () => {
    expect(filterByAccept(files, undefined)).toHaveLength(3);
    expect(filterByAccept(files, ' ')).toHaveLength(3);
  });
  it('matches extensions without case, mime types and wildcards', () => {
    expect(filterByAccept(files, '.gguf').map((f) => f.name)).toEqual(['model.GGUF']);
    expect(filterByAccept(files, 'text/plain, .gguf').map((f) => f.name)).toEqual(['model.GGUF', 'notes.txt']);
    expect(filterByAccept(files, 'image/*').map((f) => f.name)).toEqual(['photo.png']);
  });
});
