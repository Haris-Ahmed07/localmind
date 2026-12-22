import type { Preset } from './types.js';

export type ThinkChoice = 'default' | 'true' | 'false';

export interface OptionForm {
  num_ctx: string;
  num_predict: string;
  temperature: string;
  top_p: string;
  top_k: string;
  min_p: string;
  repeat_penalty: string;
  seed: string;
  stop: string;
  keep_alive: string;
  think: ThinkChoice;
}

export interface PresetForm extends OptionForm {
  system: string;
  extraOptions: string;
}

type NumberKey = 'num_ctx' | 'num_predict' | 'temperature' | 'top_p' | 'top_k' | 'min_p' | 'repeat_penalty' | 'seed';

export const NUMBER_FIELDS: ReadonlyArray<{ key: NumberKey; label: string; integer: boolean }> = [
  { key: 'num_ctx', label: 'num_ctx', integer: true },
  { key: 'num_predict', label: 'num_predict', integer: true },
  { key: 'temperature', label: 'temperature', integer: false },
  { key: 'top_p', label: 'top_p', integer: false },
  { key: 'top_k', label: 'top_k', integer: true },
  { key: 'min_p', label: 'min_p', integer: false },
  { key: 'repeat_penalty', label: 'repeat_penalty', integer: false },
  { key: 'seed', label: 'seed', integer: true },
];

export const EMPTY_OPTION_FORM: OptionForm = {
  num_ctx: '', num_predict: '', temperature: '', top_p: '', top_k: '', min_p: '',
  repeat_penalty: '', seed: '', stop: '', keep_alive: '', think: 'default',
};

export const EMPTY_PRESET_FORM: PresetForm = { ...EMPTY_OPTION_FORM, system: '', extraOptions: '' };

class FormError extends Error {}

function parseNumber(label: string, raw: string, integer: boolean): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value))) {
    throw new FormError(`${label} must be ${integer ? 'a whole number' : 'a number'}.`);
  }
  return value;
}

/** Builds the Ollama "options" object from the form. Blank fields are left out. */
export function buildOptions(form: OptionForm): Record<string, unknown> {
  const options: Record<string, unknown> = {};
  for (const { key, label, integer } of NUMBER_FIELDS) {
    if (form[key].trim() !== '') options[key] = parseNumber(label, form[key].trim(), integer);
  }
  const stop = form.stop.split('\n').map((item) => item.trim()).filter(Boolean);
  if (stop.length > 0) options.stop = stop;
  return options;
}

export function parseKeepAlive(raw: string): string | number | undefined {
  const value = raw.trim();
  if (value === '') return undefined;
  return /^-?\d+$/.test(value) ? Number(value) : value;
}

export function parseThink(choice: ThinkChoice): boolean | undefined {
  return choice === 'default' ? undefined : choice === 'true';
}

function parseExtraOptions(raw: string): Record<string, unknown> {
  if (raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new FormError('Extra options must be valid JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new FormError('Extra options must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

export function formToPreset(form: PresetForm): Preset {
  const options = { ...parseExtraOptions(form.extraOptions), ...buildOptions(form) };
  const preset: Preset = {};
  if (Object.keys(options).length > 0) preset.options = options;
  const keepAlive = parseKeepAlive(form.keep_alive);
  if (keepAlive !== undefined) preset.keep_alive = keepAlive;
  if (form.system.trim() !== '') preset.system = form.system;
  const think = parseThink(form.think);
  if (think !== undefined) preset.think = think;
  return preset;
}

const KNOWN_OPTION_KEYS = new Set<string>([...NUMBER_FIELDS.map((field) => field.key), 'stop']);

export function presetToForm(preset: Preset | undefined): PresetForm {
  if (!preset) return EMPTY_PRESET_FORM;
  const form: PresetForm = { ...EMPTY_PRESET_FORM };
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(preset.options ?? {})) {
    if (!KNOWN_OPTION_KEYS.has(key)) extra[key] = value;
    else if (key === 'stop') form.stop = Array.isArray(value) ? value.join('\n') : String(value);
    else form[key as NumberKey] = String(value);
  }
  if (Object.keys(extra).length > 0) form.extraOptions = JSON.stringify(extra, null, 2);
  if (preset.keep_alive !== undefined) form.keep_alive = String(preset.keep_alive);
  if (preset.system !== undefined) form.system = preset.system;
  if (preset.think !== undefined) form.think = preset.think ? 'true' : 'false';
  return form;
}
