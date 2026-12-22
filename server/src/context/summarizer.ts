import { anchorsOf, coverage, keyLines, linesWithMissingAnchors, sentencesOf } from './extractive.js';
import { addLines, emptyState, parseModelAnswer, parseSummary, renderSummary, type SummaryState } from './summaryFormat.js';

const BATCH_CHARS = 6000;
const MESSAGE_CHARS = 2500;
/** A model answer that keeps less than this share of the known names and numbers is not trusted. */
const MIN_COVERAGE = 0.5;

export interface TurnText {
  role: string;
  content: string;
}

/** Sends one prompt to the summarizer model and returns its raw answer. */
export type SummarizeCall = (prompt: string) => Promise<string>;

const SUMMARY_INSTRUCTION = [
  'You keep the memory of a long conversation. Merge the previous summary and the new turns into one updated summary.',
  'Reply with one JSON object and nothing else. Use this shape:',
  '{"facts":[],"decisions":[],"open_tasks":[],"names":[],"preferences":[]}',
  'facts: short sentences. Keep exact numbers, dates, versions and file names.',
  'decisions: choices that were made.',
  'open_tasks: work that is not done yet.',
  'names: people, projects, products, places and code names.',
  'preferences: what the user likes or wants.',
  'Keep every item of the previous summary, unless a new turn replaces it. Never invent facts.',
  'Drop greetings and filler.',
].join('\n');

/** qwen3 models read /no_think in the user turn. It stops the reasoning even when think:false is not enough. */
export function withNoThink(prompt: string, model: string): string {
  return /qwen3/i.test(model) ? `${prompt}\n\n/no_think` : prompt;
}

function render(turns: TurnText[]): string {
  return turns.map((turn) => `${turn.role.toUpperCase()}: ${turn.content.slice(0, MESSAGE_CHARS)}`).join('\n\n');
}

function batches(turns: TurnText[]): TurnText[][] {
  const result: TurnText[][] = [];
  let current: TurnText[] = [];
  let size = 0;
  for (const turn of turns) {
    const length = Math.min(turn.content.length, MESSAGE_CHARS) + turn.role.length + 4;
    if (current.length > 0 && size + length > BATCH_CHARS) {
      result.push(current);
      current = [];
      size = 0;
    }
    current.push(turn);
    size += length;
  }
  if (current.length > 0) result.push(current);
  return result;
}

const stateLines = (state: SummaryState): string[] => Object.values(state).flat();

/** Used when the model fails, or answers in the wrong shape. The key lines of the turns go into the summary as they are. */
function extractiveMerge(previous: SummaryState, batch: TurnText[]): SummaryState {
  return { ...previous, facts: addLines(previous.facts, keyLines(batch)) };
}

/** Adds the old lines and the new sentences that hold a name or a number which the model dropped. */
function restoreDropped(answer: SummaryState, previous: SummaryState, batch: TurnText[]): SummaryState {
  const candidates = [...stateLines(previous), ...batch.flatMap((turn) => sentencesOf(turn.content))];
  const dropped = linesWithMissingAnchors(candidates, renderSummary(answer, Infinity));
  return { ...answer, facts: addLines(answer.facts, dropped) };
}

async function foldBatch(call: SummarizeCall, previous: SummaryState, batch: TurnText[]): Promise<SummaryState> {
  const prompt = `${SUMMARY_INSTRUCTION}\n\nPrevious summary:\n${renderSummary(previous) || '(none)'}\n\nNew turns:\n${render(batch)}`;
  const answer = parseModelAnswer(await call(prompt).catch(() => ''));
  const anchors = anchorsOf(`${renderSummary(previous, Infinity)}\n${batch.map((turn) => turn.content).join('\n')}`);
  if (answer === null || coverage(anchors, renderSummary(answer, Infinity)) < MIN_COVERAGE) return extractiveMerge(previous, batch);
  return restoreDropped(answer, previous, batch);
}

/**
 * Folds the turns into the summary, one batch at a time, so a long history fits the summarizer window.
 * The summary is markdown with fixed headings. A name or a number is never lost: the lines that hold it are added back.
 */
export async function summarizeTurns(call: SummarizeCall, previous: string, turns: TurnText[]): Promise<string> {
  let state: SummaryState = previous.trim() === '' ? emptyState() : parseSummary(previous);
  for (const batch of batches(turns)) state = await foldBatch(call, state, batch);
  return renderSummary(state);
}
