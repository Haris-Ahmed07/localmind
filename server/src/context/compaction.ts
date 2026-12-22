import { estimateTokens } from './budget.js';

const TARGET_PERCENT = 40;
const MIN_SUMMARY_TOKENS = 150;
const MAX_SUMMARY_TOKENS = 600;
const SUMMARY_SHARE = 0.1;

export interface PlanInput {
  /** Token cost of each message that is not folded yet, oldest first. */
  costs: number[];
  /** Tokens of the system prompt, instructions, memories and the current summary. */
  fixedTokens: number;
  budget: number;
  compactAtPercent: number;
  keepRecentTurns: number;
}

export function summaryReserve(budget: number): number {
  return Math.min(MAX_SUMMARY_TOKENS, Math.max(MIN_SUMMARY_TOKENS, Math.floor(budget * SUMMARY_SHARE)));
}

export function promptTokens(input: Pick<PlanInput, 'costs' | 'fixedTokens'>): number {
  return input.fixedTokens + input.costs.reduce((sum, cost) => sum + cost, 0);
}

/**
 * How many of the oldest messages to fold into the summary, or null when no compaction is due.
 * It compacts in one big step down to about 40% of the budget, and never touches the last keepRecentTurns messages.
 */
export function planCompaction(input: PlanInput): number | null {
  const { costs, fixedTokens, budget, compactAtPercent, keepRecentTurns } = input;
  if (promptTokens(input) <= (budget * compactAtPercent) / 100) return null;
  const maxFold = costs.length - keepRecentTurns;
  if (maxFold < 1) return null;
  const target = (budget * TARGET_PERCENT) / 100;
  let remaining = costs.reduce((sum, cost) => sum + cost, 0);
  let fold = 0;
  while (fold < maxFold && fixedTokens + summaryReserve(budget) + remaining > target) {
    remaining -= costs[fold] ?? 0;
    fold++;
  }
  return Math.max(fold, 1);
}

export function messageCost(chars: number, charsPerToken: number | null): number {
  return estimateTokens(chars, charsPerToken);
}
