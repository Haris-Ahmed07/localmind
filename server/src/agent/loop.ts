import type { ToolCallRecord } from '../chats.js';
import { withToolGuide } from './toolGuide.js';
import { trimToolOutputs } from '../context/trim.js';
import { isPlainObject, type JsonObject } from '../presets.js';
import { ThinkTagSplitter, type Split } from '../harness/thinkTags.js';
import { ollamaToolDefinition, readsExternalContent, type RunState, type Tool, type ToolContext } from './tools/types.js';

export const MAX_STEPS = 8;
const MAX_RESULT_CHARS = 20_000;
const FINAL_NUDGE = 'The tool limit is reached. Answer the user now with what you have. Do not call tools.';

export interface ToolCall {
  name: string;
  arguments: JsonObject;
}

export interface StepStats {
  promptEvalCount: number;
  evalCount: number;
  promptEvalDuration: number;
  evalDuration: number;
}

export interface ModelChunk {
  content?: string;
  thinking?: string;
  toolCalls?: ToolCall[];
  stats?: StepStats;
}

export interface ModelRequest {
  messages: JsonObject[];
  tools: JsonObject[];
  signal: AbortSignal;
}

/** One model call. It streams chunks. The Ollama version is in ollamaCaller.ts. */
export type ModelCaller = (request: ModelRequest) => AsyncIterable<ModelChunk>;

export type AgentEvent =
  | { type: 'content'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_call'; step: number; name: string; arguments: JsonObject }
  | { type: 'tool_result'; step: number; name: string; ok: boolean; content: string }
  | { type: 'tool_progress'; step: number; name: string; text: string };

export type StopReason = 'stop' | 'max_steps' | 'timeout';

export interface AgentResult {
  content: string;
  thinking: string;
  toolCalls: ToolCallRecord[];
  stopReason: StopReason;
  stats: StepStats;
  /** prompt_eval_count of the first model call. It covers the whole prompt (later calls add tool output). */
  firstPromptEvalCount: number | null;
}

export interface AgentOptions {
  call: ModelCaller;
  tools: Tool[];
  messages: JsonObject[];
  toolTimeoutMs: number;
  totalTimeoutMs: number;
  signal: AbortSignal;
  context: Omit<ToolContext, 'signal' | 'runState'>;
  onEvent: (event: AgentEvent) => void;
  maxSteps?: number;
}

const ZERO_STATS: StepStats = { promptEvalCount: 0, evalCount: 0, promptEvalDuration: 0, evalDuration: 0 };

function addStats(total: StepStats, step: StepStats | undefined): StepStats {
  if (!step) return total;
  return {
    promptEvalCount: total.promptEvalCount + step.promptEvalCount,
    evalCount: total.evalCount + step.evalCount,
    promptEvalDuration: total.promptEvalDuration + step.promptEvalDuration,
    evalDuration: total.evalDuration + step.evalDuration,
  };
}

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000} s`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

async function runTool(tool: Tool | undefined, call: ToolCall, options: AgentOptions, deadline: AbortSignal, runState: RunState, step: number): Promise<{ ok: boolean; content: string }> {
  if (!tool) return { ok: false, content: `Unknown tool "${call.name}"` };
  const timeoutMs = tool.timeoutMs ?? options.toolTimeoutMs;
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(timeoutMs)]);
  if (readsExternalContent(call.name)) runState.webContentRead = true;
  try {
    const result = await withTimeout(tool.run(call.arguments, { ...options.context, signal, runState, progress: (text) => options.onEvent({ type: 'tool_progress', step, name: call.name, text }) }), timeoutMs, `Tool ${call.name}`);
    return { ok: true, content: result.slice(0, MAX_RESULT_CHARS) };
  } catch (error) {
    if (deadline.aborted) throw error;
    return { ok: false, content: `Error: ${error instanceof Error ? error.message : String(error)}` };
  }
}

interface Step {
  content: string;
  thinking: string;
  toolCalls: ToolCall[];
}

async function runStep(options: AgentOptions, messages: JsonObject[], tools: JsonObject[], deadline: AbortSignal, total: { stats: StepStats; first: number | null }): Promise<Step> {
  const step: Step = { content: '', thinking: '', toolCalls: [] };
  const wire = trimToolOutputs(messages);
  // Safety net: a model can write <think> tags into the content. They are moved to thinking.
  const splitter = new ThinkTagSplitter();
  const emit = (split: Split): void => {
    if (split.thinking) {
      step.thinking += split.thinking;
      options.onEvent({ type: 'thinking', text: split.thinking });
    }
    if (split.content) {
      step.content += split.content;
      options.onEvent({ type: 'content', text: split.content });
    }
  };
  for await (const chunk of options.call({ messages: wire, tools, signal: deadline })) {
    if (chunk.thinking) emit({ content: '', thinking: chunk.thinking });
    if (chunk.content) emit(splitter.push(chunk.content));
    if (chunk.toolCalls) step.toolCalls.push(...chunk.toolCalls);
    if (chunk.stats) {
      total.stats = addStats(total.stats, chunk.stats);
      total.first ??= chunk.stats.promptEvalCount;
    }
  }
  emit(splitter.flush());
  return step;
}

/** Tool calling loop. Max 8 steps, a timeout per tool and one for the whole run. */
export async function runAgent(options: AgentOptions): Promise<AgentResult> {
  const { maxSteps = MAX_STEPS } = options;
  const deadline = AbortSignal.any([options.signal, AbortSignal.timeout(options.totalTimeoutMs)]);
  const toolsByName = new Map(options.tools.map((tool) => [tool.name, tool]));
  const definitions = options.tools.map(ollamaToolDefinition);
  const messages = withToolGuide([...options.messages], options.tools.map((tool) => tool.name));
  const total = { stats: ZERO_STATS, first: null as number | null };
  const records: ToolCallRecord[] = [];
  const runState: RunState = { webContentRead: false };
  let content = '';
  let thinking = '';
  let stopReason: StopReason = 'stop';

  try {
    let finished = false;
    for (let stepNumber = 1; stepNumber <= maxSteps && !finished; stepNumber++) {
      const step = await runStep(options, messages, definitions, deadline, total);
      content += step.content;
      thinking += step.thinking;
      if (step.toolCalls.length === 0) {
        finished = true;
        break;
      }
      messages.push({ role: 'assistant', content: step.content, tool_calls: step.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.arguments } })) });
      for (const call of step.toolCalls) {
        options.onEvent({ type: 'tool_call', step: stepNumber, name: call.name, arguments: call.arguments });
        const result = await runTool(toolsByName.get(call.name), call, options, deadline, runState, stepNumber);
        options.onEvent({ type: 'tool_result', step: stepNumber, name: call.name, ok: result.ok, content: result.content });
        records.push({ name: call.name, arguments: call.arguments, result: result.content, ok: result.ok });
        messages.push({ role: 'tool', tool_name: call.name, content: result.content });
      }
    }
    if (!finished) {
      stopReason = 'max_steps';
      messages.push({ role: 'user', content: FINAL_NUDGE });
      const last = await runStep(options, messages, [], deadline, total);
      content += last.content;
      thinking += last.thinking;
    }
  } catch (error) {
    if (options.signal.aborted || !deadline.aborted) throw error;
    stopReason = 'timeout';
    const note = '\n[The agent stopped: the total time limit was reached.]';
    content += note;
    options.onEvent({ type: 'content', text: note });
  }
  return { content, thinking, toolCalls: records, stopReason, stats: total.stats, firstPromptEvalCount: total.first };
}

export function parseToolCalls(raw: unknown): ToolCall[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const fn = isPlainObject(item) && isPlainObject(item.function) ? item.function : null;
    if (!fn || typeof fn.name !== 'string') return [];
    let args: unknown = fn.arguments;
    if (typeof args === 'string') {
      try {
        args = JSON.parse(args);
      } catch {
        args = {};
      }
    }
    return [{ name: fn.name, arguments: isPlainObject(args) ? args : {} }];
  });
}
