import { describe, expect, it } from 'vitest';
import { commandLine, formToServer, mcpToolOptions, presetToServer, serverToForm, toggledTool, withoutServer } from './mcpForm.js';
import type { McpPreset } from './mcpApi.js';

describe('mcp form', () => {
  it('round trips a stdio server with a path that has spaces', () => {
    const server = { command: 'npx', args: ['-y', 'pkg', 'D:\\Projects\\My Files'], env: { A: 'b=c' }, cwd: 'E:\\x y', timeoutS: 10, enabled: true };
    expect(formToServer(serverToForm(server), { enabled: true })).toEqual(server);
  });

  it('round trips an http server', () => {
    const server = { url: 'https://x.test/mcp', headers: { Authorization: 'Bearer abc', 'X-A': 'b' } };
    expect(formToServer(serverToForm(server), {})).toEqual(server);
  });

  it('reports a bad env line', () => {
    const form = { ...serverToForm({ command: 'x' }), env: 'NOEQUALS' };
    expect(() => formToServer(form, {})).toThrow(/NAME=value/);
  });

  it('keeps the tool switches', () => {
    expect(formToServer(serverToForm({ command: 'x' }), { enabled: false, disabledTools: ['t'] })).toMatchObject({ enabled: false, disabledTools: ['t'] });
  });

  it('builds a preset with the folder as the last argument', () => {
    const preset: McpPreset = { id: 'filesystem', label: 'F', description: '', requires: 'node', needsFolder: true, command: 'npx', args: ['-y', 'pkg'], package: '' };
    expect(presetToServer(preset, ' D:\\Projects ')).toMatchObject({ command: 'npx', args: ['-y', 'pkg', 'D:\\Projects'] });
    expect(presetToServer({ ...preset, needsFolder: false }, '').args).toEqual(['-y', 'pkg']);
  });

  it('shows a command line with quotes where needed', () => {
    expect(commandLine({ command: 'npx', args: ['-y', 'D:\\Projects\\My Files'] })).toBe('npx -y "D:\\Projects\\My Files"');
    expect(commandLine({ url: 'https://x.test' })).toBe('https://x.test');
  });

  it('toggles a tool and removes a server', () => {
    expect(toggledTool({ command: 'x' }, 'a', false).disabledTools).toEqual(['a']);
    expect(toggledTool({ command: 'x', disabledTools: ['a'] }, 'a', true).disabledTools).toEqual([]);
    expect(Object.keys(withoutServer({ a: {}, b: {} }, 'a'))).toEqual(['b']);
  });
});

describe('mcpToolOptions', () => {
  const tool = { name: 'read', exposedName: 'mcp__fs__read', description: '', enabled: true };

  it('lists tools of enabled servers, grouped by server, and marks servers that are down', () => {
    const options = mcpToolOptions([
      { name: 'fs', enabled: true, state: 'connected', tools: [tool, { ...tool, name: 'write', exposedName: 'mcp__fs__write', enabled: false }], error: null, stderrTail: [] },
      { name: 'down', enabled: true, state: 'error', tools: [{ ...tool, exposedName: 'mcp__down__read' }], error: 'x', stderrTail: [] },
      { name: 'off', enabled: false, state: 'disabled', tools: [tool], error: null, stderrTail: [] },
    ]);
    expect(options).toEqual([
      { name: 'mcp__fs__read', enabled: true, unavailable: null, server: 'fs', label: 'read' },
      { name: 'mcp__fs__write', enabled: false, unavailable: null, server: 'fs', label: 'write' },
      { name: 'mcp__down__read', enabled: true, unavailable: 'Server is not connected', server: 'down', label: 'read' },
    ]);
  });
});
