import { describe, expect, it } from 'vitest';
import { runAgent, type ModelCaller } from '../agent/loop.js';
import { createMcpTool, formatCallResult, MAX_RESULT_CHARS } from './adapter.js';
import { ECHO_TOOL, fakeSession, textResult } from './testkit.js';
import type { McpSession } from './types.js';

const bind = (session: McpSession | null, timeoutMs = 30_000) =>
  createMcpTool({ exposedName: 'mcp__srv__echo', serverName: 'srv', tool: ECHO_TOOL, timeoutMs, session: () => session });
const context = { signal: new AbortController().signal, collections: [], runState: { webContentRead: false } };

describe('createMcpTool', () => {
  it('exposes the name, the schema and a description with the server', () => {
    const tool = bind(fakeSession());
    expect(tool.name).toBe('mcp__srv__echo');
    expect(tool.parameters).toEqual(ECHO_TOOL.inputSchema);
    expect(tool.description).toBe('[srv] Echo text');
  });

  it('uses an empty object schema when the server sends none', () => {
    const tool = createMcpTool({ exposedName: 'mcp__srv__x', serverName: 'srv', tool: { name: 'x', description: '', inputSchema: {} }, timeoutMs: 1000, session: () => null });
    expect(tool.parameters).toEqual({ type: 'object', properties: {} });
  });

  it('calls the raw tool name with the arguments', async () => {
    const session = fakeSession();
    expect(await bind(session).run({ text: 'hi' }, context)).toBe('echo hi');
    expect(session.calls).toEqual([{ name: 'echo', args: { text: 'hi' } }]);
  });

  it('fails clearly when the server is not connected', async () => {
    await expect(bind(null).run({}, context)).rejects.toThrow(/not connected/);
  });

  it('turns an MCP error result into an error', async () => {
    const session = fakeSession([ECHO_TOOL], async () => ({ content: [{ type: 'text', text: 'bad path' }], isError: true }));
    await expect(bind(session).run({}, context)).rejects.toThrow('bad path');
  });

  it('times out a call that does not answer', async () => {
    const session = fakeSession([ECHO_TOOL], () => new Promise(() => undefined));
    await expect(bind(session, 30).run({}, context)).rejects.toThrow(/timed out after 0.03 s/);
  });

  it('passes a cancel to the call', async () => {
    let seen: AbortSignal | undefined;
    const session = fakeSession([ECHO_TOOL], (_n, _a, signal) => {
      seen = signal;
      return new Promise(() => undefined);
    });
    const controller = new AbortController();
    const running = bind(session).run({}, { ...context, signal: controller.signal });
    controller.abort();
    await expect(running).rejects.toThrow(/cancelled/);
    expect(seen?.aborted).toBe(true);
  });

  it('gives the loop a little more time than its own timeout', () => {
    expect(bind(fakeSession(), 30_000).timeoutMs).toBe(31_000);
  });
});

describe('formatCallResult', () => {
  it('joins text and drops images with a note', () => {
    const text = formatCallResult({ isError: false, content: [{ type: 'text', text: 'a' }, { type: 'image', mimeType: 'image/png' }, { type: 'text', text: 'b' }] });
    expect(text).toBe('a\n[image omitted: image/png. The model reads text only.]\nb');
  });

  it('reads embedded resources and links', () => {
    expect(formatCallResult({ isError: false, content: [{ type: 'resource', text: 'file body' }, { type: 'resource_link', uri: 'file:///x' }] })).toBe('file body\n[resource link: file:///x]');
  });

  it('falls back to structured content, then to a note', () => {
    expect(formatCallResult({ isError: false, content: [], structuredContent: { n: 1 } })).toBe('{"n":1}');
    expect(formatCallResult({ isError: false, content: [] })).toBe('(no output)');
  });

  it('caps long output and says so', () => {
    const text = formatCallResult(textResult('x'.repeat(50_000)));
    expect(text.length).toBe(MAX_RESULT_CHARS);
    expect(text).toMatch(/Output cut: \d+ more characters/);
    expect(formatCallResult(textResult('y'.repeat(MAX_RESULT_CHARS)))).toHaveLength(MAX_RESULT_CHARS);
  });
});

describe('MCP tool in the agent loop', () => {
  it('runs through runAgent, marks web content, and shows errors to the model', async () => {
    const good = bind(fakeSession());
    const failing = createMcpTool({ exposedName: 'mcp__srv__bad', serverName: 'srv', tool: { ...ECHO_TOOL, name: 'bad' }, timeoutMs: 20, session: () => fakeSession([ECHO_TOOL], () => new Promise(() => undefined)) });
    let step = 0;
    const call: ModelCaller = async function* () {
      step += 1;
      if (step === 1) yield { toolCalls: [{ name: 'mcp__srv__echo', arguments: { text: 'hi' } }, { name: 'mcp__srv__bad', arguments: {} }] };
      else yield { content: 'done' };
    };
    const result = await runAgent({
      call, tools: [good, failing], messages: [{ role: 'user', content: 'go' }], toolTimeoutMs: 20, totalTimeoutMs: 5000,
      signal: new AbortController().signal, context: { collections: [] }, onEvent: () => undefined,
    });
    expect(result.toolCalls.map((c) => [c.name, c.ok])).toEqual([['mcp__srv__echo', true], ['mcp__srv__bad', false]]);
    expect(result.toolCalls[0]?.result).toBe('echo hi');
    expect(result.toolCalls[1]?.result).toMatch(/timed out/);
  });
});
