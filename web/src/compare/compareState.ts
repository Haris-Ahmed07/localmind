import type { SourceRef, StoredAlternative, StoredMessage, ToolCallRecord } from '../lib/chatApi.js';
import { initStream, type StreamState } from '../lib/streamState.js';
import type { ThinkingMode } from '../lib/thinkingMode.js';

export const MIN_COMPARE_MODELS = 2;
export const MAX_COMPARE_MODELS = 3;

export type RunStatus = 'waiting' | 'running' | 'done' | 'stopped' | 'error';

/** One model of a compare turn. The runs go one after another, because the GPU holds one model. */
export interface CompareRun {
  model: string;
  status: RunStatus;
  stream: StreamState;
  tools: ToolCallRecord[];
  sources: SourceRef[];
  error: string | null;
}

export interface CompareState {
  /** The question that all models answer. */
  user: StoredMessage;
  runs: CompareRun[];
}

/** Adds the model, or removes it when it is already chosen. A fourth model is ignored. */
export function toggleCompareModel(selected: readonly string[], model: string): string[] {
  if (selected.includes(model)) return selected.filter((name) => name !== model);
  return selected.length >= MAX_COMPARE_MODELS ? [...selected] : [...selected, model];
}

/** Keeps the chosen models that still exist. A removed model drops out. */
export function keepInstalled(selected: readonly string[], installed: readonly string[]): string[] {
  return selected.filter((name) => installed.includes(name));
}

export const canCompare = (selected: readonly string[]): boolean => selected.length >= MIN_COMPARE_MODELS && selected.length <= MAX_COMPARE_MODELS;

export function startCompare(models: readonly string[], user: StoredMessage, now: number): CompareState {
  return {
    user,
    runs: models.map((model) => ({ model, status: 'waiting', stream: initStream(now), tools: [], sources: [], error: null })),
  };
}

export function updateRun(state: CompareState, index: number, change: Partial<Omit<CompareRun, 'model'>>): CompareState {
  return { ...state, runs: state.runs.map((run, position) => (position === index ? { ...run, ...change } : run)) };
}

/** The next model to run, or -1 when none is waiting. */
export const nextWaiting = (state: CompareState): number => state.runs.findIndex((run) => run.status === 'waiting');

export const isBusy = (state: CompareState): boolean => state.runs.some((run) => run.status === 'waiting' || run.status === 'running');

/** Stop: the running model keeps what it wrote, the models that did not start are marked as stopped. */
export function stopAll(state: CompareState): CompareState {
  return { ...state, runs: state.runs.map((run) => (run.status === 'waiting' || run.status === 'running' ? { ...run, status: 'stopped' } : run)) };
}

/** A run can be chosen when it has an answer and the whole compare has ended. */
export const canChoose = (state: CompareState, index: number): boolean => {
  const run = state.runs[index];
  return !isBusy(state) && run !== undefined && run.status !== 'error' && run.stream.content.trim() !== '';
};

const ALTERNATIVE_KEYS = ['thinking', 'thinkingSeconds', 'stats', 'toolCalls', 'sources'] as const;

function toAlternative(message: StoredMessage, model: string): StoredAlternative {
  const alternative: StoredAlternative = { model, content: message.content };
  for (const key of ALTERNATIVE_KEYS) {
    const value = message[key];
    if (value !== undefined) Object.assign(alternative, { [key]: value });
  }
  return alternative;
}

/**
 * The assistant message for a chosen run. The other runs that have text go into `alternatives`.
 * `toMessage` turns a run into a stored message (it adds the stats). It is passed in so this module stays free of timers.
 */
export function pickAnswer(state: CompareState, index: number, toMessage: (run: CompareRun) => StoredMessage): StoredMessage | null {
  if (!canChoose(state, index)) return null;
  const chosen = state.runs[index];
  if (!chosen) return null;
  const alternatives = state.runs
    .filter((run, position) => position !== index && run.stream.content.trim() !== '')
    .map((run) => toAlternative(toMessage(run), run.model));
  return { ...toMessage(chosen), ...(alternatives.length > 0 && { alternatives }) };
}

/** The tab that a horizontal scroll shows. `width` is the width of one panel. */
export function panelAtScroll(scrollLeft: number, width: number, count: number): number {
  if (width <= 0 || count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(scrollLeft / width)));
}

/** The think flag for one model. A model that always thinks gets true, a model with no thinking gets none. */
export function thinkFor(mode: ThinkingMode, think: boolean): boolean | undefined {
  if (mode === 'always') return true;
  return mode === 'optional' ? think : undefined;
}
