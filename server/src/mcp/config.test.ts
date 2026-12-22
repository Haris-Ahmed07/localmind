import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { configToJson, mergeServers, McpStore, McpValidationError, parseImport, validateMcpConfig } from './config.js';
import { MASK, maskConfig, maskUrl, restoreMasked, scrubSecrets } from './mask.js';
import { exposedToolName, sanitizePart } from './toolNames.js';

const desktop = {
  mcpServers: {
    filesystem: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'D:\\Projects\\My Files'] },
    github: { command: 'npx', args: ['-y', 'x'], env: { GITHUB_TOKEN: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', LOG_LEVEL: 'info' } },
    remote: { url: 'https://example.com/mcp?api_key=abc123456&mode=fast', headers: { Authorization: 'Bearer abc', 'X-Mode': 'fast' } },
  },
};

describe('validateMcpConfig', () => {
  it('reads the Claude Desktop shape', () => {
    const config = validateMcpConfig(desktop);
    expect(config.servers.map((s) => s.name)).toEqual(['filesystem', 'github', 'remote']);
    expect(config.servers[0]).toMatchObject({ enabled: true, timeoutS: null, disabledTools: [], transport: { kind: 'stdio', command: 'npx', cwd: null, env: {} } });
    expect(config.servers[0]?.transport).toMatchObject({ args: ['-y', '@modelcontextprotocol/server-filesystem', 'D:\\Projects\\My Files'] });
    expect(config.servers[2]?.transport.kind).toBe('http');
  });

  it('round trips through the file shape', () => {
    const config = validateMcpConfig({ mcpServers: { a: { command: 'uvx', args: ['x'], enabled: false, disabledTools: ['t'], timeoutS: 5, cwd: 'C:\\x y' } } });
    expect(validateMcpConfig(configToJson(config))).toEqual(config);
  });

  it.each([
    [{ mcpServers: { a: {} } }, /either "command"/],
    [{ mcpServers: { a: { command: 'x', url: 'http://x' } } }, /either "command"/],
    [{ mcpServers: { a: { url: 'ftp://x' } } }, /http/],
    [{ mcpServers: { a: { command: 'x', args: [1] } } }, /args/],
    [{ mcpServers: { a: { command: 'x', env: { 'BAD NAME': 'x' } } } }, /invalid name/],
    [{ mcpServers: { a: { url: 'http://x', headers: { H: 'a\nb' } } } }, /single line/],
    [{ mcpServers: { a: { command: 'x', timeoutS: 0 } } }, /timeoutS/],
    [{ mcpServers: { a: { command: 'x', enabled: 'yes' } } }, /enabled/],
    [{ mcpServers: { '../a': { command: 'x' } } }, /name/],
    [{ mcpServers: { 'my server': { command: 'x' }, 'my_server': { command: 'y' } } }, /same tool prefix/],
    [[], /JSON object/],
  ])('rejects %j', (input, message) => {
    expect(() => validateMcpConfig(input)).toThrow(McpValidationError);
    expect(() => validateMcpConfig(input)).toThrow(message);
  });

  it('accepts numbers in env, as people paste them', () => {
    const config = validateMcpConfig({ mcpServers: { a: { command: 'x', env: { PORT: 8080 } } } });
    expect(config.servers[0]?.transport).toMatchObject({ env: { PORT: '8080' } });
  });
});

describe('parseImport', () => {
  it('reads a full Claude Desktop file, as text or object', () => {
    expect(parseImport(JSON.stringify(desktop)).map((s) => s.name)).toEqual(['filesystem', 'github', 'remote']);
    expect(parseImport(desktop)).toHaveLength(3);
  });

  it('reads the inner server map', () => {
    expect(parseImport({ time: { command: 'uvx', args: ['mcp-server-time'] } })[0]?.name).toBe('time');
  });

  it('explains bad input', () => {
    expect(() => parseImport('{nope')).toThrow(/not valid JSON/);
    expect(() => parseImport({ mcpServers: {} })).toThrow(/No server/);
    expect(() => parseImport({ command: 'npx' })).toThrow(McpValidationError);
  });

  it('merges by name and keeps the others', () => {
    const current = validateMcpConfig({ mcpServers: { a: { command: 'old' }, b: { command: 'b' } } }).servers;
    const merged = mergeServers(current, parseImport({ a: { command: 'new' }, c: { command: 'c' } }));
    expect(merged.servers.map((s) => [s.name, s.transport.kind === 'stdio' ? s.transport.command : ''])).toEqual([['b', 'b'], ['a', 'new'], ['c', 'c']]);
  });
});

describe('secret masking', () => {
  const config = validateMcpConfig(desktop);

  it('masks secret looking env and header values and keeps the rest', () => {
    const masked = maskConfig(config);
    expect(masked.servers[1]?.transport).toMatchObject({ env: { GITHUB_TOKEN: MASK, LOG_LEVEL: 'info' } });
    expect(masked.servers[2]?.transport).toMatchObject({ headers: { Authorization: MASK, 'X-Mode': 'fast' } });
    expect(JSON.stringify(masked)).not.toMatch(/ghp_|abc123456|Bearer abc/);
  });

  it('masks secret query values, user info and flag values in args', () => {
    expect(maskUrl('https://u:p@example.com/mcp?token=zzz&a=1')).not.toMatch(/zzz|u:p/);
    expect(maskUrl('https://example.com/mcp?a=1')).toContain('a=1');
    const server = validateMcpConfig({ mcpServers: { a: { command: 'x', args: ['--api-key=sekret', '--token', 'sekret2', '--port', '80'] } } }).servers[0];
    expect(JSON.stringify(maskConfig({ servers: server ? [server] : [] }))).not.toMatch(/sekret/);
    expect(JSON.stringify(maskConfig({ servers: server ? [server] : [] }))).toContain('80');
  });

  it('keeps the stored secret when the dashboard sends the mask back', () => {
    const old = config.servers[1];
    const sent = maskConfig(config).servers[1];
    if (!old || !sent) throw new Error('missing');
    const restored = restoreMasked({ ...sent, enabled: false }, old);
    expect(restored.transport).toMatchObject({ env: { GITHUB_TOKEN: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789' } });
    expect(restored.enabled).toBe(false);
    const oldHttp = config.servers[2];
    const sentHttp = maskConfig(config).servers[2];
    if (!oldHttp || !sentHttp) throw new Error('missing');
    expect(restoreMasked(sentHttp, oldHttp).transport).toEqual(oldHttp.transport);
  });

  it('takes a changed value as it is', () => {
    const old = config.servers[1];
    if (!old) throw new Error('missing');
    const next = { ...old, transport: { ...old.transport, env: { GITHUB_TOKEN: 'new-value-new-value-new-value' } } };
    expect(restoreMasked(next, old).transport).toMatchObject({ env: { GITHUB_TOKEN: 'new-value-new-value-new-value' } });
  });

  it('removes secrets from stderr text', () => {
    const server = config.servers[1];
    if (!server) throw new Error('missing');
    expect(scrubSecrets('auth failed for ghp_abcdefghijklmnopqrstuvwxyz0123456789', server)).toBe(`auth failed for ${MASK}`);
  });
});

describe('tool names', () => {
  it('sanitizes for Ollama', () => {
    expect(sanitizePart('read file/v2.0')).toBe('read_file_v2_0');
    expect(sanitizePart('日本語')).toBe('x');
    expect(exposedToolName('My Server', 'get-time', new Set())).toBe('mcp__My_Server__get-time');
  });

  it('keeps 64 characters and makes names unique', () => {
    const long = 't'.repeat(100);
    const first = exposedToolName('srv', long, new Set());
    expect(first).toHaveLength(64);
    const second = exposedToolName('srv', long, new Set([first]));
    expect(second).toHaveLength(64);
    expect(second).not.toBe(first);
    expect(second.endsWith('_2')).toBe(true);
    expect(exposedToolName('a'.repeat(60), 'x', new Set()).length).toBeLessThanOrEqual(64);
  });
});

describe('McpStore', () => {
  it('writes atomically, validates, and reads again', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'mcp-')), 'sub', 'mcp.json');
    const store = new McpStore(file);
    expect(store.get().servers).toEqual([]);
    await store.update(() => validateMcpConfig(desktop));
    expect(Object.keys((JSON.parse(readFileSync(file, 'utf8')) as { mcpServers: object }).mcpServers)).toEqual(['filesystem', 'github', 'remote']);
    expect(new McpStore(file).get().servers).toHaveLength(3);
    await expect(store.update(() => ({ servers: [...store.get().servers, ...store.get().servers] }))).rejects.toThrow(/same tool prefix/);
    expect(store.get().servers).toHaveLength(3);
  });

  it('fails to start on a broken file, with the path in the message', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'mcp-')), 'mcp.json');
    writeFileSync(file, '{"mcpServers": {"a": {}}}');
    expect(() => new McpStore(file)).toThrow(/mcp\.json/);
  });
});
