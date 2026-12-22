import { useCallback, useEffect, useRef, useState } from 'react';
import { agentChatStateless, type StatelessMessage, type ToolOption } from '../lib/agentApi.js';
import { isAbort } from '../lib/api.js';
import type { StoredMessage, ToolCallRecord } from '../lib/chatApi.js';
import { errorText } from '../lib/format.js';
import { abortableDelay } from '../lib/runGuard.js';
import { initStream, reduceStream } from '../lib/streamState.js';
import { assistantMessage } from '../chat/useChatSession.js';
import { formToSettings, type ChatSettingsForm } from '../chat/settings.js';
import { selectedTools, type ToolsChoice } from '../chat/toolsChoice.js';
import type { ModelEntry } from '../chat/useModels.js';
import { isBusy, nextWaiting, pickAnswer, startCompare, stopAll, thinkFor, updateRun, type CompareState } from './compareState.js';

/** The time that the display needs to show the last characters after a stream ends. */
const ENDING_FLUSH_MS = 320;

interface Params {
  models: ModelEntry[];
  /** The chat before the new question. */
  history: StoredMessage[];
  settings: ChatSettingsForm;
  think: boolean;
  toolsChoice: ToolsChoice;
  toolOptions: ToolOption[];
  knowledgeOn: boolean;
  memoryOn: boolean;
  projectId: string | null;
  /** The user keeps one answer. The chat continues with that model. */
  onChoose: (question: StoredMessage, answer: StoredMessage, model: string) => void;
}

export interface Compare {
  state: CompareState | null;
  busy: boolean;
  start: (text: string, images: string[], modelNames: string[]) => void;
  stop: () => void;
  choose: (index: number) => void;
  discard: () => void;
}

const toHistory = (messages: StoredMessage[], system: string | undefined): StatelessMessage[] => [
  ...(system ? [{ role: 'system' as const, content: system }] : []),
  ...messages.map(({ role, content, images }) => ({ role, content, ...(images && { images }) })),
];

/** Sends one question to several models, one after another. The queue and the single GPU make this the safe order. */
export function useCompare(params: Params): Compare {
  const [state, setState] = useState<CompareState | null>(null);
  // The newest state for code that runs after an await.
  const stateRef = useRef<CompareState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const apply = useCallback((next: CompareState | null): void => {
    stateRef.current = next;
    setState(next);
  }, []);
  const change = useCallback((work: (old: CompareState) => CompareState): void => {
    if (stateRef.current) apply(work(stateRef.current));
  }, [apply]);

  const runOne = useCallback(async (index: number, signal: AbortSignal): Promise<void> => {
    const current = stateRef.current;
    const run = current?.runs[index];
    if (!current || !run) return;
    const p = paramsRef.current;
    const entry = p.models.find((m) => m.name === run.model);
    const tools: ToolCallRecord[] = [];
    // The stream clock starts now, not when the question was sent: the model waited for its turn.
    change((old) => updateRun(old, index, { status: 'running', stream: initStream(performance.now()) }));
    const push = (content: string, thinking: string): void =>
      change((old) => {
        const target = old.runs[index];
        return target ? updateRun(old, index, { stream: reduceStream(target.stream, { content, thinking, done: false, stats: null }, performance.now()) }) : old;
      });
    try {
      const stored = formToSettings(p.settings, thinkFor(entry?.thinkingMode ?? 'none', p.think));
      const { stats } = await agentChatStateless(
        {
          model: run.model,
          messages: [...toHistory(p.history, stored.system), { role: 'user', content: current.user.content, images: current.user.images }],
          ...(p.projectId && { projectId: p.projectId }),
          options: stored.options,
          keepAlive: stored.keep_alive,
          think: stored.think,
          // Tools only for a model with the tools capability. The server refuses tools for the others.
          agent: { tools: entry?.tools ? selectedTools(p.toolsChoice, p.toolOptions) : [], collections: p.toolsChoice.collections, autoKnowledge: p.knowledgeOn, memory: p.memoryOn },
        },
        signal,
        {
          onContent: (text) => push(text, ''),
          onThinking: (text) => push('', text),
          onToolCall: (name, args) => {
            tools.push({ name, arguments: args, result: '', ok: true });
            change((old) => updateRun(old, index, { tools: [...tools] }));
          },
          onToolProgress: () => undefined,
          onToolResult: (name, ok, content) => {
            const pending = tools.find((t) => t.name === name && t.result === '');
            if (pending) Object.assign(pending, { result: content, ok });
            change((old) => updateRun(old, index, { tools: [...tools] }));
          },
          onCompaction: () => undefined,
          onSources: (found) => change((old) => updateRun(old, index, { sources: found })),
        },
      );
      change((old) => {
        const target = old.runs[index];
        return target ? updateRun(old, index, { stream: { ...target.stream, done: true, stats } }) : old;
      });
      // Keep the live view while the display shows the last characters.
      if (!document.hidden) await abortableDelay(ENDING_FLUSH_MS, signal);
      change((old) => updateRun(old, index, { status: signal.aborted ? 'stopped' : 'done' }));
    } catch (reason) {
      if (isAbort(reason) || signal.aborted) change((old) => updateRun(old, index, { status: 'stopped' }));
      else change((old) => updateRun(old, index, { status: 'error', error: errorText(reason) }));
    }
  }, [change]);

  const start = useCallback((text: string, images: string[], modelNames: string[]): void => {
    if (stateRef.current !== null) return;
    const question: StoredMessage = { role: 'user', content: text, createdAt: new Date().toISOString(), ...(images.length > 0 && { images }) };
    apply(startCompare(modelNames, question, performance.now()));
    const abort = new AbortController();
    abortRef.current = abort;
    const waiting = (): number => (stateRef.current ? nextWaiting(stateRef.current) : -1);
    void (async () => {
      for (let next = waiting(); next !== -1 && !abort.signal.aborted; next = waiting()) await runOne(next, abort.signal);
      if (abortRef.current === abort) abortRef.current = null;
    })();
  }, [apply, runOne]);

  const stop = useCallback((): void => {
    abortRef.current?.abort();
    change(stopAll);
  }, [change]);

  const discard = useCallback((): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    apply(null);
  }, [apply]);

  // A page that closes while models run must not leave a request behind.
  useEffect(() => () => abortRef.current?.abort(), []);

  const choose = (index: number): void => {
    const current = stateRef.current;
    if (!current) return;
    const answer = pickAnswer(current, index, (run) => assistantMessage(run.stream, run.stream.stats, run.model, run.tools, run.sources));
    const model = current.runs[index]?.model;
    if (!answer || !model) return;
    apply(null);
    paramsRef.current.onChoose(current.user, answer, model);
  };

  return { state, busy: state !== null && isBusy(state), start, stop, choose, discard };
}
