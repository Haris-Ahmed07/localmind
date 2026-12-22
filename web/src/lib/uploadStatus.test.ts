import { describe, expect, it } from 'vitest';
import { ApiError } from './api.js';
import { describeUpload, hasUnembedded, isUploading, uploadErrorMessage, type UploadResult, type UploadState } from './uploadStatus.js';

const result = (embedded: boolean): UploadResult => ({ docId: 'd', name: 'a.pdf', chars: 10, chunks: 3, preview: '', embedded });

describe('describeUpload', () => {
  it('shows progress while uploading', () => {
    expect(describeUpload({ status: 'uploading' }).tone).toBe('busy');
  });

  it('warns when the file is not embedded yet', () => {
    const view = describeUpload({ status: 'done', result: result(false) });
    expect(view.tone).toBe('warn');
    expect(view.detail).toMatch(/embedding model/);
  });

  it('is ready when embedded', () => {
    expect(describeUpload({ status: 'done', result: result(true) }).label).toBe('Ready');
  });

  it('carries the error text', () => {
    expect(describeUpload({ status: 'error', message: 'No text layer' })).toMatchObject({ tone: 'error', detail: 'No text layer' });
  });
});

describe('uploadErrorMessage', () => {
  it('explains a busy session and a large file', () => {
    expect(uploadErrorMessage(new ApiError(409, 'busy'))).toMatch(/busy/);
    expect(uploadErrorMessage(new ApiError(413, 'big'))).toMatch(/too large/);
  });

  it('keeps the server text for a PDF without text', () => {
    expect(uploadErrorMessage(new ApiError(422, 'The PDF has no text layer.'))).toBe('The PDF has no text layer.');
  });
});

describe('state helpers', () => {
  const states: UploadState[] = [{ status: 'done', result: result(false) }, { status: 'uploading' }];
  it('detects a running upload and unembedded files', () => {
    expect(isUploading(states)).toBe(true);
    expect(hasUnembedded(states)).toBe(true);
    expect(isUploading([])).toBe(false);
  });
});
