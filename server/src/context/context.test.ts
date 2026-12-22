import { describe, expect, it } from 'vitest';
import { calibrate, estimateTokens, promptBudget } from './budget.js';
import { messageCost, planCompaction, promptTokens, summaryReserve } from './compaction.js';
import { buildPrompt } from './prompt.js';
import { anchorsOf, coverage, keyLines } from './extractive.js';
import { summarizeTurns, withNoThink } from './summarizer.js';
import { parseModelAnswer, parseSummary, renderSummary } from './summaryFormat.js';
import { stripLeadingReasoning } from '../harness/text.js';
import { trimToolOutputs } from './trim.js';

describe('budget', () => {
  it('is num_ctx minus the reserved output (1024 when num_predict is unset)', () => {
    expect(promptBudget(8192, 512)).toBe(7680);
    expect(promptBudget(8192, undefined)).toBe(7168);
    expect(promptBudget(8192, -1)).toBe(7168);
    expect(promptBudget(2048, 4000)).toBe(512);
  });

  it('estimates with 3.5 chars per token, then with the calibrated value', () => {
    expect(estimateTokens(350, null)).toBe(100);
    expect(estimateTokens(350, 5)).toBe(70);
  });

  it('calibrates from prompt_eval_count and ignores bad samples', () => {
    expect(calibrate(null, 4000, 1000)).toBe(4);
    expect(calibrate(4, 4000, 10)).toBe(4);
    expect(calibrate(null, 4000, null)).toBeNull();
    expect(calibrate(3.5, 40_000, 2000)).toBe(3.5); // looks like a cache hit: 20 chars per token
    expect(calibrate(null, 100, 40)).toBeNull(); // 1.67 would be fine but the sample is below 50 tokens
  });
});

describe('compaction plan', () => {
  const base = { fixedTokens: 100, budget: 1000, compactAtPercent: 75, keepRecentTurns: 3 };
  const costs = (n: number, each: number): number[] => Array.from({ length: n }, () => each);

  it('does nothing below the threshold', () => {
    expect(planCompaction({ ...base, costs: costs(4, 100) })).toBeNull();
  });

  it('folds the oldest messages down to about 40% and keeps the recent turns', () => {
    const input = { ...base, keepRecentTurns: 1, costs: costs(10, 100) }; // 1100 tokens
    const fold = planCompaction(input);
    expect(fold).not.toBeNull();
    const kept = input.costs.slice(fold ?? 0);
    expect(kept.length).toBeGreaterThanOrEqual(1);
    expect(promptTokens({ costs: kept, fixedTokens: 100 }) + summaryReserve(1000)).toBeLessThanOrEqual(400);
  });

  it('never folds into the recent turns, even when they are big', () => {
    expect(planCompaction({ ...base, costs: costs(10, 100) })).toBe(7);
    expect(planCompaction({ ...base, costs: costs(4, 400) })).toBe(1);
    expect(planCompaction({ ...base, costs: costs(3, 900) })).toBeNull();
  });

  it('costs a message from its characters', () => {
    expect(messageCost(700, 3.5)).toBe(200);
  });
});

describe('prompt layout', () => {
  const parts = { system: 'You help.', instructions: 'Be brief.', memories: ['likes tea'], summary: '', messages: [{ role: 'user', content: 'hi' }] };

  it('uses the fixed order system, instructions, memories, summary, messages', () => {
    const [system, ...rest] = buildPrompt({ ...parts, summary: 'old facts' });
    const text = String(system?.content);
    expect(text.indexOf('You help.')).toBeLessThan(text.indexOf('# Instructions'));
    expect(text.indexOf('# Instructions')).toBeLessThan(text.indexOf('# Memories'));
    expect(text.indexOf('# Memories')).toBeLessThan(text.indexOf('# Summary so far'));
    expect(rest).toEqual(parts.messages);
  });

  it('keeps the prefix of the previous prompt when a message is appended', () => {
    const first = buildPrompt(parts);
    const next = buildPrompt({ ...parts, messages: [...parts.messages, { role: 'assistant', content: 'hello' }, { role: 'user', content: 'more' }] });
    expect(JSON.stringify(next).startsWith(JSON.stringify(first).slice(0, -1))).toBe(true);
  });

  it('adds no system message when everything is empty', () => {
    expect(buildPrompt({ system: '', instructions: '', memories: [], summary: '', messages: parts.messages })).toEqual(parts.messages);
  });
});

describe('tool output trimming', () => {
  const tool = (content: string) => ({ role: 'tool', content });

  it('keeps the newest 2 results and elides older ones', () => {
    const out = trimToolOutputs([{ role: 'user', content: 'q' }, tool('a'.repeat(50)), tool('b'), tool('c')]);
    expect(out[1]?.content).toBe('[tool result elided: 50 chars]');
    expect(out[2]?.content).toBe('b');
    expect(out[3]?.content).toBe('c');
    expect(out[0]?.content).toBe('q');
  });

  it('does not change the input', () => {
    const input = [tool('x'), tool('y'), tool('z')];
    trimToolOutputs(input);
    expect(input[0]?.content).toBe('x');
  });
});

describe('summarizeTurns', () => {
  const json = (state: Record<string, string[]>): string => JSON.stringify({ facts: [], decisions: [], open_tasks: [], names: [], preferences: [], ...state });
  const turns = [
    { role: 'user', content: 'My dog is Biscuit and the budget is 4500 euros.' },
    { role: 'assistant', content: 'Noted.' },
  ];

  it('renders the JSON answer as markdown with fixed headings and strips think blocks', async () => {
    const answer = `<think>hmm</think>${json({ facts: ['Biscuit is the dog. Budget 4500 euros.'], preferences: ['likes tea'] })}`;
    const result = await summarizeTurns(async () => answer, '', turns);
    expect(result).toBe('## Facts\n- Biscuit is the dog. Budget 4500 euros.\n\n## Preferences\n- likes tea');
  });

  it('reads a JSON answer that has reasoning in front of it', async () => {
    const result = await summarizeTurns(async () => `We are given a chat. Let me write it.\n${json({ facts: ['Biscuit, 4500 euros'] })}`, '', turns);
    expect(result).toContain('Biscuit, 4500 euros');
  });

  it('falls back to the key lines when the model fails, answers in prose or only reasons', async () => {
    for (const call of [async () => { throw new Error('down'); }, async () => 'The user has a dog.', async () => '<think>never ends']) {
      const result = await summarizeTurns(call, '## Facts\n- old fact 77', turns);
      expect(result).toContain('old fact 77');
      expect(result).toContain('Biscuit');
      expect(result).toContain('4500');
      expect(result).not.toContain('Noted');
    }
  });

  it('adds back the names and numbers that the model dropped', async () => {
    const result = await summarizeTurns(async () => json({ facts: ['The user has a dog and a budget. Biscuit is its name. It costs 4500 euros.'] }), '## Facts\n- Server runs on port 8123', turns);
    expect(result).toContain('port 8123');
    expect(result).toContain('Biscuit');
  });

  it('does not trust an answer that drops most of the known names', async () => {
    const result = await summarizeTurns(async () => json({ facts: ['Something happened.'] }), '', turns);
    expect(result).toContain('Biscuit');
    expect(result).not.toContain('Something happened');
  });

  it('sends the previous summary as the same markdown, and folds long histories in several calls', async () => {
    const prompts: string[] = [];
    const long = Array.from({ length: 10 }, () => ({ role: 'user', content: 'x'.repeat(2400) }));
    await summarizeTurns(async (prompt) => { prompts.push(prompt); return json({ facts: ['one fact'] }); }, '', long);
    expect(prompts.length).toBeGreaterThan(2);
    expect(prompts[1]).toContain('Previous summary:\n## Facts\n- one fact');
  });

  it('adds /no_think for qwen3 only', () => {
    expect(withNoThink('hi', 'qwen3:4b')).toBe('hi\n\n/no_think');
    expect(withNoThink('hi', 'hf.co/unsloth/Qwen3-4B-GGUF:Q4_K_M')).toContain('/no_think');
    expect(withNoThink('hi', 'llama3.1:8b')).toBe('hi');
  });
});

describe('summary format', () => {
  it('round trips through markdown, and takes old free text as facts', () => {
    const state = parseSummary('## Facts\n- a 12\n\n## Open tasks\n- ship it');
    expect(state.facts).toEqual(['a 12']);
    expect(state.open_tasks).toEqual(['ship it']);
    expect(renderSummary(state)).toBe('## Facts\n- a 12\n\n## Open tasks\n- ship it');
    expect(parseSummary('- user likes tea\nplain line').facts).toEqual(['user likes tea', 'plain line']);
  });

  it('rejects an answer without our lists', () => {
    expect(parseModelAnswer('{"summary":"x"}')).toBeNull();
    expect(parseModelAnswer('no json')).toBeNull();
  });

  it('drops the oldest lines when over the size cap', () => {
    const state = parseSummary(Array.from({ length: 50 }, (_, i) => `- line number ${i} ${'x'.repeat(30)}`).join('\n'));
    const text = renderSummary(state, 500);
    expect(text.length).toBeLessThanOrEqual(500);
    expect(text).toContain('line number 49');
    expect(text).not.toContain('line number 0 ');
  });
});

describe('extractive facts', () => {
  it('finds numbers, identifiers and names, but not the first word of a sentence', () => {
    const anchors = anchorsOf('Yesterday Maria moved server.ts to port 8123. The budget is 4,500 euros on 2026-01-05.');
    expect(anchors).toEqual(expect.arrayContaining(['maria', 'server.ts', '8123', '4,500', '2026-01-05']));
    expect(anchors).not.toContain('yesterday');
    expect(anchors).not.toContain('the');
  });

  it('ignores list markers', () => {
    expect(anchorsOf('1. Install it\n2. Run it')).toEqual([]);
  });

  it('keeps sentences with names, numbers or decisions', () => {
    const lines = keyLines([{ role: 'user', content: 'Hello there. We decided to use Postgres. Nice weather today.' }]);
    expect(lines).toEqual(['We decided to use Postgres.']);
  });

  it('measures coverage', () => {
    expect(coverage(['a1', 'b2'], 'has A1 only')).toBe(0.5);
    expect(coverage([], 'x')).toBe(1);
  });
});

describe('reasoning strip', () => {
  it('cuts reasoning before a marker, and leaves other text alone', () => {
    expect(stripLeadingReasoning('We are given a talk. Let me think.\nSummary:\n- fact')).toBe('- fact');
    expect(stripLeadingReasoning('Okay, so first.\n**Final answer:** done')).toBe('done');
    expect(stripLeadingReasoning('We are given a talk with no marker')).toBe('We are given a talk with no marker');
    expect(stripLeadingReasoning('Summary: a plain answer')).toBe('Summary: a plain answer');
    expect(stripLeadingReasoning('<think>x</think>ok')).toBe('ok');
  });
});
