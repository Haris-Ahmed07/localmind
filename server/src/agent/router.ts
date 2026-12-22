import express, { Router, type Request, type Response } from 'express';
import { isChatId, NO_PROJECT, parseProjectId, type Chat, type ChatMessage, type ChatStore, type ToolCallRecord } from '../chats.js';
import { HttpError } from '../errors.js';
import { thinkIsOn } from '../harness/thinkGate.js';
import type { CapabilityCache } from '../harness/capabilities.js';
import { clientAbort, localsOf, releaseSlot } from '../harness/locals.js';
import { parsePriority, QueueFullError, type RequestQueue } from '../harness/queue.js';
import type { HarnessSettings } from '../harness/settings.js';
import { freshAttachments, injectKnowledge, type AutoKnowledge, type SourceRef } from '../knowledge/autoKnowledge.js';
import type { MemoryExtractor } from '../memory/extractor.js';
import { clientIp, harnessLogFields, requestPath, withPreset } from '../proxy.js';
import { isPlainObject, type JsonObject, type PresetStore } from '../presets.js';
import type { Project, ProjectStore } from '../projects.js';
import type { RequestLog } from '../requestLog.js';
import { runAgent, type AgentResult } from './loop.js';
import { createOllamaCaller } from './ollamaCaller.js';
import { createNativeOutput, createOpenAiOutput, type AgentOutput, type OutputEvent } from './output.js';
import { parseAgentRequest, type AgentRequest } from './request.js';
import { announceSources } from './sourcesOutput.js';
import { charsOf, sessionOf, type SessionService } from './sessionService.js';
import type { ToolRegistry } from './tools/registry.js';
import { MEMORY_TOOLS, ollamaToolDefinition } from './tools/types.js';
import { EMPTY_SESSION } from '../chats.js';

const BODY_LIMIT = '50mb';
const NS_PER_MS = 1e6;
const MAX_SESSION_PAGE = 200;

export interface AgentRouterDeps {
  chats: ChatStore;
  settings: () => HarnessSettings;
  presets: PresetStore;
  registry: ToolRegistry;
  sessions: SessionService;
  capabilities: CapabilityCache;
  queue: RequestQueue;
  extractor: MemoryExtractor;
  log: RequestLog;
  ollamaUrl: string;
  projects: ProjectStore;
  pickMemories: (query: string, projectId?: string) => Promise<string[]>;
  autoKnowledge: AutoKnowledge;
}

const TURBO_PREFIX = 'turbo/';

function sessionId(value: unknown): string {
  if (!isChatId(value)) throw new HttpError(400, 'Session id must be a UUID');
  return value;
}

function lastUserText(messages: JsonObject[]): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === 'user' && typeof message.content === 'string') return message.content;
  }
  return '';
}

function toStoredMessage(raw: JsonObject): ChatMessage {
  if (raw.role !== 'user') throw new HttpError(400, 'With a session_id, send only new "user" messages. The server keeps the history.');
  const images = Array.isArray(raw.images) ? raw.images.filter((i): i is string => typeof i === 'string') : [];
  return { role: 'user', content: typeof raw.content === 'string' ? raw.content : '', createdAt: new Date().toISOString(), ...(images.length > 0 && { images }) };
}

/** A stateless request gets the project role as its system message, unless the client sends its own. */
function withProjectRole(messages: JsonObject[], project: Project | null): JsonObject[] {
  const role = project?.systemPrompt.trim();
  if (!role || messages.some((m) => m.role === 'system')) return messages;
  return [{ role: 'system', content: role }, ...messages];
}

/** Memories are searched in the project only with the scope "project". The scope "off" turns them off. */
function memoryProjectId(project: Project | null): string | undefined {
  return project?.memoryScope === 'project' ? project.id : undefined;
}

/** Prompt that the model sees, plus where it came from. */
interface Prepared {
  prompt: JsonObject[];
  chat: Chat | null;
  compacted: boolean;
}

export function createAgentRouter(deps: AgentRouterDeps): Router {
  const router = Router();
  router.use(express.json({ limit: BODY_LIMIT }));

  async function requireToolSupport(model: string): Promise<void> {
    const capabilities = await deps.capabilities.get(model);
    if (capabilities === null) throw new HttpError(502, `Cannot read the capabilities of "${model}" from Ollama.`);
    if (!capabilities.includes('tools')) {
      throw new HttpError(400, `Model "${model}" has no "tools" capability, so the agent cannot use tools with it. Pick a model with tool support (for example qwen3), or send "agent": {"tools": []} for a plain chat.`);
    }
  }

  /** The project of the request: the project of the session, or the one that a stateless request names. */
  function projectFor(parsed: AgentRequest, stored: Chat | null): Project | null {
    if (stored === null) return parsed.projectId === null ? null : deps.projects.get(parsed.projectId);
    if (parsed.projectId !== null && parsed.projectId !== stored.projectId) {
      throw new HttpError(400, 'This session is not in that project. Move it first with PUT /agent/sessions/:id/project.');
    }
    return deps.projects.find(stored.projectId);
  }

  async function prepare(parsed: AgentRequest, stored: Chat | null, project: Project | null, options: JsonObject, presetMessages: JsonObject[], extraChars: number, signal: AbortSignal, notify: (summarized: number) => void): Promise<Prepared> {
    const memoryOn = parsed.agent.memory && project?.memoryScope !== 'off';
    if (stored === null) {
      const prompt = [...presetMessages];
      if (memoryOn) {
        const memories = await deps.pickMemories(lastUserText(prompt), memoryProjectId(project));
        if (memories.length > 0) {
          const block = `# Memories\n${memories.map((m) => `- ${m}`).join('\n')}`;
          const first = prompt[0];
          if (first?.role === 'system') prompt[0] = { ...first, content: `${String(first.content)}\n\n${block}` };
          else prompt.unshift({ role: 'system', content: block });
        }
      }
      return { prompt, chat: null, compacted: false };
    }
    let chat = stored;
    const added = parsed.messages.map(toStoredMessage);
    if (added.length === 0 && chat.messages.at(-1)?.role !== 'user') throw new HttpError(400, 'Send a new "user" message.');
    chat = { ...chat, messages: [...chat.messages, ...added] };
    let session = sessionOf(chat);
    if (session.memories === null && memoryOn) session = { ...session, memories: await deps.pickMemories(lastUserText(chat.messages.map((m) => ({ role: m.role, content: m.content }))), memoryProjectId(project)) };
    chat = { ...chat, session };
    const result = await deps.sessions.compactIfNeeded(chat, parsed.model, options, extraChars, signal);
    if (result.compacted) notify(sessionOf(result.chat).summarizedCount);
    await deps.chats.persist(result.chat);
    return { prompt: deps.sessions.buildPrompt(result.chat, parsed.model), chat: result.chat, compacted: result.compacted };
  }

  async function finishSession(chat: Chat, parsed: AgentRequest, result: AgentResult, promptChars: number, aborted: boolean, sources: SourceRef[], thinkingSeconds?: number): Promise<void> {
    if (aborted && result.content === '' && result.thinking === '') return;
    const evalSeconds = result.stats.evalDuration / 1e9;
    const message: ChatMessage = {
      role: 'assistant', content: result.content, createdAt: new Date().toISOString(),
      ...(result.thinking && { thinking: result.thinking }),
      ...(thinkingSeconds !== undefined && { thinkingSeconds: Math.round(thinkingSeconds * 10) / 10 }),
      ...(result.toolCalls.length > 0 && { toolCalls: result.toolCalls }),
      ...(sources.length > 0 && { sources }),
      stats: {
        model: parsed.model, evalCount: result.stats.evalCount,
        tokensPerSecond: evalSeconds > 0 ? Math.round((result.stats.evalCount / evalSeconds) * 100) / 100 : null,
        totalMs: Math.round((result.stats.promptEvalDuration + result.stats.evalDuration) / NS_PER_MS),
      },
    };
    await deps.chats.mutate(chat.id, (latest) => ({
      ...deps.sessions.withCalibration({ ...latest, session: sessionOf(chat) }, promptChars, result.firstPromptEvalCount),
      messages: [...chat.messages, message],
    }));
    deps.extractor.touch(chat.id);
  }

  /** Passages for the latest user message: the files of this session first, then the chosen collections. */
  function knowledgeFor(parsed: AgentRequest, prepared: Prepared, project: Project | null): ReturnType<AutoKnowledge> {
    const chat = prepared.chat;
    // The files of the project are searched next to the collections that the request or the settings choose.
    const collections = project?.collection
      ? [...new Set([...(parsed.agent.collections ?? deps.settings().knowledge.autoKnowledgeCollections), project.collection])]
      : parsed.agent.collections;
    const query = chat ? lastUserText(chat.messages.map((m) => ({ role: m.role, content: m.content }))) : lastUserText(prepared.prompt);
    const sessionDocs = chat?.session?.attachedDocs ?? [];
    return deps.autoKnowledge({
      query, sessionDocs, freshDocs: chat ? freshAttachments(sessionDocs, chat.messages) : [],
      ...(collections && { collections }),
    });
  }

  async function handle(req: Request, res: Response, openAi: boolean): Promise<void> {
    const startedAt = Date.now();
    const path = requestPath(req);
    if (!isPlainObject(req.body)) throw new HttpError(400, 'The body must be a JSON object');
    const parsed = parseAgentRequest(req.body, openAi);
    if (parsed.model.startsWith(TURBO_PREFIX)) throw new HttpError(400, 'The agent endpoints work with Ollama models only, not turbo models.');
    const requestedTools = deps.registry.resolve(parsed.agent.tools);
    if (requestedTools.length > 0) await requireToolSupport(parsed.model);

    if (parsed.sessionId !== null && !deps.sessions.lock(parsed.sessionId)) throw new HttpError(409, 'This session is busy with another request.');
    const controller = clientAbort(res);
    const output: AgentOutput = openAi ? createOpenAiOutput(res, parsed.model, parsed.stream) : createNativeOutput(res, parsed.model, parsed.stream);
    let status = 200;
    let result: AgentResult | null = null;
    // What the client has seen so far. It is saved when the client stops the reply.
    const partial = { content: '', thinking: '', toolCalls: [] as ToolCallRecord[], thinkingSeconds: undefined as number | undefined };
    let thinkStart: number | null = null;
    const emit = (event: OutputEvent): void => {
      if (event.type === 'content') {
        partial.content += event.text;
        if (thinkStart !== null && partial.thinkingSeconds === undefined) partial.thinkingSeconds = (Date.now() - thinkStart) / 1000;
      } else if (event.type === 'thinking') {
        partial.thinking += event.text;
        thinkStart ??= Date.now();
      }
      else if (event.type === 'tool_result') partial.toolCalls.push({ name: event.name, arguments: pendingArgs.get(event.step + event.name) ?? {}, result: event.content, ok: event.ok });
      else if (event.type === 'tool_call') pendingArgs.set(event.step + event.name, event.arguments);
      output.onEvent(event);
    };
    const pendingArgs = new Map<string, JsonObject>();
    const run: { chat: Chat | null; promptChars: number } = { chat: null, promptChars: 0 };
    let sources: SourceRef[] = [];
    try {
      const stored = parsed.sessionId !== null ? await deps.chats.get(parsed.sessionId) : null;
      const project = projectFor(parsed, stored);
      const tools = project?.memoryScope === 'off' ? requestedTools.filter((tool) => !MEMORY_TOOLS.has(tool.name)) : requestedTools;
      // A project default for thinking must not reach a model that cannot think.
      const projectThink = localsOf(res).thinkSupported !== false ? project?.think : undefined;
      const think = parsed.think ?? projectThink;
      // The project fills what the client leaves out, then the preset fills the rest. Client values win.
      const resolved = withPreset('/api/chat', {
        model: parsed.model, messages: parsed.sessionId !== null ? [] : withProjectRole(parsed.messages, project), options: { ...project?.options, ...parsed.options },
        ...(think !== undefined && { think }),
        ...(parsed.keepAlive !== undefined && { keep_alive: parsed.keepAlive }),
      }, deps.presets, localsOf(res).thinkSupported !== false);
      const options = isPlainObject(resolved.options) ? resolved.options : {};
      const definitions = tools.map(ollamaToolDefinition);
      const toolChars = JSON.stringify(definitions).length;
      // Room for the knowledge block, so compaction counts it.
      const extraChars = toolChars + (parsed.agent.autoKnowledge ? deps.settings().knowledge.autoKnowledgeMaxChars : 0);
      const presetMessages = Array.isArray(resolved.messages) ? resolved.messages.filter(isPlainObject) : [];
      const prepared = await prepare(parsed, stored, project, options, presetMessages, extraChars, controller.signal, (summarizedCount) => emit({ type: 'compaction', summarizedCount }));
      run.chat = prepared.chat;
      if (parsed.agent.autoKnowledge) {
        const context = await knowledgeFor(parsed, prepared, project);
        if (context) {
          prepared.prompt = injectKnowledge(prepared.prompt, context.block);
          sources = context.sources;
          announceSources(res, output, { openAi, stream: parsed.stream }, sources);
        }
      }
      const promptChars = charsOf(prepared.prompt) + toolChars;
      run.promptChars = promptChars;
      const base: JsonObject = { model: parsed.model, options };
      // A model that always thinks gets think on, so its reasoning stays out of "content".
      if (localsOf(res).thinkMode === 'always') base.think = thinkIsOn(resolved.think) ? resolved.think : true;
      else if (resolved.think !== undefined) base.think = resolved.think;
      if (resolved.keep_alive !== undefined) base.keep_alive = resolved.keep_alive;
      const settings = deps.settings();
      try {
        result = await runAgent({
          call: createOllamaCaller(deps.ollamaUrl, base),
          tools,
          messages: prepared.prompt,
          toolTimeoutMs: settings.agent.toolTimeoutS * 1000,
          totalTimeoutMs: settings.agent.totalTimeoutS * 1000,
          signal: controller.signal,
          context: { collections: parsed.agent.collections ?? [], ...(project && { project: { id: project.id, memoryScope: project.memoryScope } }) },
          onEvent: emit,
        });
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        status = 499;
        if (run.chat) {
          const stats = { promptEvalCount: 0, evalCount: 0, promptEvalDuration: 0, evalDuration: 0 };
          await finishSession(run.chat, parsed, { ...partial, stopReason: 'stop', stats, firstPromptEvalCount: null }, run.promptChars, true, sources, partial.thinkingSeconds);
        }
      }
      if (result) {
        localsOf(res).tools = [...new Set(result.toolCalls.map((c) => c.name))];
        if (prepared.chat) await finishSession(prepared.chat, parsed, result, promptChars, false, sources, partial.thinkingSeconds);
        output.finish(result);
      }
    } catch (error) {
      status = error instanceof HttpError ? error.status : 502;
      const message = error instanceof Error ? error.message : String(error);
      if (!output.failInStream(message)) {
        if (res.headersSent) res.destroy();
        else if (error instanceof HttpError) res.status(error.status).json({ error: message });
        else res.status(502).json({ error: `Agent error: ${message}` });
      }
    } finally {
      if (parsed.sessionId !== null) deps.sessions.unlock(parsed.sessionId);
      releaseSlot(res);
      deps.log.add({
        time: new Date().toISOString(), ip: clientIp(req), method: req.method, path, model: parsed.model, status,
        durationMs: Date.now() - startedAt,
        evalCount: result?.stats.evalCount ?? null, promptEvalCount: result?.firstPromptEvalCount ?? null,
        tokensPerSecond: result && result.stats.evalDuration > 0 ? Math.round((result.stats.evalCount / (result.stats.evalDuration / 1e9)) * 100) / 100 : null,
        ...harnessLogFields(res),
      });
    }
  }

  // A request that fails before the generation starts must still free its queue slot.
  const guarded = (openAi: boolean) => async (req: Request, res: Response): Promise<void> => {
    try {
      await handle(req, res, openAi);
    } finally {
      releaseSlot(res);
    }
  };
  router.post('/api/chat', guarded(false));
  router.post('/v1/chat/completions', guarded(true));

  router.post('/sessions', async (req, res) => {
    const body: JsonObject = isPlainObject(req.body) ? req.body : {};
    const text = (key: string): string => {
      const value = body[key];
      if (value === undefined) return '';
      if (typeof value !== 'string') throw new HttpError(400, `"${key}" must be a string`);
      return value;
    };
    const options = isPlainObject(body.options) ? body.options : undefined;
    const settings = { ...(text('system') && { system: text('system') }), ...(options && { options }) };
    const projectId = body.project_id === null ? undefined : parseProjectId(body.project_id);
    // A session in a project starts with the default model of the project when the request names none.
    const project = projectId === undefined ? null : deps.projects.get(projectId);
    const chat = await deps.chats.create({ title: text('title') || 'New session', model: text('model') || project?.model || '', settings, messages: [] }, projectId);
    res.status(201).json(await deps.chats.persist({ ...chat, session: { ...EMPTY_SESSION, instructions: text('instructions') } }));
  });

  router.get('/sessions', async (req, res) => {
    const number = (raw: unknown, fallback: number, max: number): number => (typeof raw === 'string' && Number.isInteger(Number(raw)) && Number(raw) >= 0 ? Math.min(Number(raw), max) : fallback);
    const projectId = typeof req.query.project_id === 'string' ? req.query.project_id : undefined;
    if (projectId !== undefined && projectId !== NO_PROJECT && !isChatId(projectId)) throw new HttpError(400, '"project_id" must be a project id (UUID) or "none"');
    res.json(await deps.chats.list(typeof req.query.q === 'string' ? req.query.q : '', number(req.query.limit, 50, MAX_SESSION_PAGE), number(req.query.offset, 0, Number.MAX_SAFE_INTEGER), projectId, (id) => deps.projects.find(id) !== null));
  });

  router.get('/sessions/:id', async (req, res) => {
    res.json(await deps.chats.get(sessionId(req.params.id)));
  });

  router.delete('/sessions/:id', async (req, res) => {
    await deps.chats.remove(sessionId(req.params.id));
    res.status(204).end();
  });

  router.get('/sessions/:id/context', async (req, res) => {
    const chat = await deps.chats.get(sessionId(req.params.id));
    res.json(deps.sessions.context(chat, chat.model));
  });

  router.post('/sessions/:id/compact', async (req, res) => {
    const id = sessionId(req.params.id);
    const chat = await deps.chats.get(id);
    if (chat.model === '') throw new HttpError(400, 'The session has no model to summarize with.');
    if (!deps.sessions.lock(id)) throw new HttpError(409, 'This session is busy with another request.');
    const gone = clientAbort(res);
    try {
      const slot = await deps.queue.acquire({ priority: parsePriority(req.get('x-priority')), model: deps.sessions.summarizerModel(chat.model), path: requestPath(req), signal: gone.signal });
      try {
        const { chat: next, compacted } = await deps.sessions.compactNow(chat, chat.model, gone.signal);
        if (compacted) await deps.chats.persist(next);
        res.json({ compacted, context: deps.sessions.context(next, next.model) });
      } finally {
        slot.release();
      }
    } catch (error) {
      if (error instanceof QueueFullError) res.setHeader('Retry-After', String(error.retryAfterS));
      if (!gone.signal.aborted) throw error;
    } finally {
      deps.sessions.unlock(id);
    }
  });

  return router;
}
