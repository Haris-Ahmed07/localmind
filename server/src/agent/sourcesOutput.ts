import type { Response } from 'express';
import type { SourceRef } from '../knowledge/autoKnowledge.js';
import { isPlainObject } from '../presets.js';
import type { AgentOutput } from './output.js';

/** Header values are small. Sources that do not fit are left out of the header. */
const MAX_SOURCES_HEADER_CHARS = 4000;

/** JSON for the x-sources header: ASCII only, cut to the size cap. */
function sourcesHeader(sources: readonly SourceRef[]): string {
  const ascii = (list: readonly SourceRef[]): string => JSON.stringify(list).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  let list = [...sources];
  while (list.length > 0 && ascii(list).length > MAX_SOURCES_HEADER_CHARS) list = list.slice(0, -1);
  return ascii(list);
}

/**
 * Tells the client which sources went into the prompt.
 * Ollama stream: an NDJSON line {"event":"sources"}. Ollama JSON: a `sources` field. OpenAI format: the x-sources header only.
 */
export function announceSources(res: Response, output: AgentOutput, format: { openAi: boolean; stream: boolean }, sources: readonly SourceRef[]): void {
  if (sources.length === 0) return;
  if (format.openAi) {
    res.setHeader('x-sources', sourcesHeader(sources));
    return;
  }
  if (format.stream) {
    // An empty content chunk opens the stream, then the event line follows it.
    output.onEvent({ type: 'content', text: '' });
    res.write(`${JSON.stringify({ event: 'sources', sources })}\n`);
    return;
  }
  const send = res.json.bind(res);
  res.json = (body: unknown) => send(isPlainObject(body) && body.done === true ? { ...body, sources } : body);
}
