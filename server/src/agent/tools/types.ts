import { MCP_TOOL_PREFIX } from '../../mcp/toolNames.js';
import type { JsonObject } from '../../presets.js';
import type { MemoryScope } from '../../projects.js';

export interface ToolContext {
  signal: AbortSignal;
  /** Knowledge collections the caller allows. Empty means all. */
  collections: string[];
  /** The project of the chat. Memory tools use it for tags and for the scope of a search. */
  project?: { id: string; memoryScope: MemoryScope };
  /** State of one agent run. The loop owns it. */
  runState: RunState;
  /** A short status text for the user while the tool works. */
  progress?: (text: string) => void;
}

export interface RunState {
  /** True after fetch_url or web_search ran in this run. Web text can carry injected instructions. */
  webContentRead: boolean;
}

/** A project with the memory scope "off" does not get these tools. */
export const MEMORY_TOOLS: ReadonlySet<string> = new Set(['memory_save', 'memory_search']);

const WEB_CONTENT_TOOLS: ReadonlySet<string> = new Set(['fetch_url', 'web_search', 'deep_research']);

/** Web tools and MCP tools return text from outside. That text can carry injected instructions. */
export const readsExternalContent = (toolName: string): boolean => WEB_CONTENT_TOOLS.has(toolName) || toolName.startsWith(MCP_TOOL_PREFIX);

export interface Tool {
  name: string;
  description: string;
  /** JSON schema of the arguments. */
  parameters: JsonObject;
  /** Own time limit in ms. Without it the harness setting applies. */
  timeoutMs?: number;
  run: (args: JsonObject, context: ToolContext) => Promise<string>;
}

export class ToolError extends Error {}

/** The address or URL is not allowed (SSRF guard). Callers must not retry it another way. */
export class BlockedUrlError extends ToolError {}

export function stringArg(args: JsonObject, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.trim() === '') throw new ToolError(`Argument "${key}" must be a non-empty string`);
  return value;
}

export function ollamaToolDefinition(tool: Tool): JsonObject {
  return { type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } };
}
