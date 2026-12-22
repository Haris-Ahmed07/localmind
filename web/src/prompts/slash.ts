import type { SavedPrompt } from './promptApi.js';

export interface SlashItem {
  id: string;
  /** With the "/". */
  command: string;
  label: string;
  description: string;
  kind: 'builtin' | 'prompt';
  /** The prompt text. Built-in commands have none. */
  text?: string;
  tags: string[];
}

/** Commands of the chat itself. They run at once. A saved prompt cannot take their names. */
const BUILT_IN_ITEMS: readonly SlashItem[] = [
  { id: 'builtin:compact', command: '/compact', label: 'Compact', description: 'Summarize older messages to free space', kind: 'builtin', tags: [] },
];

const SELECTION = '{{selection}}';
const PLACEHOLDER = /\{\{(selection|input)\}\}/g;
const PREVIEW_CHARS = 90;

/**
 * The text after the "/" while the user types the command, or null when the menu must be closed.
 * The command is the first word of the message. A space, a new line or a caret before the "/" closes the menu.
 */
export function slashQuery(text: string, caret: number): string | null {
  if (!text.startsWith('/') || caret < 1) return null;
  const typed = text.slice(0, caret);
  return /\s/.test(typed) ? null : typed.slice(1).toLowerCase();
}

export function buildSlashItems(prompts: readonly SavedPrompt[]): SlashItem[] {
  const own: SlashItem[] = prompts.map((prompt) => ({
    id: prompt.id, command: prompt.command, label: prompt.name, description: prompt.text.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_CHARS), kind: 'prompt', text: prompt.text, tags: prompt.tags,
  }));
  return [...BUILT_IN_ITEMS, ...own];
}

/** Rank 0 is the best. The command that starts with the query comes first, then a command, a name or a tag that contains it. */
function rank(item: SlashItem, query: string): number | null {
  if (query === '') return 0;
  const command = item.command.slice(1).toLowerCase();
  if (command.startsWith(query)) return 0;
  if (command.includes(query)) return 1;
  if (item.label.toLowerCase().includes(query)) return 2;
  return item.tags.some((tag) => tag.includes(query)) ? 3 : null;
}

export function filterSlashItems(items: readonly SlashItem[], query: string): SlashItem[] {
  const needle = query.trim().toLowerCase();
  return items
    .flatMap((item) => {
      const score = rank(item, needle);
      return score === null ? [] : [{ item, score }];
    })
    .sort((a, b) => a.score - b.score || a.item.command.localeCompare(b.item.command))
    .map(({ item }) => item);
}

export interface Inserted {
  text: string;
  /** Where the cursor goes: at the first {{input}}, or at the end. */
  caret: number;
}

/** Fills {{selection}} with the selected text and cuts out every {{input}}. The cursor stays at the first {{input}}. */
export function insertPrompt(template: string, selection: string): Inserted {
  let text = '';
  let caret: number | null = null;
  let last = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    text += template.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0] === SELECTION) text += selection;
    else caret ??= text.length;
  }
  text += template.slice(last);
  return { text, caret: caret ?? text.length };
}
