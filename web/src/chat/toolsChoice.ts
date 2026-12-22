import type { ToolOption } from '../lib/agentApi.js';

const STORAGE_KEY = 'aiServer.chatTools.v2';
// v1 saved "off" as the default. v2 starts with tools on, so the model can search the web.
const LEGACY_KEY = 'aiServer.chatTools';

/** What the user chose on the Chat page. Tools are on until the user turns them off. */
export interface ToolsChoice {
  on: boolean;
  /** Tools the user unchecked. A tool that is new on the server starts checked. */
  disabled: string[];
  collections: string[];
  /** The Knowledge and Memory switches. Null follows the harness setting until the user chooses. */
  autoKnowledge: boolean | null;
  memory: boolean | null;
}

export const DEFAULT_TOOLS_CHOICE: ToolsChoice = { on: true, disabled: [], collections: [], autoKnowledge: null, memory: null };

export function loadToolsChoice(): ToolsChoice {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const raw: unknown = JSON.parse(saved ?? localStorage.getItem(LEGACY_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return DEFAULT_TOOLS_CHOICE;
    const value = raw as Partial<ToolsChoice>;
    // A legacy choice keeps its other fields, but takes the new "on" default.
    if (saved === null) value.on = true;
    const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
    const flag = (item: unknown): boolean | null => (typeof item === 'boolean' ? item : null);
    return { on: value.on !== false, disabled: strings(value.disabled), collections: strings(value.collections), autoKnowledge: flag(value.autoKnowledge), memory: flag(value.memory) };
  } catch {
    return DEFAULT_TOOLS_CHOICE;
  }
}

export function saveToolsChoice(choice: ToolsChoice): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
}

/** Tool names to send. An empty list gives a plain chat with no tool loop. */
export function selectedTools(choice: ToolsChoice, options: ToolOption[]): string[] {
  if (!choice.on) return [];
  return options.filter((o) => o.enabled && o.unavailable === null && !choice.disabled.includes(o.name)).map((o) => o.name);
}
