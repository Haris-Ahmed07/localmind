import { isPlainObject, type JsonObject } from '../presets.js';
import { HttpError } from '../errors.js';
import type { HarnessSettings } from './settings.js';
import { stripThink } from './text.js';

export const ROUTER_MODEL = 'router/auto';
export type Tier = 'fast' | 'smart' | 'coder' | 'vision';

const LONG_PROMPT_CHARS = 1500;
const CLASSIFIER_PROMPT_CHARS = 2000;
const CODE_SIGNALS = /```|\b(function|def|class|bug|stack ?trace|exception|compile[dr]?|regex|sql|refactor|typescript|javascript|python|rust|golang|java|c\+\+|html|css|api endpoint|unit test)\b|=>|\bconst\s+\w+\s*=|#include|\bimport\s+\w+/i;
const COMPLEX_SIGNALS = /\b(analy[sz]e|step[- ]by[- ]step|compare|prove|explain why|trade-?offs?|in depth|derive|design a)\b/i;
const TIER_WORDS: readonly Tier[] = ['coder', 'smart', 'fast'];
const isWord = (words: string[], tier: Tier): boolean => words.includes(tier);
const FALLBACKS: Record<Tier, Tier[]> = { vision: ['vision', 'smart', 'fast'], coder: ['coder', 'smart', 'fast'], smart: ['smart', 'fast'], fast: ['fast'] };

export function isRouterModel(model: unknown): boolean {
  return model === ROUTER_MODEL;
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part) => (isPlainObject(part) && typeof part.text === 'string' ? part.text : '')).join('\n');
}

function hasImage(body: JsonObject): boolean {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (Array.isArray(body.images) && body.images.length > 0) return true;
  return messages.some((message) => {
    if (!isPlainObject(message)) return false;
    if (Array.isArray(message.images) && message.images.length > 0) return true;
    return Array.isArray(message.content) && message.content.some((part) => isPlainObject(part) && (part.type === 'image_url' || part.type === 'image'));
  });
}

/** The text that decides the tier: the last user message, or the prompt of /api/generate. */
function promptText(body: JsonObject): string {
  if (typeof body.prompt === 'string') return body.prompt;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (isPlainObject(message) && message.role === 'user') return contentText(message.content);
  }
  return '';
}

/** Rules in order: images, code, long or complex or think, otherwise fast. */
export function classifyByRules(body: JsonObject): Tier {
  if (hasImage(body)) return 'vision';
  const text = promptText(body);
  if (CODE_SIGNALS.test(text)) return 'coder';
  const wantsThink = body.think === true || (typeof body.reasoning_effort === 'string' && body.reasoning_effort !== 'none');
  if (wantsThink || text.length > LONG_PROMPT_CHARS || COMPLEX_SIGNALS.test(text)) return 'smart';
  return 'fast';
}

/** Parses the one word answer of the classifier. Reasoning blocks are removed first. Null when unclear. */
export function parseTierAnswer(answer: string): Tier | null {
  const words = stripThink(answer).toLowerCase().match(/[a-z]+/g) ?? [];
  return TIER_WORDS.find((tier) => isWord(words, tier)) ?? null;
}

export function modelForTier(tier: Tier, tiers: HarnessSettings['router']): string {
  for (const candidate of FALLBACKS[tier]) if (tiers[candidate] !== '') return tiers[candidate];
  throw new HttpError(400, 'router/auto needs at least the "fast" tier. Set the router tiers in the Harness tab.');
}

export type Classifier = (model: string, prompt: string) => Promise<string>;

/** Chooses the model for a router/auto request. */
export async function chooseModel(body: JsonObject, settings: HarnessSettings['router'], classify?: Classifier): Promise<{ model: string; tier: Tier }> {
  let tier = classifyByRules(body);
  if (settings.llmClassifier && classify && settings.fast !== '' && tier !== 'vision') {
    const answer = await classify(settings.fast, promptText(body).slice(0, CLASSIFIER_PROMPT_CHARS)).catch(() => '');
    tier = parseTierAnswer(answer) ?? tier;
  }
  return { model: modelForTier(tier, settings), tier };
}

export const CLASSIFIER_INSTRUCTION =
  'Classify the request for model routing. Answer with exactly one word: "fast" (simple chat), "smart" (hard reasoning or long analysis) or "coder" (programming).';

export function routerListEntries(now = new Date()): { tag: JsonObject; openAi: JsonObject } {
  return {
    tag: {
      name: ROUTER_MODEL, model: ROUTER_MODEL, modified_at: now.toISOString(), size: 0, digest: '',
      details: { format: 'router', family: 'router', families: ['router'], parameter_size: '', quantization_level: '' },
    },
    openAi: { id: ROUTER_MODEL, object: 'model', created: Math.floor(now.getTime() / 1000), owned_by: 'router' },
  };
}

export function routerShowEntry(): JsonObject {
  return {
    modelfile: '# Virtual model. The server picks a real model for each request.',
    parameters: '', template: '',
    details: { format: 'router', family: 'router', families: ['router'], parameter_size: '', quantization_level: '' },
    model_info: {},
    capabilities: ['completion', 'vision', 'tools', 'thinking'],
  };
}
