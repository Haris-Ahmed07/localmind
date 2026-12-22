import type { JsonObject } from '../presets.js';

export interface PromptParts {
  system: string;
  instructions: string;
  memories: string[];
  summary: string;
  messages: JsonObject[];
}

/**
 * Fixed order: system prompt, instructions, memories, summary, messages. Messages are append only.
 * The first message does not change between compactions, so Ollama keeps its KV cache.
 */
export function systemText({ system, instructions, memories, summary }: Omit<PromptParts, 'messages'>): string {
  const blocks: string[] = [];
  if (system.trim() !== '') blocks.push(system.trim());
  if (instructions.trim() !== '') blocks.push(`# Instructions\n${instructions.trim()}`);
  if (memories.length > 0) blocks.push(`# Memories\n${memories.map((m) => `- ${m}`).join('\n')}`);
  if (summary.trim() !== '') blocks.push(`# Summary so far\n${summary.trim()}`);
  return blocks.join('\n\n');
}

export function buildPrompt(parts: PromptParts): JsonObject[] {
  const text = systemText(parts);
  return text === '' ? parts.messages : [{ role: 'system', content: text }, ...parts.messages];
}
