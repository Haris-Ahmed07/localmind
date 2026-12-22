import { HttpError } from '../errors.js';
import { isChatId } from '../chats.js';
import { isPlainObject, type JsonObject } from '../presets.js';

export interface AgentOptions {
  tools?: string[];
  collections?: string[];
  memory: boolean;
  /** Search the knowledge base for the latest user message and put the passages in that turn. Off unless asked. */
  autoKnowledge: boolean;
}

export interface AgentRequest {
  model: string;
  /** Native: all messages (or only the new ones with a session). */
  messages: JsonObject[];
  stream: boolean;
  options: JsonObject;
  think?: boolean | string;
  keepAlive?: string | number;
  sessionId: string | null;
  /** The project whose role and defaults apply. With a session it must be the project of that session. */
  projectId: string | null;
  agent: AgentOptions;
}

function stringList(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) throw new HttpError(400, `"${field}" must be an array of strings`);
  return value as string[];
}

function parseAgent(raw: unknown): AgentOptions {
  if (raw === undefined) return { memory: false, autoKnowledge: false };
  if (!isPlainObject(raw)) throw new HttpError(400, '"agent" must be an object');
  if (raw.memory !== undefined && typeof raw.memory !== 'boolean') throw new HttpError(400, '"agent.memory" must be true or false');
  if (raw.autoKnowledge !== undefined && typeof raw.autoKnowledge !== 'boolean') throw new HttpError(400, '"agent.autoKnowledge" must be true or false');
  const tools = stringList(raw.tools, 'agent.tools');
  const collections = stringList(raw.collections, 'agent.collections');
  return { memory: raw.memory === true, autoKnowledge: raw.autoKnowledge === true, ...(tools && { tools }), ...(collections && { collections }) };
}

/** OpenAI messages can hold content parts. The agent reads the text and the images. */
function normalizeMessage(raw: unknown): JsonObject {
  if (!isPlainObject(raw) || typeof raw.role !== 'string') throw new HttpError(400, 'Each message needs a "role"');
  if (!Array.isArray(raw.content)) return raw;
  const parts = raw.content.filter(isPlainObject);
  const text = parts.map((p) => (typeof p.text === 'string' ? p.text : '')).filter(Boolean).join('\n');
  const images = parts.flatMap((p) => (isPlainObject(p.image_url) && typeof p.image_url.url === 'string' ? [p.image_url.url.replace(/^data:[^;]+;base64,/, '')] : []));
  return { ...raw, content: text, ...(images.length > 0 && { images }) };
}

const OPENAI_OPTION_KEYS = ['temperature', 'top_p', 'seed', 'stop'] as const;

export function parseAgentRequest(body: JsonObject, openAi: boolean): AgentRequest {
  if (typeof body.model !== 'string' || body.model === '') throw new HttpError(400, '"model" is required');
  if (body.messages !== undefined && !Array.isArray(body.messages)) throw new HttpError(400, '"messages" must be an array');
  const sessionId = body.session_id ?? null;
  if (sessionId !== null && !isChatId(sessionId)) throw new HttpError(400, '"session_id" must be a session id (UUID)');
  const projectId = body.project_id ?? null;
  if (projectId !== null && !isChatId(projectId)) throw new HttpError(400, '"project_id" must be a project id (UUID)');
  const options: JsonObject = isPlainObject(body.options) ? { ...body.options } : {};
  if (openAi) {
    for (const key of OPENAI_OPTION_KEYS) if (body[key] !== undefined) options[key] = body[key];
    const limit = body.max_tokens ?? body.max_completion_tokens;
    if (typeof limit === 'number') options.num_predict = limit;
  }
  const think = body.think;
  return {
    model: body.model,
    messages: Array.isArray(body.messages) ? body.messages.map(normalizeMessage) : [],
    // Ollama streams by default. OpenAI clients get a stream only when they ask for it.
    stream: openAi ? body.stream === true : body.stream !== false,
    options,
    ...((typeof think === 'boolean' || typeof think === 'string') && { think }),
    ...((typeof body.keep_alive === 'string' || typeof body.keep_alive === 'number') && { keepAlive: body.keep_alive }),
    sessionId,
    projectId,
    agent: parseAgent(body.agent),
  };
}
