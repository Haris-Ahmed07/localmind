import { describe, expect, it } from 'vitest';
import { isPdfName } from './openFile.js';

describe('isPdfName', () => {
  it('matches a pdf in any case', () => {
    expect(isPdfName('Report.PDF')).toBe(true);
  });

  it('rejects other types', () => {
    expect(isPdfName('notes.txt')).toBe(false);
    expect(isPdfName('pdf')).toBe(false);
  });
});
