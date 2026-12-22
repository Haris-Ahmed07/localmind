import type { JsonObject } from '../presets.js';

export interface McpStdioTransport {
  kind: 'stdio';
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string | null;
}

export interface McpHttpTransport {
  kind: 'http';
  url: string;
  headers: Record<string, string>;
}

export interface McpServerConfig {
  name: string;
  enabled: boolean;
  /** Raw tool names the user switched off. */
  disabledTools: string[];
  /** Per-call timeout in seconds. Null uses the default. */
  timeoutS: number | null;
  transport: McpStdioTransport | McpHttpTransport;
}

export interface McpConfig {
  servers: McpServerConfig[];
}

export interface McpToolInfo {
  name: string;
  description: string;
  inputSchema: JsonObject;
}

export interface McpContentBlock {
  type: string;
  text?: string;
  mimeType?: string;
  uri?: string;
}

export interface McpCallResult {
  content: McpContentBlock[];
  structuredContent?: unknown;
  isError: boolean;
}

/** A live connection to one MCP server. The SDK version is in connector.ts. */
export interface McpSession {
  listTools(signal: AbortSignal): Promise<McpToolInfo[]>;
  callTool(name: string, args: JsonObject, signal: AbortSignal): Promise<McpCallResult>;
  close(): Promise<void>;
  /** Process id of a stdio server. Null for http. */
  pid(): number | null;
}

export interface McpHooks {
  onStderr: (text: string) => void;
  /** The connection ended. The reason is null for a clean close. */
  onClose: (reason: string | null) => void;
}

export type McpConnector = (config: McpServerConfig, hooks: McpHooks, signal: AbortSignal) => Promise<McpSession>;

export type McpState = 'disabled' | 'connecting' | 'connected' | 'error';
