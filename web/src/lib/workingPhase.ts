/** What the model is doing between Send and the first answer text. Used for the placeholder label. */
export type WorkPhase = 'searching' | 'loading' | 'reading' | 'tool';

export interface WorkState {
  phase: WorkPhase;
  model: string;
  /** Set during a tool call. */
  tool: { name: string; args: Record<string, unknown>; /** Status text from the tool, such as "Reading 4 pages…". */ progress?: string } | null;
  /** True when the model was not loaded at the start, so a wait is likely a cold load. */
  cold: boolean;
}

export type WorkEvent =
  | { type: 'start'; model: string; knowledge: boolean; cold: boolean }
  | { type: 'tick'; elapsedMs: number }
  | { type: 'cold' }
  | { type: 'sources' }
  | { type: 'tool_call'; name: string; args: Record<string, unknown> }
  | { type: 'tool_progress'; text: string }
  | { type: 'tool_result' };

/** A cold model shows "Loading" when no byte has arrived after this long. */
export const LOADING_AFTER_MS = 1500;
/** The knowledge search label never stays longer than this. */
export const SEARCH_MAX_MS = 3000;

export function initWork(model: string, knowledge: boolean, cold: boolean): WorkState {
  return { phase: knowledge ? 'searching' : 'reading', model, tool: null, cold };
}

export function reduceWork(state: WorkState, event: WorkEvent): WorkState {
  switch (event.type) {
    case 'start':
      return initWork(event.model, event.knowledge, event.cold);
    case 'cold':
      return { ...state, cold: true };
    case 'sources':
      return state.phase === 'searching' ? { ...state, phase: 'reading' } : state;
    case 'tool_call':
      return { ...state, phase: 'tool', tool: { name: event.name, args: event.args } };
    case 'tool_progress':
      return state.tool ? { ...state, tool: { ...state.tool, progress: event.text } } : state;
    case 'tool_result':
      return { ...state, phase: 'reading', tool: null };
    case 'tick': {
      if (state.phase === 'searching' && event.elapsedMs >= SEARCH_MAX_MS) return { ...state, phase: state.cold ? 'loading' : 'reading' };
      if (state.phase === 'reading' && state.cold && event.elapsedMs >= LOADING_AFTER_MS) return { ...state, phase: 'loading' };
      return state;
    }
  }
}

function hostOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

export function toolLabel(name: string, args: Record<string, unknown>, progress?: string): string {
  if (name === 'deep_research') return progress ?? 'Researching…';
  const host = hostOf(args.url);
  return host ? `Reading ${host}…` : `Using ${name.replace(/_/g, ' ')}…`;
}

export function workLabel(state: WorkState): string {
  switch (state.phase) {
    case 'searching': return 'Searching knowledge…';
    case 'loading': return `Loading ${state.model}…`;
    case 'reading': return 'Reading your message…';
    case 'tool': return state.tool ? toolLabel(state.tool.name, state.tool.args, state.tool.progress) : 'Using a tool…';
  }
}
