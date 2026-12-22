import { extractJson, stripLeadingReasoning } from '../harness/text.js';
import { isPlainObject } from '../presets.js';

const SUMMARY_SECTIONS = ['facts', 'decisions', 'open_tasks', 'names', 'preferences'] as const;
export type SummarySection = (typeof SUMMARY_SECTIONS)[number];
export type SummaryState = Record<SummarySection, string[]>;

const HEADINGS: Record<SummarySection, string> = {
  facts: 'Facts', decisions: 'Decisions', open_tasks: 'Open tasks', names: 'Names', preferences: 'Preferences',
};
// The summary lives in the prompt, so it has a size cap. The oldest lines of the longest section go first.
const MAX_SUMMARY_CHARS = 4000;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

export const emptyState = (): SummaryState => ({ facts: [], decisions: [], open_tasks: [], names: [], preferences: [] });

const normalize = (line: string): string => line.toLowerCase().replace(/\s+/g, ' ').trim();

/** Adds the lines that the target does not hold yet (compared without case and extra spaces). */
export function addLines(target: string[], lines: readonly string[]): string[] {
  const seen = new Set(target.map(normalize));
  const result = [...target];
  for (const line of lines) {
    const clean = line.replace(/\s+/g, ' ').trim();
    if (clean !== '' && !seen.has(normalize(clean))) {
      seen.add(normalize(clean));
      result.push(clean);
    }
  }
  return result;
}

export function renderSummary(state: SummaryState, maxChars = MAX_SUMMARY_CHARS): string {
  const lists = Object.fromEntries(SUMMARY_SECTIONS.map((section) => [section, [...state[section]]])) as SummaryState;
  const render = (): string => SUMMARY_SECTIONS.filter((section) => lists[section].length > 0)
    .map((section) => `## ${HEADINGS[section]}\n${lists[section].map((line) => `- ${line}`).join('\n')}`).join('\n\n');
  let text = render();
  while (text.length > maxChars) {
    const longest = SUMMARY_SECTIONS.reduce((best, section) => (lists[section].length > lists[best].length ? section : best), SUMMARY_SECTIONS[0]);
    if (lists[longest].length <= 1) break;
    lists[longest].shift();
    text = render();
  }
  return text;
}

function sectionOfHeading(line: string): SummarySection | null {
  const match = /^#{1,6}\s*(.+?)\s*:?\s*$/.exec(line);
  const title = match?.[1]?.toLowerCase();
  return SUMMARY_SECTIONS.find((section) => HEADINGS[section].toLowerCase() === title) ?? null;
}

/** Reads a stored summary. Text from an older version, without our headings, becomes facts. */
export function parseSummary(text: string): SummaryState {
  const state = emptyState();
  let section: SummarySection = 'facts';
  for (const line of text.split('\n')) {
    const heading = sectionOfHeading(line);
    if (heading !== null) section = heading;
    else if (line.trim() !== '') state[section] = addLines(state[section], [line.replace(BULLET, '')]);
  }
  return state;
}

function listOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): string[] => (typeof item === 'string' ? [item] : typeof item === 'number' ? [String(item)] : []));
}

/** Reads the JSON answer of the model. Null when there is no object with at least one of our lists. */
export function parseModelAnswer(answer: string): SummaryState | null {
  const data = extractJson(stripLeadingReasoning(answer), 'object');
  if (!isPlainObject(data) || !SUMMARY_SECTIONS.some((section) => Array.isArray(data[section]))) return null;
  const state = emptyState();
  for (const section of SUMMARY_SECTIONS) state[section] = addLines([], listOf(data[section]));
  return state;
}
