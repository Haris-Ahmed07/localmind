import { ArrowUp, Code2, Plus, SlidersHorizontal, Square, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLoad } from '../../hooks.js';
import { apiJson, isAbort } from '../../lib/api.js';
import { chat, type ChatRequest, type ChatStats } from '../../lib/chat.js';
import { getChat, saveChat, type StoredMessage } from '../../lib/chatApi.js';
import { buildSnippets, type Snippets } from '../../lib/codegen.js';
import { errorText, lanBaseUrl } from '../../lib/format.js';
import { buildOptions, EMPTY_OPTION_FORM, parseKeepAlive, parseThink, presetToForm, type OptionForm } from '../../lib/presetForm.js';
import type { ChatMessage, ServerInfo, TagModel } from '../../lib/types.js';
import { useModelThinkingMode } from '../../lib/useThinking.js';
import { Button, Card, Sheet, Skeleton, Textarea, Toolbar, ToolbarSpacer, useToast } from '../../ui/index.js';
import { PlaygroundOutput, PlaygroundStats } from './PlaygroundOutput.js';
import { PlaygroundSettings } from './PlaygroundSettings.js';
import type { Turn } from './playgroundTypes.js';
import { ShowCodeSheet } from './ShowCodeSheet.js';

const TITLE_LENGTH = 60;

const loadTags = (signal: AbortSignal): Promise<TagModel[]> =>
  apiJson<{ models: TagModel[] }>('/api/tags', undefined, signal).then((data) => data.models ?? []);

interface Props {
  info: ServerInfo | null;
  chatId: string | null;
  onChatId: (id: string | null) => void;
}

const toStored = (turn: Turn): StoredMessage => ({ ...turn, createdAt: new Date().toISOString() });

export function PlaygroundPage({ info, chatId, onChatId }: Props) {
  const { data: models, error: modelsError, loading: modelsLoading } = useLoad(loadTags);
  const { toast } = useToast();
  const [model, setModel] = useState('');
  const [system, setSystem] = useState('');
  const [form, setForm] = useState<OptionForm>(EMPTY_OPTION_FORM);
  const [jsonFormat, setJsonFormat] = useState(false);
  const [stream, setStream] = useState(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [liveTps, setLiveTps] = useState<number | null>(null);
  const [stats, setStats] = useState<ChatStats | null>(null);
  const [ttft, setTtft] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const savedId = useRef<string | null>(null);

  useEffect(() => {
    if (chatId === savedId.current) return;
    if (chatId === null) {
      savedId.current = null;
      setTurns([]);
      return;
    }
    getChat(chatId).then(
      (saved) => {
        savedId.current = saved.id;
        setTurns(saved.messages.filter((m): m is StoredMessage & { role: 'user' | 'assistant' } => m.role !== 'system').map(({ role, content, thinking }) => ({ role, content, thinking })));
        setModel(saved.model);
        setSystem(saved.settings.system ?? '');
        setForm(presetToForm(saved.settings));
      },
      (reason: unknown) => setError(errorText(reason)),
    );
  }, [chatId]);

  const activeModel = model || models?.[0]?.name || '';
  const thinkingMode = useModelThinkingMode(activeModel || null);
  // Only an optional model gets the user's think value. A model that always thinks is handled by the server.
  const thinkEditable = thinkingMode === null || thinkingMode === 'optional';

  const buildRequest = (history: Turn[]): ChatRequest => {
    const messages: ChatMessage[] = [
      ...(system.trim() ? [{ role: 'system' as const, content: system }] : []),
      ...history.map(({ role, content }) => ({ role, content })),
    ];
    const options = buildOptions(form);
    const keepAlive = parseKeepAlive(form.keep_alive);
    const think = thinkEditable ? parseThink(form.think) : undefined;
    return {
      model: activeModel,
      messages,
      stream,
      ...(Object.keys(options).length > 0 && { options }),
      ...(keepAlive !== undefined && { keep_alive: keepAlive }),
      ...(think !== undefined && { think }),
      ...(jsonFormat && { format: 'json' }),
    };
  };

  const updateLast = (change: (turn: Turn) => Turn): void =>
    setTurns((old) => [...old.slice(0, -1), change(old.at(-1) as Turn)]);

  // The Playground saves to the same store as the Chat page, so both show in History.
  const saveHistory = async (finished: Turn[], request: ChatRequest): Promise<void> => {
    try {
      const saved = await saveChat(savedId.current, {
        title: (finished[0]?.content ?? 'Playground chat').slice(0, TITLE_LENGTH),
        model: request.model,
        settings: {
          ...(system.trim() && { system }),
          ...(request.options && { options: request.options }),
          ...(request.keep_alive !== undefined && { keep_alive: request.keep_alive }),
          ...(request.think !== undefined && { think: request.think }),
        },
        messages: finished.map(toStored),
      });
      if (savedId.current === null) {
        savedId.current = saved.id;
        onChatId(saved.id);
      }
    } catch (reason) {
      toast({ title: 'The chat could not be saved', description: errorText(reason), variant: 'error' });
    }
  };

  const reset = (): void => {
    controller.current?.abort();
    setTurns([]);
    setStats(null);
    setLiveTps(null);
    setError(null);
  };

  const newChat = (): void => {
    reset();
    savedId.current = null;
    onChatId(null);
  };

  const send = async (): Promise<void> => {
    if (!input.trim() || !activeModel || running) return;
    let request: ChatRequest;
    const history: Turn[] = [...turns, { role: 'user', content: input }];
    try {
      request = buildRequest(history);
    } catch (reason) {
      setError(errorText(reason));
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setTurns([...history, { role: 'assistant', content: '', thinking: '' }]);
    setInput('');
    setError(null);
    setStats(null);
    setTtft(null);
    setLiveTps(null);
    setRunning(true);
    let tokens = 0;
    let firstAt: number | null = null;
    const count = (): void => {
      firstAt ??= performance.now();
      tokens += 1;
      const seconds = (performance.now() - firstAt) / 1000;
      if (tokens > 1 && seconds > 0) setLiveTps(tokens / seconds);
    };
    try {
      const result = await chat(request, abort.signal, {
        onContent: (text) => {
          count();
          updateLast((turn) => ({ ...turn, content: turn.content + text }));
        },
        onThinking: (text) => {
          count();
          updateLast((turn) => ({ ...turn, thinking: (turn.thinking ?? '') + text }));
        },
      }, { priority: 'interactive' });
      setStats(result.stats);
      setTtft(result.ttftMs);
      await saveHistory([...history, { role: 'assistant', content: result.content, thinking: result.thinking }], request);
    } catch (reason) {
      if (!isAbort(reason)) {
        setError(errorText(reason));
        toast({ title: 'The request failed', description: errorText(reason), variant: 'error' });
      }
    } finally {
      setRunning(false);
    }
  };

  const snippets = useCallback((): Snippets => {
    const draft: Turn[] = [...turns.filter((t) => t.content), { role: 'user', content: input || 'Hello' }];
    try {
      return buildSnippets({ baseUrl: lanBaseUrl(info), authEnabled: info?.authEnabled ?? false, body: buildRequest(draft) });
    } catch (reason) {
      const message = errorText(reason);
      return { curl: message, python: message, javascript: message };
    }
    // buildRequest reads the current settings; the sheet re-renders when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turns, input, info, system, form, jsonFormat, stream, activeModel, thinkEditable]);

  const settings = (
    <PlaygroundSettings
      models={models ?? []}
      model={activeModel}
      onModel={setModel}
      system={system}
      onSystem={setSystem}
      form={form}
      onForm={setForm}
      thinkingMode={thinkingMode}
      jsonFormat={jsonFormat}
      onJsonFormat={setJsonFormat}
      stream={stream}
      onStream={setStream}
    />
  );

  return (
    <div className="ux flex flex-col gap-4">
      <Toolbar>
        <Button variant="secondary" className="lg:hidden" onClick={() => setSettingsOpen(true)}><SlidersHorizontal size={15} aria-hidden="true" />Settings</Button>
        <ToolbarSpacer />
        <Button variant="ghost" aria-label="Clear" className="max-sm:px-0 max-sm:size-11" disabled={turns.length === 0 && !running} onClick={reset}><Trash2 size={15} aria-hidden="true" /><span className="max-sm:sr-only">Clear</span></Button>
        <Button variant="secondary" aria-label="New chat" className="max-sm:px-0 max-sm:size-11" onClick={newChat}><Plus size={15} aria-hidden="true" /><span className="max-sm:sr-only">New chat</span></Button>
        <Button variant="primary" aria-label="Show code" className="max-sm:px-0 max-sm:size-11" onClick={() => setCodeOpen(true)}><Code2 size={15} aria-hidden="true" /><span className="max-sm:sr-only">Show code</span></Button>
      </Toolbar>

      {modelsError && <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{modelsError}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="hidden lg:sticky lg:top-4 lg:block" aria-label="Settings">
          <Card className="scroll-soft max-h-[calc(100dvh-2rem)] overflow-y-auto p-5">
            {modelsLoading && !models ? <div className="flex flex-col gap-4"><Skeleton className="h-10" /><Skeleton className="h-20" /><Skeleton className="h-10" /></div> : settings}
          </Card>
        </aside>

        <Card className="flex min-h-[calc(100dvh-14rem)] flex-col">
          <div className="scroll-soft flex min-h-0 flex-1 flex-col overflow-y-auto lg:max-h-[calc(100dvh-20rem)]">
            <PlaygroundOutput turns={turns} running={running} />
          </div>
          <div className="flex flex-col gap-3 border-t border-line py-3">
            <PlaygroundStats stats={stats} ttft={ttft} liveTps={liveTps} running={running} />
            {error && <p role="alert" className="mx-4 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger md:mx-6">{error}</p>}
            <div className="flex items-end gap-2 px-3 md:px-5">
              <Textarea
                aria-label="Message"
                rows={1}
                maxRows={8}
                className="min-h-11 md:min-h-10"
                value={input}
                placeholder="Type a message. Ctrl+Enter sends."
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              {running ? (
                <Button variant="secondary" size="icon-lg" className="md:size-10" aria-label="Stop" onClick={() => controller.current?.abort()}><Square size={16} aria-hidden="true" /></Button>
              ) : (
                <Button variant="primary" size="icon-lg" className="md:size-10" aria-label="Send" disabled={!input.trim() || !activeModel} onClick={() => void send()}><ArrowUp size={18} aria-hidden="true" /></Button>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen} title="Settings" description="Options of the next request.">
        {settingsOpen && settings}
      </Sheet>
      <ShowCodeSheet open={codeOpen} onOpenChange={setCodeOpen} snippets={snippets} />
    </div>
  );
}
