import { describe, expect, it } from 'vitest';
import { buildExamples } from './endpoints.js';

describe('buildExamples', () => {
  it('adds an auth header only when auth is on', () => {
    expect(buildExamples('http://x:1', true).generate).toContain('Bearer <API_KEY>');
    expect(buildExamples('http://x:1', false).generate).not.toContain('Authorization');
    expect(buildExamples('http://x:1', false).python).toContain('not-needed');
  });

  it('uses the base URL', () => {
    expect(buildExamples('http://x:1', false).chat).toContain('http://x:1/api/chat');
  });
});
