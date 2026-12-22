import { describe, expect, it } from 'vitest';
import type { KnowledgeDoc } from './api.js';
import { chatHash, docKind, formatSize, jobView, scoreTone, uploadLabel, withProgress, type UploadItem } from './logic.js';

const item: UploadItem = { id: 1, name: 'a.pdf', state: 'waiting', fraction: 0, message: '', embedded: true };
const doc = (sessionId?: string): KnowledgeDoc => ({ id: 'd', name: 'a.pdf', chars: 1, chunks: 1, createdAt: '', embedded: true, hasFile: true, metadata: { sessionId } });

describe('docKind', () => {
  it('maps extensions to kinds', () => {
    expect(docKind('Report.PDF')).toBe('pdf');
    expect(docKind('a.docx')).toBe('document');
    expect(docKind('a.json')).toBe('data');
    expect(docKind('a.ts')).toBe('code');
    expect(docKind('a.html')).toBe('web');
    expect(docKind('README')).toBe('text');
  });
});

describe('upload status', () => {
  it('moves to embedding when all bytes are sent', () => {
    expect(withProgress(item, 0.4)).toMatchObject({ state: 'uploading', fraction: 0.4 });
    expect(withProgress(item, 1).state).toBe('embedding');
    expect(withProgress(item, 7).fraction).toBe(1);
  });
  it('writes a label', () => {
    expect(uploadLabel(withProgress(item, 0.5))).toBe('Uploading 50%');
    expect(uploadLabel({ ...item, state: 'done', embedded: false })).toMatch(/embedding model/);
    expect(uploadLabel({ ...item, state: 'error', message: 'Larger than 20 MB' })).toBe('Failed: Larger than 20 MB');
  });
});

describe('jobView', () => {
  it('is null without jobs', () => expect(jobView({ jobs: [], unembedded: 0 })).toBeNull());
  it('counts failed files as finished', () => {
    const view = jobView({ jobs: [{ id: 'j', status: 'running', total: 4, done: 1, failed: 1, errors: [] }], unembedded: 2 });
    expect(view).toMatchObject({ running: true, percent: 50 });
  });
});

describe('chatHash', () => {
  it('links only chat uploads', () => {
    expect(chatHash('chat-uploads', doc('abc'))).toBe('#/chat/abc');
    expect(chatHash('notes', doc('abc'))).toBeNull();
    expect(chatHash('chat-uploads', doc())).toBeNull();
  });
});

describe('formatSize', () => {
  it('picks a readable unit', () => {
    expect(formatSize(500)).toBe('500 B');
    expect(formatSize(90210)).toBe('88 KB');
    expect(formatSize(812345)).toBe('793 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('scoreTone', () => {
  it('grades scores', () => {
    expect(scoreTone(0.8)).toBe('success');
    expect(scoreTone(0.4)).toBe('warning');
    expect(scoreTone(0.1)).toBe('neutral');
  });
});
