import { describe, expect, it } from 'vitest';
import { McpValidationError } from './config.js';
import { MASK, maskArgs, maskServer, restoreMasked, scrubSecrets } from './mask.js';
import type { McpServerConfig } from './types.js';

const stdio = (args: string[], env: Record<string, string> = {}): McpServerConfig => ({
  name: 's', enabled: true, disabledTools: [], timeoutS: null, transport: { kind: 'stdio', command: 'x', args, env, cwd: null },
});

describe('mask', () => {
  it('hides URL user info and key-like query values in env values and args', () => {
    const server = maskServer(stdio(['--db=postgres://admin:hunter2pw@db/x', 'https://h/?api_key=abc', 'plain'], { DB: 'postgres://u:pw1234@h/d', URL: 'https://h/p?token=zzz' }));
    expect(server.transport).toMatchObject({ args: [`--db=${MASK}`, MASK, 'plain'], env: { DB: MASK, URL: MASK } });
  });

  it('keeps harmless URLs and args', () => {
    expect(maskArgs(['https://example.com/a?page=2', '-y'])).toEqual(['https://example.com/a?page=2', '-y']);
  });

  it('scrubs args and URL secrets from text', () => {
    const server = stdio(['--token=abcdef123456', 'postgres://admin:hunter2pw@db/x']);
    const text = scrubSecrets('fail abcdef123456 at postgres://admin:hunter2pw@db/x pw hunter2pw', server);
    expect(text).not.toContain('abcdef123456');
    expect(text).not.toContain('hunter2pw');
  });
});

describe('restoreMasked', () => {
  it('restores each masked arg by index and keeps edited ones', () => {
    const old = stdio(['--token=secret-value-1', 'a', '--key', 'secret-value-2']);
    const next = stdio([`--token=${MASK}`, 'changed', '--key', MASK]);
    expect(restoreMasked(next, old).transport).toMatchObject({ args: ['--token=secret-value-1', 'changed', '--key', 'secret-value-2'] });
  });

  it('refuses a mask that has no stored value', () => {
    expect(() => restoreMasked(stdio([], { API_KEY: MASK }), undefined)).toThrow(McpValidationError);
    expect(() => restoreMasked(stdio([`--token=${MASK}`]), stdio(['x']))).toThrow(McpValidationError);
  });
});
