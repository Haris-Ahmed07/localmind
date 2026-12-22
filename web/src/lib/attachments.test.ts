import { describe, expect, it } from 'vitest';
import { MAX_DOCUMENT_BYTES, validateFile } from './attachments.js';

describe('validateFile', () => {
  it('sends documents and code files to the upload route', () => {
    expect(validateFile({ name: 'a.PY', size: 100, type: 'text/x-python' }, false)).toEqual({ ok: true, kind: 'document' });
    expect(validateFile({ name: 'report.pdf', size: 5_000_000, type: 'application/pdf' }, false)).toEqual({ ok: true, kind: 'document' });
    expect(validateFile({ name: 'a.docx', size: 1, type: '' }, false).ok).toBe(true);
  });

  it('rejects big files and unknown types', () => {
    expect(validateFile({ name: 'a.txt', size: MAX_DOCUMENT_BYTES + 1, type: 'text/plain' }, false).ok).toBe(false);
    expect(validateFile({ name: 'a.exe', size: 1, type: 'application/x-msdownload' }, false).ok).toBe(false);
    expect(validateFile({ name: 'noextension', size: 1, type: '' }, false).ok).toBe(false);
  });

  it('accepts images only for vision models', () => {
    const image = { name: 'p.png', size: 1000, type: 'image/png' };
    expect(validateFile(image, true)).toEqual({ ok: true, kind: 'image' });
    expect(validateFile(image, false).ok).toBe(false);
  });
});
