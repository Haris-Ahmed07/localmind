import { apiJson, jsonInit } from './api.js';

/** One server in the Claude Desktop shape, plus the switches of this dashboard. Secret values come back masked. */
export interface McpServerJson {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  enabled?: boolean;
  disabledTools?: string[];
  timeoutS?: number;
}

export type McpServers = Record<string, McpServerJson>;

export interface McpPreset {
  id: string;
  label: string;
  description: string;
  requires: 'node' | 'uv';
  needsFolder: boolean;
  command: string;
  args: string[];
  package: string;
}

export interface McpConfigResponse {
  mcpServers: McpServers;
  presets: McpPreset[];
}

export type McpState = 'disabled' | 'connecting' | 'connected' | 'error';

export interface McpToolStatus {
  name: string;
  exposedName: string;
  description: string;
  enabled: boolean;
}

export interface McpServerStatus {
  name: string;
  enabled: boolean;
  state: McpState;
  tools: McpToolStatus[];
  error: string | null;
  stderrTail: string[];
}

export const loadMcpConfig = (signal?: AbortSignal): Promise<McpConfigResponse> => apiJson('/admin/mcp', undefined, signal);

export const loadMcpStatus = (signal?: AbortSignal): Promise<McpServerStatus[]> =>
  apiJson<{ servers: McpServerStatus[] }>('/admin/mcp/status', undefined, signal).then((data) => data.servers);

export const saveMcpServers = (mcpServers: McpServers): Promise<McpConfigResponse> => apiJson('/admin/mcp', jsonInit('PUT', { mcpServers }));

export const importMcpJson = (json: string): Promise<McpConfigResponse & { imported: string[] }> => apiJson('/admin/mcp/import', jsonInit('POST', { json }));

export const restartMcpServer = (name: string): Promise<unknown> => apiJson(`/admin/mcp/${encodeURIComponent(name)}/restart`, { method: 'POST' });
