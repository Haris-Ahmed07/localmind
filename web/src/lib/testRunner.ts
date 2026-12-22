import { chatWithoutThinking, modelCanThink, nsToMs, tokensPerSecond, unloadAllExcept, type CallOptions, type ChatRequest } from './chat.js';
import { extractAnswer, extractCode, isCorrect, percent } from './grading.js';
import { runInSandbox } from './sandbox.js';
import {
  CODING_TASKS, codingPrompt, INTELLIGENCE_INSTRUCTION, QUESTIONS, SPEED_PROMPT, SPEED_WARMUP_PROMPT,
} from './testData.js';
import type { CodeItem, IqItem, ModelRecord, SpeedResult } from './testStore.js';

export interface TestSelection {
  speed: boolean;
  iq: boolean;
  code: boolean;
}

export type ProgressFn = (message: string) => void;

const SPEED_OPTIONS = { num_predict: 256, temperature: 0, seed: 42 };
const WARMUP_OPTIONS = { num_predict: 8, temperature: 0 };
const ANSWER_OPTIONS = { temperature: 0, num_predict: 1024 };

function request(model: string, content: string, options: Record<string, unknown>, stream: boolean): ChatRequest {
  return { model, messages: [{ role: 'user', content }], stream, options };
}

async function runSpeed(model: string, signal: AbortSignal, progress: ProgressFn, call: CallOptions): Promise<SpeedResult> {
  progress('Speed: warm-up');
  const warmup = await chatWithoutThinking(request(model, SPEED_WARMUP_PROMPT, WARMUP_OPTIONS, true), signal, undefined, call);
  progress('Speed: measuring');
  const run = await chatWithoutThinking(request(model, SPEED_PROMPT, SPEED_OPTIONS, true), signal, undefined, call);
  return {
    ttftMs: run.ttftMs,
    genTps: tokensPerSecond(run.stats.evalCount, run.stats.evalDuration),
    promptTps: tokensPerSecond(run.stats.promptEvalCount, run.stats.promptEvalDuration),
    loadMs: nsToMs(warmup.stats.loadDuration),
  };
}

async function runIntelligence(model: string, signal: AbortSignal, progress: ProgressFn, call: CallOptions): Promise<{ score: number; items: IqItem[] }> {
  const items: IqItem[] = [];
  for (const [index, question] of QUESTIONS.entries()) {
    progress(`Intelligence: question ${index + 1} of ${QUESTIONS.length}`);
    const reply = await chatWithoutThinking(
      request(model, `${question.prompt}\n\n${INTELLIGENCE_INSTRUCTION}`, ANSWER_OPTIONS, false),
      signal,
      undefined,
      call,
    );
    const given = extractAnswer(reply.content);
    items.push({ question: question.prompt, expected: question.expected, given, passed: isCorrect(given, question.expected) });
  }
  return { score: percent(items.filter((item) => item.passed).length, items.length), items };
}

async function runCoding(model: string, signal: AbortSignal, progress: ProgressFn, call: CallOptions): Promise<{ score: number; items: CodeItem[] }> {
  const items: CodeItem[] = [];
  for (const [index, task] of CODING_TASKS.entries()) {
    progress(`Coding: task ${index + 1} of ${CODING_TASKS.length} (${task.name})`);
    const reply = await chatWithoutThinking(request(model, codingPrompt(task), ANSWER_OPTIONS, false), signal, undefined, call);
    const code = extractCode(reply.content);
    const outcomes = code === null ? task.tests.map(() => ({ passed: false, detail: 'No code block in the reply' })) : await runInSandbox(task, code);
    items.push({
      name: task.name,
      passed: outcomes.filter((o) => o.passed).length,
      total: outcomes.length,
      details: outcomes.map((o) => o.detail),
    });
  }
  const passed = items.reduce((sum, item) => sum + item.passed, 0);
  const total = items.reduce((sum, item) => sum + item.total, 0);
  return { score: percent(passed, total), items };
}

/** Runs the chosen tests for one model. Other loaded models are unloaded first to free VRAM. */
export async function runModelTests(
  model: string,
  selection: TestSelection,
  signal: AbortSignal,
  progress: ProgressFn,
): Promise<ModelRecord> {
  progress('Unloading other models');
  await unloadAllExcept(model, signal);
  // The tests are background work. They also send no think field to a model that cannot think.
  const call: CallOptions = { priority: 'background', thinking: await modelCanThink(model, signal) };
  const record: ModelRecord = { model, date: new Date().toISOString() };
  if (selection.speed) record.speed = await runSpeed(model, signal, progress, call);
  if (selection.iq) record.iq = await runIntelligence(model, signal, progress, call);
  if (selection.code) record.code = await runCoding(model, signal, progress, call);
  return record;
}

