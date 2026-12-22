import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbort } from '../lib/api.js';
import { agentChat, compactSession, getContext, uploadSessionFile, type ContextInfo } from '../lib/agentApi.js';
import { chatWithoutThinking, loadedModels, tokensPerSecond, nsToMs } from '../lib/chat.js';
import { getChat, renameChat, saveChat, type SourceRef, type StoredMessage, type ToolCallRecord } from '../lib/chatApi.js';
import { estimateTotal } from '../lib/context.js';
import type { Project } from '../lib/projectApi.js';
import { cleanTitle } from '../lib/chatTitle.js';
import { errorText } from '../lib/format.js';
import { abortableDelay, isRunCurrent } from '../lib/runGuard.js';
import { initStream, reduceStream, thinkingSeconds, type ChatStats, type StreamState } from '../lib/streamState.js';
import { describeChatError, type ChatErrorInfo } from './errors.js';
import { DEFAULT_NUM_CTX, EMPTY_SETTINGS, formToSettings, settingsToForm, type ChatSettingsForm } from './settings.js';
import { selectedTools, loadToolsChoice, type ToolsChoice } from './toolsChoice.js';
import { useChatHarness } from './useChatHarness.js';
import { prefersReducedMotion } from './useSmoothText.js';
import type { ToolOption } from '../lib/agentApi.js';
import type { UploadResult } from '../lib/uploadStatus.js';
import { initWork, reduceWork, type WorkEvent, type WorkState } from '../lib/workingPhase.js';
import type { ThinkingMode } from '../lib/thinkingMode.js';
import type { ModelEntry } from './useModels.js';

const MODEL_STORAGE = 'aiServer.chatModel';
const TITLE_LENGTH = 60;
const TITLE_PROMPT = 'Write a title of 3 to 6 words for this conversation. Reply with the title only, no quotes.';
const COMPACT_COMMAND = '/compact';
const WORK_TICK_MS = 250;
/** The time that the display needs to show the last characters after the stream ends. */
const ENDING_FLUSH_MS = 320;

export interface SendInput {
  text: string;
  images: string[];
}

/** A chat that the user moved into a project (or out with null) somewhere else on the page. */
export interface ChatMove {
  chatId: string;
  projectId: string | null;
}

export interface ChatSession {
  title: string;
  /** The project of this chat, or null. */
  project: Project | null;
  model: string;
  setModel: (model: string) => void;
  think: boolean;
  setThink: (value: boolean) => void;
  thinkingMode: ThinkingMode;
  visionSupported: boolean;
  settings: ChatSettingsForm;
  setSettings: (settings: ChatSettingsForm) => void;
  messages: StoredMessage[];
  streaming: StreamState | null;
  error: ChatErrorInfo | null;
  notice: string | null;
  toolsSupported: boolean;
  toolsChoice: ToolsChoice;
  setToolsChoice: (choice: ToolsChoice) => void;
  toolOptions: ToolOption[];
  liveTools: ToolCallRecord[];
  liveSources: SourceRef[];
  /** What the model does before the first text arrives. Null when no reply is running. */
  working: WorkState | null;
  /** The effective Knowledge and Memory switches. */
  knowledgeOn: boolean;
  memoryOn: boolean;
  /** Counts up when another chat opens, so the composer can drop its attachments. */
  epoch: number;
  /** Sends a document into this chat's knowledge. The chat is saved first when it is new. */
  uploadFile: (file: File) => Promise<UploadResult>;
  /** Message indexes where older messages were folded into the summary. */
  compactionAts: number[];
  compactions: number;
  compacting: boolean;
  contextUsed: number;
  numCtx: number;
  compact: () => void;
  send: (input: SendInput) => void;
  stop: () => void;
  regenerate: () => void;
  /** Keeps one answer of a compare turn as the reply. The chat continues with that model. */
  adoptAnswer: (question: StoredMessage, answer: StoredMessage, answerModel: string) => void;
  edit: (index: number, text: string) => void;
  removeMessage: (index: number) => void;
  /** Starts an empty chat. With a project id it starts in that project and takes its defaults. */
  newChat: (projectId?: string | null) => void;
}

interface Params {
  chatId: string | null;
  onChatId: (id: string | null) => void;
  models: ModelEntry[];
  projects: Project[];
  /** The last move from the sidebar. When it names the open chat, the project of the chat changes. */
  move: ChatMove | null;
  onSaved: () => void;
}

const firstLine = (text: string): string => (text.split('\n').find((line) => line.trim()) ?? 'New chat').trim().slice(0, TITLE_LENGTH);

export function assistantMessage(state: StreamState, stats: ChatStats | null, model: string, toolCalls: ToolCallRecord[] = [], sources: SourceRef[] = []): StoredMessage {
  const message: StoredMessage = { role: 'assistant', content: state.content, createdAt: new Date().toISOString() };
  if (toolCalls.length > 0) message.toolCalls = toolCalls;
  if (sources.length > 0) message.sources = sources;
  if (state.thinking) {
    message.thinking = state.thinking;
    message.thinkingSeconds = thinkingSeconds(state, performance.now()) ?? undefined;
  }
  if (stats) {
    message.stats = {
      model,
      evalCount: stats.evalCount,
      tokensPerSecond: tokensPerSecond(stats.evalCount, stats.evalDuration),
      totalMs: nsToMs(stats.totalDuration),
    };
  }
  return message;
}

export function useChatSession({ chatId, onChatId, models, projects, move, onSaved }: Params): ChatSession {
  const [model, setModelState] = useState(() => localStorage.getItem(MODEL_STORAGE) ?? '');
  const [title, setTitle] = useState('New chat');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [think, setThink] = useState(false);
  const [settings, setSettings] = useState<ChatSettingsForm>(EMPTY_SETTINGS);
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [streaming, setStreaming] = useState<StreamState | null>(null);
  const [error, setError] = useState<ChatErrorInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toolsChoice, setToolsChoice] = useState<ToolsChoice>(loadToolsChoice);
  const harness = useChatHarness();
  const toolOptions = harness.tools;
  const project = projectId === null ? null : (projects.find((item) => item.id === projectId) ?? null);
  // A project with files searches them. A project with the memory scope "off" uses no memory.
  const knowledgeOn = toolsChoice.autoKnowledge ?? (project?.collection ? true : harness.autoKnowledge);
  const memoryOn = project?.memoryScope === 'off' ? false : (toolsChoice.memory ?? harness.memory);
  const [liveTools, setLiveTools] = useState<ToolCallRecord[]>([]);
  const [liveSources, setLiveSources] = useState<SourceRef[]>([]);
  const [working, setWorking] = useState<WorkState | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [compactionAts, setCompactionAts] = useState<number[]>([]);
  const [context, setContext] = useState<ContextInfo | null>(null);
  const [compacting, setCompacting] = useState(false);
  // Key of the history that the server holds. A send skips the save when nothing changed.
  const syncedRef = useRef<string | null>(null);
  const idRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Counts up for each run and each chat switch. A run with an older token must not touch the screen.
  const runTokenRef = useRef(0);
  // Counts up when another chat opens. A chat create that finishes later must not take over.
  const generationRef = useRef(0);
  // The one create call of a new chat. Uploads and Send wait for it, so they never make two chats.
  const createRef = useRef<Promise<string> | null>(null);

  const activeModel = models.some((m) => m.name === model) ? model : (models[0]?.name ?? model);
  const entry = models.find((m) => m.name === activeModel);
  const thinkingMode: ThinkingMode = entry?.thinkingMode ?? 'none';
  const thinkingSupported = thinkingMode !== 'none';
  // A model that always thinks is sent think:true. The server keeps its reasoning out of the answer.
  const sentThink = thinkingMode === 'always' ? true : thinkingMode === 'optional' ? think : undefined;
  const visionSupported = entry?.vision ?? false;
  const toolsSupported = entry?.tools ?? false;
  const numCtx = Number(settings.numCtx) || project?.options?.num_ctx || DEFAULT_NUM_CTX;

  const setModel = useCallback((name: string): void => {
    localStorage.setItem(MODEL_STORAGE, name);
    setModelState(name);
  }, []);

  /** Stops the running reply and cuts it from the screen. Used when another chat opens. */
  const detachRun = useCallback((): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    runTokenRef.current += 1;
    generationRef.current += 1;
    setStreaming(null);
    setWorking(null);
    setLiveTools([]);
    setLiveSources([]);
  }, []);

  const reset = useCallback((): void => {
    detachRun();
    idRef.current = null;
    setProjectId(null);
    setTitle('New chat');
    setMessages([]);
    setSettings(EMPTY_SETTINGS);
    setError(null);
    setNotice(null);
    setCompactionAts([]);
    setContext(null);
    setLiveTools([]);
    setLiveSources([]);
    setEpoch((n) => n + 1);
    syncedRef.current = null;
  }, [detachRun]);

  useEffect(() => {
    if (chatId === idRef.current) return;
    if (chatId === null) {
      reset();
      return;
    }
    detachRun();
    const controller = new AbortController();
    getChat(chatId, controller.signal).then(
      (chat) => {
        idRef.current = chat.id;
        setProjectId(chat.projectId ?? null);
        setTitle(chat.title);
        setMessages(chat.messages);
        setSettings(settingsToForm(chat.settings));
        setThink(chat.settings.think ?? false);
        setModel(chat.model);
        setError(null);
        setCompactionAts(chat.session?.compactions.map((c) => c.at) ?? []);
        setEpoch((n) => n + 1);
        syncedRef.current = null;
        getContext(chat.id).then(setContext, () => setContext(null));
      },
      (reason: unknown) => {
        if (!isAbort(reason)) setError({ kind: 'other', message: `Cannot open this chat: ${errorText(reason)}` });
      },
    );
    return () => controller.abort();
  }, [chatId, reset, detachRun, setModel]);

  // A move in the sidebar changes the project of the chat that is open.
  useEffect(() => {
    if (move && move.chatId === idRef.current) setProjectId(move.projectId);
  }, [move]);

  /** Saves `history` into chat `id`. The screen only changes while `isLive()` stays true. */
  const persist = async (history: StoredMessage[], chatTitle: string, id: string | null, isLive: () => boolean = () => true, chatModel = activeModel): Promise<void> => {
    try {
      const saved = await saveChat(id, {
        title: chatTitle,
        model: chatModel,
        settings: formToSettings(settings, sentThink),
        messages: history,
      }, projectId ?? undefined);
      if (!isLive()) return;
      syncedRef.current = null;
      if (idRef.current === null) {
        idRef.current = saved.id;
        onChatId(saved.id);
      }
      onSaved();
    } catch (reason) {
      if (isLive()) setNotice(`The chat could not be saved: ${errorText(reason)}`);
    }
  };

  const makeTitle = async (first: string, answer: string, signal: AbortSignal): Promise<string | null> => {
    try {
      const reply = await chatWithoutThinking(
        {
          model: activeModel,
          stream: false,
          options: { num_predict: 16, temperature: 0 },
          messages: [{ role: 'user', content: `${TITLE_PROMPT}\n\nUser: ${first.slice(0, 500)}\nAssistant: ${answer.slice(0, 500)}` }],
        },
        signal,
        undefined,
        { priority: 'normal', thinking: thinkingSupported },
      );
      return cleanTitle(reply.content);
    } catch {
      return null; // The first message text stays as the title.
    }
  };

  /** Creates the chat on the server. The new id is taken only if the user did not switch chats meanwhile. */
  const createChat = async (prior: StoredMessage[], chatTitle: string): Promise<string> => {
    const generation = generationRef.current;
    const stored = formToSettings(settings, sentThink);
    try {
      const saved = await saveChat(null, { title: chatTitle, model: activeModel, settings: stored, messages: prior }, projectId ?? undefined);
      if (generation === generationRef.current && idRef.current === null) {
        idRef.current = saved.id;
        onChatId(saved.id);
        syncedRef.current = JSON.stringify([saved.id, activeModel, chatTitle, stored, prior.map((m) => [m.role, m.content.length, m.createdAt])]);
      }
      return saved.id;
    } finally {
      createRef.current = null;
    }
  };

  /** Makes the server copy of the chat equal to `prior`, so only the new message has to be sent. Returns the chat id. */
  const syncSession = async (prior: StoredMessage[], chatTitle: string): Promise<string> => {
    if (idRef.current === null) {
      createRef.current ??= createChat(prior, chatTitle);
      return createRef.current;
    }
    const stored = formToSettings(settings, sentThink);
    const key = JSON.stringify([idRef.current, activeModel, chatTitle, stored, prior.map((m) => [m.role, m.content.length, m.createdAt])]);
    if (syncedRef.current === key) return idRef.current;
    const id = idRef.current;
    const saved = await saveChat(id, { title: chatTitle, model: activeModel, settings: stored, messages: prior });
    if (idRef.current === id) syncedRef.current = JSON.stringify([saved.id, activeModel, chatTitle, stored, prior.map((m) => [m.role, m.content.length, m.createdAt])]);
    return saved.id;
  };

  /** The server saved the reply, the tool calls and the summary. Show its version. */
  const reloadFromServer = async (id: string, isLive: () => boolean, signal?: AbortSignal): Promise<StoredMessage[]> => {
    const chat = await getChat(id, signal);
    if (!isLive()) return chat.messages;
    setMessages(chat.messages);
    setCompactionAts(chat.session?.compactions.map((c) => c.at) ?? []);
    syncedRef.current = null;
    getContext(id).then(setContext, () => setContext(null));
    return chat.messages;
  };

  const run = async (history: StoredMessage[], chatTitle: string): Promise<void> => {
    const abort = new AbortController();
    abortRef.current = abort;
    const token = ++runTokenRef.current;
    let runChatId = idRef.current;
    const isLive = (): boolean => isRunCurrent({ token, chatId: runChatId }, runTokenRef.current, idRef.current);
    setMessages(history);
    setError(null);
    setNotice(null);
    setLiveTools([]);
    setLiveSources([]);
    const startedAt = performance.now();
    let state = initStream(startedAt);
    setStreaming(state);
    const tools: ToolCallRecord[] = [];
    let sources: SourceRef[] = [];
    let work = initWork(activeModel, knowledgeOn, false);
    setWorking(work);
    const applyWork = (event: WorkEvent): void => {
      const next = reduceWork(work, event);
      if (next === work) return;
      work = next;
      setWorking(work);
    };
    // A model that Ollama has not loaded yet needs a cold start. This read does not load anything.
    loadedModels(abort.signal).then(
      (loaded) => { if (!loaded.some((m) => m.name === activeModel)) applyWork({ type: 'cold' }); },
      () => undefined,
    );
    const ticker = setInterval(() => {
      if (state.firstTokenAt === null) applyWork({ type: 'tick', elapsedMs: performance.now() - startedAt });
    }, WORK_TICK_MS);
    const push = (content: string, thinking: string): void => {
      state = reduceStream(state, { content, thinking, done: false, stats: null }, performance.now());
      setStreaming(state);
    };
    const last = history.at(-1);
    try {
      if (last?.role !== 'user') throw new Error('There is no message to send.');
      const id = await syncSession(history.slice(0, -1), chatTitle);
      runChatId = id;
      if (!isLive()) return;
      const stored = formToSettings(settings, sentThink);
      await agentChat(
        {
          model: activeModel,
          sessionId: id,
          message: { content: last.content, images: last.images },
          options: stored.options,
          keepAlive: stored.keep_alive,
          think: stored.think,
          agent: { tools: toolsSupported ? selectedTools(toolsChoice, toolOptions) : [], collections: toolsChoice.collections, autoKnowledge: knowledgeOn, memory: memoryOn },
        },
        abort.signal,
        {
          onContent: (text) => push(text, ''),
          onThinking: (text) => push('', text),
          onToolCall: (name, args) => {
            tools.push({ name, arguments: args, result: '', ok: true });
            setLiveTools([...tools]);
            applyWork({ type: 'tool_call', name, args });
          },
          onToolProgress: (_name, text) => applyWork({ type: 'tool_progress', text }),
          onToolResult: (name, ok, content) => {
            const pending = tools.find((t) => t.name === name && t.result === '');
            if (pending) Object.assign(pending, { result: content, ok });
            setLiveTools([...tools]);
            applyWork({ type: 'tool_result' });
          },
          onCompaction: () => setNotice('Older messages were summarized to keep the context small.'),
          onSources: (found) => {
            sources = found;
            setLiveSources(found);
            applyWork({ type: 'sources' });
          },
        },
      );
      // Keep the live reply on screen while the display shows the last characters, then switch to the saved copy.
      if (!isLive()) return;
      state = { ...state, done: true };
      setStreaming(state);
      // Stop ends the wait at once.
      if (state.content !== '' && !document.hidden && !prefersReducedMotion()) await abortableDelay(ENDING_FLUSH_MS, abort.signal);
      if (!isLive()) return;
      setStreaming(null);
      const reloaded = await reloadFromServer(id, isLive);
      if (!isLive()) return;
      onSaved();
      // A model that always thinks would spend the short title budget on reasoning, so its title is the first line.
      if (history.length === 1 && thinkingMode !== 'always') {
        const generated = await makeTitle(history[0]?.content ?? '', reloaded.at(-1)?.content ?? '', abort.signal);
        if (generated) {
          await renameChat(id, generated);
          if (idRef.current === id) {
            setTitle(generated);
            onSaved();
          }
        }
      }
    } catch (reason) {
      // A new chat may still be in its create call. Wait for it so the partial reply goes into that chat.
      if (runChatId === null) {
        await createRef.current?.catch(() => undefined);
        if (runTokenRef.current === token) runChatId = idRef.current;
      }
      if (!isLive()) return;
      if (isAbort(reason)) {
        const partial = state.content || state.thinking ? [...history, assistantMessage(state, null, activeModel, tools, sources)] : history;
        setMessages(partial);
        await persist(partial, chatTitle, runChatId, isLive);
      } else {
        setError(describeChatError(reason, activeModel));
        await persist(history, chatTitle, runChatId, isLive);
      }
    } finally {
      clearInterval(ticker);
      if (isLive()) {
        setStreaming(null);
        setLiveTools([]);
        setLiveSources([]);
        setWorking(null);
      }
    }
  };

  const uploadFile = async (file: File): Promise<UploadResult> => {
    const id = await syncSession(messages, title);
    const result = await uploadSessionFile(id, file);
    onSaved();
    return result;
  };

  const compact = (): void => {
    if (streaming || compacting) return;
    void (async () => {
      setCompacting(true);
      setError(null);
      try {
        const id = await syncSession(messages, title);
        const result = await compactSession(id);
        setNotice(result.compacted ? 'Older messages were summarized.' : 'Nothing to summarize yet. The last messages always stay as they are.');
        await reloadFromServer(id, () => idRef.current === id);
      } catch (reason) {
        setError(describeChatError(reason, activeModel));
      } finally {
        setCompacting(false);
      }
    })();
  };

  const send = ({ text, images }: SendInput): void => {
    if (streaming) return;
    if (text.trim() === COMPACT_COMMAND && images.length === 0) {
      compact();
      return;
    }
    const userMessage: StoredMessage = { role: 'user', content: text, createdAt: new Date().toISOString(), ...(images.length > 0 && { images }) };
    const chatTitle = messages.length === 0 ? firstLine(text) : title;
    setTitle(chatTitle);
    void run([...messages, userMessage], chatTitle);
  };

  const regenerate = (): void => {
    if (streaming) return;
    const last = messages.at(-1);
    void run(last?.role === 'assistant' ? messages.slice(0, -1) : messages, title);
  };

  const adoptAnswer = (question: StoredMessage, answer: StoredMessage, answerModel: string): void => {
    if (streaming) return;
    const chatTitle = messages.length === 0 ? firstLine(question.content) : title;
    const history = [...messages, question, answer];
    setTitle(chatTitle);
    setMessages(history);
    setError(null);
    setNotice(null);
    setModel(answerModel);
    void persist(history, chatTitle, idRef.current, undefined, answerModel);
  };

  const edit = (index: number, text: string): void => {
    const original = messages[index];
    if (streaming || original?.role !== 'user') return;
    void run([...messages.slice(0, index), { ...original, content: text }], title);
  };

  const removeMessage = (index: number): void => {
    if (streaming) return;
    const next = messages.filter((_message, position) => position !== index);
    setMessages(next);
    if (idRef.current) void persist(next, title, idRef.current);
  };

  const newChat = (nextProjectId: string | null = null): void => {
    reset();
    const target = nextProjectId === null ? null : (projects.find((item) => item.id === nextProjectId) ?? null);
    setProjectId(target?.id ?? null);
    // The model of the project is not saved as the model of the user, so other chats keep their own.
    if (target?.model) setModelState(target.model);
    if (target?.think !== undefined) setThink(target.think);
    onChatId(null);
  };

  return {
    title,
    project,
    model: activeModel,
    setModel,
    think,
    setThink,
    thinkingMode,
    visionSupported,
    settings,
    setSettings,
    messages,
    streaming,
    error,
    notice,
    toolsSupported,
    toolsChoice,
    setToolsChoice,
    toolOptions,
    liveTools,
    liveSources,
    working,
    knowledgeOn,
    memoryOn,
    epoch,
    uploadFile,
    compactionAts,
    compactions: context?.compactions ?? 0,
    compacting,
    compact,
    contextUsed: context?.promptTokens ?? estimateTotal(messages, settings.system),
    numCtx,
    send,
    stop: () => abortRef.current?.abort(),
    regenerate,
    adoptAnswer,
    edit,
    removeMessage,
    newChat,
  };
}
