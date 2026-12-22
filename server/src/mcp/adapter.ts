import type { Tool } from '../agent/tools/types.js';
import { ToolError } from '../agent/tools/types.js';
import type { JsonObject } from '../presets.js';
import { DEFAULT_CALL_TIMEOUT_S } from './config.js';
import type { McpCallResult, McpSession, McpToolInfo } from './types.js';

export const MAX_RESULT_CHARS = 20_000;
const MAX_DESCRIPTION_CHARS = 1000;
const EMPTY_SCHEMA: JsonObject = { type: 'object', properties: {} };

export interface McpToolBinding {
  exposedName: string;
  serverName: string;
  tool: McpToolInfo;
  timeoutMs: number;
  /** The live session of the server at call time. Null while it reconnects. */
  session: () => McpSession | null;
}

export const callTimeoutMs = (timeoutS: number | null): number => (timeoutS ?? DEFAULT_CALL_TIMEOUT_S) * 1000;

function blockText(block: McpCallResult['content'][number]): string {
  switch (block.type) {
    case 'text': return block.text ?? '';
    case 'image': return `[image omitted${block.mimeType ? `: ${block.mimeType}` : ''}. The model reads text only.]`;
    case 'audio': return `[audio omitted${block.mimeType ? `: ${block.mimeType}` : ''}]`;
    case 'resource': return block.text ?? `[resource: ${block.uri ?? 'unknown'}]`;
    case 'resource_link': return `[resource link: ${block.uri ?? 'unknown'}]`;
    default: return `[${block.type} content omitted]`;
  }
}

/** Joins the text blocks. Images and other binary content become a short note. The result stays under the cap. */
export function formatCallResult(result: McpCallResult): string {
  const parts = result.content.map(blockText).filter((part) => part !== '');
  if (parts.length === 0 && result.structuredContent !== undefined) parts.push(JSON.stringify(result.structuredContent));
  const joined = parts.join('\n');
  if (joined.length <= MAX_RESULT_CHARS) return joined === '' ? '(no output)' : joined;
  const note = `\n[Output cut: ${joined.length - MAX_RESULT_CHARS} more characters were dropped.]`;
  return joined.slice(0, MAX_RESULT_CHARS - note.length) + note;
}

async function callWithTimeout(session: McpSession, name: string, args: JsonObject, signal: AbortSignal, timeoutMs: number): Promise<McpCallResult> {
  const guard = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.aborted ? new ToolError('The call was cancelled') : new ToolError(`The MCP tool timed out after ${timeoutMs / 1000} s`));
    guard.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([session.callTool(name, args, guard), aborted]);
  } finally {
    if (onAbort) guard.removeEventListener('abort', onAbort);
  }
}

/** Wraps one MCP tool as an agent tool. */
export function createMcpTool(binding: McpToolBinding): Tool {
  const { tool } = binding;
  const description = tool.description === '' ? `Tool "${tool.name}" of the MCP server "${binding.serverName}".` : tool.description;
  return {
    name: binding.exposedName,
    description: `[${binding.serverName}] ${description}`.slice(0, MAX_DESCRIPTION_CHARS),
    parameters: tool.inputSchema.type === 'object' ? tool.inputSchema : EMPTY_SCHEMA,
    // Leaves a little room, so this adapter reports its own timeout first.
    timeoutMs: binding.timeoutMs + 1000,
    run: async (args, context) => {
      const session = binding.session();
      if (!session) throw new ToolError(`The MCP server "${binding.serverName}" is not connected`);
      const result = await callWithTimeout(session, tool.name, args, context.signal, binding.timeoutMs);
      const text = formatCallResult(result);
      if (result.isError) throw new ToolError(text);
      return text;
    },
  };
}
