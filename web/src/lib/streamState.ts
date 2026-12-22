import { flushThink, NO_CARRY, splitThink, type ThinkCarry } from './thinkTags.js';

export interface ChatStats {
  evalCount: number | null;
  evalDuration: number | null;
  promptEvalCount: number | null;
  promptEvalDuration: number | null;
  loadDuration: number | null;
  totalDuration: number | null;
}

export interface StreamChunk {
  content: string;
  thinking: string;
  done: boolean;
  stats: ChatStats | null;
}

export interface StreamState {
  content: string;
  thinking: string;
  /** Count of chunks that carried text. One chunk is about one token. */
  tokens: number;
  startedAt: number;
  firstTokenAt: number | null;
  /** Set when the first answer text arrives after thinking text. */
  thinkingEndedAt: number | null;
  done: boolean;
  stats: ChatStats | null;
  /** State of the <think> tag parser between chunks. */
  tagCarry: ThinkCarry;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

export function readStats(chunk: Record<string, unknown>): ChatStats {
  return {
    evalCount: num(chunk.eval_count),
    evalDuration: num(chunk.eval_duration),
    promptEvalCount: num(chunk.prompt_eval_count),
    promptEvalDuration: num(chunk.prompt_eval_duration),
    loadDuration: num(chunk.load_duration),
    totalDuration: num(chunk.total_duration),
  };
}

/** Reads one NDJSON object of /api/chat into a typed chunk. */
export function parseChunk(value: unknown): StreamChunk {
  const chunk = record(value);
  const message = record(chunk.message);
  const done = chunk.done === true;
  return { content: str(message.content), thinking: str(message.thinking), done, stats: done ? readStats(chunk) : null };
}

export function initStream(now: number): StreamState {
  return { content: '', thinking: '', tokens: 0, startedAt: now, firstTokenAt: null, thinkingEndedAt: null, done: false, stats: null, tagCarry: NO_CARRY };
}

export function reduceStream(state: StreamState, chunk: StreamChunk, now: number): StreamState {
  const hasText = chunk.content !== '' || chunk.thinking !== '';
  // <think> tags inside content move to thinking, also when a tag is split across chunks.
  const split = splitThink(chunk.content, state.tagCarry);
  let content = split.content;
  let thinking = chunk.thinking + split.thinking;
  let tagCarry = split.carry;
  if (chunk.done) {
    const rest = flushThink(tagCarry);
    content += rest.content;
    thinking += rest.thinking;
    tagCarry = NO_CARRY;
  }
  const next: StreamState = {
    ...state,
    content: state.content + content,
    thinking: state.thinking + thinking,
    tokens: state.tokens + (hasText ? 1 : 0),
    firstTokenAt: state.firstTokenAt ?? (hasText ? now : null),
    done: state.done || chunk.done,
    stats: chunk.stats ?? state.stats,
    tagCarry,
  };
  if (state.thinkingEndedAt === null && (state.thinking !== '' || thinking !== '') && content !== '') next.thinkingEndedAt = now;
  return next;
}

export function thinkingSeconds(state: StreamState, now: number): number | null {
  if (state.thinking === '') return null;
  const end = state.thinkingEndedAt ?? now;
  return Math.max(0, (end - state.startedAt) / 1000);
}

/** Live speed while tokens arrive. Needs two tokens to be meaningful. */
export function liveTokensPerSecond(state: StreamState, now: number): number | null {
  if (state.firstTokenAt === null || state.tokens < 2) return null;
  const seconds = (now - state.firstTokenAt) / 1000;
  return seconds > 0 ? state.tokens / seconds : null;
}
