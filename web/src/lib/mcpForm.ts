import type { ToolOption } from './agentApi.js';
import type { McpPreset, McpServerJson, McpServers, McpServerStatus } from './mcpApi.js';

/** The edit form keeps lists as text. One value per line. */
export interface McpFormState {
  transport: 'stdio' | 'http';
  command: string;
  args: string;
  env: string;
  cwd: string;
  url: string;
  headers: string;
  timeoutS: number | null;
}

export const EMPTY_FORM: McpFormState = { transport: 'stdio', command: '', args: '', env: '', cwd: '', url: '', headers: '', timeoutS: null };

const lines = (text: string): string[] => text.split(/\r?\n/).filter((line) => line.trim() !== '');

function toRecord(text: string, separator: string, label: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of lines(text)) {
    const at = line.indexOf(separator);
    if (at < 1) throw new Error(`Write each ${label} as NAME${separator}value. Problem line: ${line}`);
    result[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return result;
}

const fromRecord = (record: Record<string, string> | undefined, separator: string): string =>
  Object.entries(record ?? {}).map(([key, value]) => `${key}${separator}${value}`).join('\n');

/** Builds the server JSON from the form. The enabled and disabledTools values stay as they were. */
export function formToServer(form: McpFormState, keep: Pick<McpServerJson, 'enabled' | 'disabledTools'>): McpServerJson {
  const common: McpServerJson = {
    ...(keep.enabled !== undefined && { enabled: keep.enabled }),
    ...(keep.disabledTools && keep.disabledTools.length > 0 && { disabledTools: keep.disabledTools }),
    ...(form.timeoutS !== null && { timeoutS: form.timeoutS }),
  };
  if (form.transport === 'http') return { url: form.url.trim(), headers: toRecord(form.headers, ':', 'header'), ...common };
  return {
    command: form.command.trim(), args: lines(form.args), env: toRecord(form.env, '=', 'variable'),
    ...(form.cwd.trim() !== '' && { cwd: form.cwd.trim() }), ...common,
  };
}

export function serverToForm(server: McpServerJson): McpFormState {
  return {
    transport: server.url !== undefined ? 'http' : 'stdio',
    command: server.command ?? '', args: (server.args ?? []).join('\n'), env: fromRecord(server.env, '='), cwd: server.cwd ?? '',
    url: server.url ?? '', headers: fromRecord(server.headers, ': '), timeoutS: server.timeoutS ?? null,
  };
}

/** A preset as a server entry. A folder goes last, as the filesystem server expects. */
export function presetToServer(preset: McpPreset, folder: string): McpServerJson {
  return { command: preset.command, args: preset.needsFolder ? [...preset.args, folder.trim()] : [...preset.args], env: {}, enabled: true };
}

/** The command a user would type, for display. Args with spaces get quotes. */
export function commandLine(server: McpServerJson): string {
  if (server.url !== undefined) return server.url;
  return [server.command ?? '', ...(server.args ?? [])].map((part) => (/\s/.test(part) ? `"${part}"` : part)).join(' ');
}

export function stateLabel(status: McpServerStatus | undefined): string {
  switch (status?.state) {
    case 'connected': return 'Connected';
    case 'connecting': return 'Connecting';
    case 'error': return 'Failed';
    default: return 'Off';
  }
}

/** Changes one server and keeps the order of the others. */
export function withServer(servers: McpServers, name: string, server: McpServerJson): McpServers {
  return { ...servers, [name]: server };
}

export function withoutServer(servers: McpServers, name: string): McpServers {
  return Object.fromEntries(Object.entries(servers).filter(([key]) => key !== name));
}

export function toggledTool(server: McpServerJson, tool: string, enabled: boolean): McpServerJson {
  const off = new Set(server.disabledTools ?? []);
  if (enabled) off.delete(tool);
  else off.add(tool);
  return { ...server, disabledTools: [...off] };
}

/** The tools of the connected and starting servers, as the Chat Tools popover lists them. */
export function mcpToolOptions(statuses: McpServerStatus[]): ToolOption[] {
  return statuses.filter((server) => server.enabled).flatMap((server) =>
    server.tools.map((tool) => ({
      name: tool.exposedName,
      enabled: tool.enabled,
      unavailable: server.state === 'connected' ? null : server.state === 'connecting' ? 'Server is connecting' : 'Server is not connected',
      server: server.name,
      label: tool.name,
    })));
}
