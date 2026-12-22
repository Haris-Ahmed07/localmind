const CHARS_PER_TOKEN = 4;
const WARN_RATIO = 0.8;

export const estimateTokens = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN);

export interface HasContent {
  content: string;
}

export function estimateTotal(messages: HasContent[], system: string): number {
  return messages.reduce((sum, m) => sum + estimateTokens(m.content), estimateTokens(system));
}

export function nearLimit(used: number, numCtx: number): boolean {
  return used >= numCtx * WARN_RATIO;
}
