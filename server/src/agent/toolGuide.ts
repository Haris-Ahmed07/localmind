import type { JsonObject } from '../presets.js';

const WEB_TOOLS = ['web_search', 'fetch_url', 'deep_research'] as const;

/**
 * Small local models often answer "I cannot access websites" even when web tools are attached.
 * A short, fixed guide in the system message fixes that. It depends only on the tool names,
 * so the prompt prefix stays the same from turn to turn (KV cache).
 */
export function toolGuide(toolNames: readonly string[]): string {
  const names = new Set(toolNames);
  const web = WEB_TOOLS.filter((name) => names.has(name));
  if (web.length === 0) return '';
  const lines = [
    '# Tools',
    'You have live internet access through tools. Never say that you cannot access websites or the internet.',
  ];
  if (names.has('fetch_url')) lines.push('- When the user gives a URL or names a public page (for example a GitHub profile), call fetch_url with the full URL and answer from its content.');
  if (names.has('web_search')) lines.push('- For current facts, news, prices or anything you are not sure about, call web_search first.');
  if (names.has('deep_research')) lines.push('- For broad or complex questions that need several sources, call deep_research.');
  lines.push('- Cite the pages you used.');
  return lines.join('\n');
}

/** Adds the guide to the first system message, or as a new first system message. */
export function withToolGuide(messages: JsonObject[], toolNames: readonly string[]): JsonObject[] {
  const guide = toolGuide(toolNames);
  if (guide === '') return messages;
  const first = messages[0];
  if (first?.role === 'system' && typeof first.content === 'string') {
    return [{ ...first, content: `${first.content}\n\n${guide}` }, ...messages.slice(1)];
  }
  return [{ role: 'system', content: guide }, ...messages];
}
