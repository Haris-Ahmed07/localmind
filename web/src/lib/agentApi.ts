import { apiFetch, apiJson, postJson, streamNdjson } from './api.js';
import { parseSources } from './citations.js';
import type { Priority } from './chat.js';
import { mcpToolOptions } from './mcpForm.js';
import { loadMcpStatus } from './mcpApi.js';
import { openStoredFile } from './openFile.js';
import type { SourceRef, ToolCallRecord } from './chatApi.js';
import { initStream, parseChunk, reduceStream, type ChatStats, type StreamState } from './streamState.js';
import type { UploadResult } from './uploadStatus.js';

export interface ContextInfo {
  numCtx: number;
  reservedOutput: number;
  budget: number;
  promptTokens: number;
  percentOfContext: number;
  percentOfBudget: number;
  compactAtPercent: number;
  charsPerToken: number | null;
  calibrated: boolean;
  summary: string;
  summarizedCount: number;
  compactions: number;
  messageCount: number;
}

export interface ToolOption {
  name: string;
  enabled: boolean;
  /** Why a tool that is on cannot run. */
  unavailable: string | null;
  /** The MCP server of the tool. Built-in tools have none. */
  server?: string;
  /** The short tool name to show. Only MCP tools have it, because their `name` is the long `mcp__server__tool`. */
  label?: string;
}

export interface AgentSettings {
  /** Tool names. An empty list means a plain chat. */
  tools: string[];
  collections: string[];
  /** Search the knowledge base for this message. Only the dashboard Chat sends it. */
  autoKnowledge: boolean;
  /** Add memories to the prompt. Only the dashboard Chat sends it. */
  memory: boolean;
}

export interface AgentChatRequest {
  model: string;
  sessionId: string;
  message: { content: string; images?: string[] };
  options?: Record<string, unknown>;
  keepAlive?: string | number;
  think?: boolean;
  agent: AgentSettings;
}

export interface AgentHandlers {
  onContent: (text: string) => void;
  onThinking: (text: string) => void;
  onToolCall: (name: string, args: Record<string, unknown>) => void;
  onToolResult: (name: string, ok: boolean, content: string) => void;
  onToolProgress: (name: string, text: string) => void;
  onCompaction: () => void;
  onSources: (sources: SourceRef[]) => void;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/** Reads the NDJSON stream of the agent. Text chunks and events go to the handlers. */
async function readAgentStream(body: unknown, signal: AbortSignal, handlers: AgentHandlers, priority: Priority): Promise<{ state: StreamState; stats: ChatStats | null }> {
  let state = initStream(performance.now());
  await streamNdjson('/agent/api/chat', body, signal, (value) => {
    const line = asRecord(value);
    if (typeof line.error === 'string') throw new Error(line.error);
    if (line.event === 'tool_call') {
      handlers.onToolCall(String(line.name), asRecord(line.arguments));
    } else if (line.event === 'tool_progress') {
      handlers.onToolProgress(String(line.name), String(line.text ?? ''));
    } else if (line.event === 'tool_result') {
      handlers.onToolResult(String(line.name), line.ok === true, String(line.content ?? ''));
    } else if (line.event === 'sources') {
      handlers.onSources(parseSources(line.sources));
    } else if (line.event === 'compaction') {
      handlers.onCompaction();
    } else {
      const chunk = parseChunk(line);
      state = reduceStream(state, chunk, performance.now());
      if (chunk.content) handlers.onContent(chunk.content);
      if (chunk.thinking) handlers.onThinking(chunk.thinking);
    }
  }, { 'x-priority': priority });
  return { state, stats: state.stats };
}

const agentSettingsBody = (agent: AgentSettings): Record<string, unknown> => ({
  tools: agent.tools, autoKnowledge: agent.autoKnowledge, memory: agent.memory, ...(agent.collections.length > 0 && { collections: agent.collections }),
});

/** Chat through the server session: the server keeps the history and compacts it. Only the new message is sent. */
export function agentChat(
  request: AgentChatRequest,
  signal: AbortSignal,
  handlers: AgentHandlers,
  priority: Priority = 'interactive',
): Promise<{ state: StreamState; stats: ChatStats | null }> {
  const body = {
    model: request.model,
    session_id: request.sessionId,
    stream: true,
    messages: [{ role: 'user', content: request.message.content, ...(request.message.images?.length && { images: request.message.images }) }],
    ...(request.options && { options: request.options }),
    ...(request.keepAlive !== undefined && { keep_alive: request.keepAlive }),
    ...(request.think !== undefined && { think: request.think }),
    agent: agentSettingsBody(request.agent),
  };
  return readAgentStream(body, signal, handlers, priority);
}

export interface StatelessMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  images?: string[];
}

export interface StatelessChatRequest extends Omit<AgentChatRequest, 'sessionId' | 'message'> {
  /** The whole history. The server keeps nothing, so the chat session is not changed. */
  messages: StatelessMessage[];
  projectId?: string;
}

/** One answer without a session. The compare view uses it, because the answers of several models must not all go into the history. */
export function agentChatStateless(request: StatelessChatRequest, signal: AbortSignal, handlers: AgentHandlers, priority: Priority = 'interactive'): Promise<{ state: StreamState; stats: ChatStats | null }> {
  const body = {
    model: request.model,
    stream: true,
    messages: request.messages.map(({ role, content, images }) => ({ role, content, ...(images?.length && { images }) })),
    ...(request.projectId && { project_id: request.projectId }),
    ...(request.options && { options: request.options }),
    ...(request.keepAlive !== undefined && { keep_alive: request.keepAlive }),
    ...(request.think !== undefined && { think: request.think }),
    agent: agentSettingsBody(request.agent),
  };
  return readAgentStream(body, signal, handlers, priority);
}

export const getContext = (id: string, signal?: AbortSignal): Promise<ContextInfo> => apiJson(`/agent/sessions/${id}/context`, undefined, signal);

export const compactSession = (id: string): Promise<{ compacted: boolean; context: ContextInfo }> =>
  postJson(`/agent/sessions/${id}/compact`, {}, undefined, { 'x-priority': 'interactive' });

/** The tools of the harness, and the defaults for the Knowledge and Memory switches. */
export interface ChatHarness {
  tools: ToolOption[];
  autoKnowledge: boolean;
  memory: boolean;
}

interface HarnessInfo {
  tools: ToolOption[];
  settings?: { knowledge?: { autoKnowledge?: boolean }; context?: { autoMemory?: boolean } };
}

export const loadChatHarness = (signal?: AbortSignal): Promise<ChatHarness> =>
  Promise.all([
    apiJson<HarnessInfo>('/admin/harness', undefined, signal),
    // MCP is optional. When its status cannot load, the chat still gets the built-in tools.
    loadMcpStatus(signal).then(mcpToolOptions, () => []),
  ]).then(([data, mcpTools]) => ({
    tools: [...data.tools, ...mcpTools],
    autoKnowledge: data.settings?.knowledge?.autoKnowledge === true,
    memory: data.settings?.context?.autoMemory === true,
  }));

export const loadCollectionNames = (signal?: AbortSignal): Promise<string[]> =>
  apiJson<Array<{ name: string }>>('/admin/knowledge', undefined, signal).then((list) => list.map((c) => c.name));

/** Sends a file into the chat's knowledge. The raw bytes are the body. The session must exist. */
export async function uploadSessionFile(sessionId: string, file: File, signal?: AbortSignal): Promise<UploadResult> {
  const response = await apiFetch(`/agent/sessions/${sessionId}/files?filename=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
    signal,
  });
  return (await response.json()) as UploadResult;
}

/** Opens the stored file of a source. Call it from the click handler. Returns true when a blocked tab made it download. */
export const openSourceFile = (source: Pick<SourceRef, 'collection' | 'docId' | 'name'>): Promise<boolean> =>
  openStoredFile(`/admin/knowledge/${encodeURIComponent(source.collection)}/docs/${encodeURIComponent(source.docId)}/file`, source.name);

export type { ToolCallRecord };
