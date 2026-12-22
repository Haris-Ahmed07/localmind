import type { McpCallResult, McpConnector, McpSession, McpToolInfo } from './types.js';

export const textResult = (text: string): McpCallResult => ({ content: [{ type: 'text', text }], isError: false });

export const ECHO_TOOL: McpToolInfo = { name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } };

export interface FakeSession extends McpSession {
  closed: boolean;
  calls: Array<{ name: string; args: unknown }>;
}

export function fakeSession(tools: McpToolInfo[] = [ECHO_TOOL], onCall?: (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<McpCallResult>): FakeSession {
  const session: FakeSession = {
    closed: false,
    calls: [],
    listTools: async () => tools,
    callTool: async (name, args, signal) => {
      session.calls.push({ name, args });
      return onCall ? onCall(name, args, signal) : textResult(`echo ${String(args.text)}`);
    },
    close: async () => {
      session.closed = true;
    },
    pid: () => null,
  };
  return session;
}

/** A connector that hands out the prepared results one by one. An Error is thrown as a failed connect. */
export function scriptedConnector(results: Array<FakeSession | Error>): McpConnector & { attempts: () => number } {
  let used = 0;
  const connector: McpConnector = async () => {
    const next = results[Math.min(used, results.length - 1)];
    used += 1;
    if (next === undefined || next instanceof Error) throw next ?? new Error('no result');
    return next;
  };
  return Object.assign(connector, { attempts: () => used });
}
