import { MAX_SYSTEM_PROMPT_CHARS, type MemoryScope, type Project, type ProjectInput, type ProjectTemplate } from './projectApi.js';

export type ThinkChoice = 'default' | 'on' | 'off';

/** The project page form as the user edits it. */
export interface ProjectForm {
  name: string;
  icon: string;
  description: string;
  systemPrompt: string;
  /** Blank means "use the model that the chat picks". */
  model: string;
  think: ThinkChoice;
  temperature: number | null;
  numCtx: number | null;
  memoryScope: MemoryScope;
}

export const DEFAULT_ICON = 'Folder';
export const EMPTY_FORM: ProjectForm = {
  name: '', icon: DEFAULT_ICON, description: '', systemPrompt: '', model: '', think: 'default', temperature: null, numCtx: null, memoryScope: 'global',
};

export const MEMORY_SCOPE_OPTIONS: Array<{ value: MemoryScope; label: string; description: string }> = [
  { value: 'global', label: 'Global', description: 'The chats use all memories. New memories are tagged with this project.' },
  { value: 'project', label: 'This project only', description: 'The chats see only the memories that came from this project.' },
  { value: 'off', label: 'Off', description: 'The chats do not use memory and do not save any.' },
];

const thinkOf = (value: boolean | undefined): ThinkChoice => (value === undefined ? 'default' : value ? 'on' : 'off');

export function formFromProject(project: Project): ProjectForm {
  return {
    name: project.name,
    icon: project.icon,
    description: project.description,
    systemPrompt: project.systemPrompt,
    model: project.model ?? '',
    think: thinkOf(project.think),
    temperature: project.options?.temperature ?? null,
    numCtx: project.options?.num_ctx ?? null,
    memoryScope: project.memoryScope,
  };
}

/** A template fills the role. A name that the user already typed stays. */
export function applyTemplate(form: ProjectForm, template: ProjectTemplate): ProjectForm {
  return { ...form, name: form.name.trim() === '' ? template.name : form.name, icon: template.icon, description: template.description, systemPrompt: template.systemPrompt };
}

export type FormResult = { ok: true; input: ProjectInput } | { ok: false; error: string };

export function formToInput(form: ProjectForm): FormResult {
  const name = form.name.trim();
  if (name === '') return { ok: false, error: 'Give the project a name.' };
  if (form.systemPrompt.length > MAX_SYSTEM_PROMPT_CHARS) return { ok: false, error: `The system prompt is longer than ${MAX_SYSTEM_PROMPT_CHARS.toLocaleString()} characters.` };
  const options = {
    ...(form.temperature !== null && { temperature: form.temperature }),
    ...(form.numCtx !== null && { num_ctx: form.numCtx }),
  };
  return {
    ok: true,
    input: {
      name,
      icon: form.icon.trim() || DEFAULT_ICON,
      description: form.description,
      systemPrompt: form.systemPrompt,
      memoryScope: form.memoryScope,
      ...(form.model !== '' && { model: form.model }),
      ...(form.think !== 'default' && { think: form.think === 'on' }),
      ...(Object.keys(options).length > 0 && { options }),
    },
  };
}

export function isDirty(a: ProjectForm, b: ProjectForm): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

export type CountTone = 'normal' | 'warn' | 'danger';
const WARN_SHARE = 0.9;

/** The color of the character count of the system prompt. */
export function countTone(length: number): CountTone {
  if (length > MAX_SYSTEM_PROMPT_CHARS) return 'danger';
  return length >= MAX_SYSTEM_PROMPT_CHARS * WARN_SHARE ? 'warn' : 'normal';
}
