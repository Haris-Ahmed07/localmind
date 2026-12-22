import type { StoredSettings } from '../lib/chatApi.js';
import { parseKeepAlive } from '../lib/presetForm.js';

/** Chat settings as the user types them. Blank means "use the model default". */
export interface ChatSettingsForm {
  system: string;
  temperature: string;
  numCtx: string;
  numPredict: string;
  keepAlive: string;
}

export const EMPTY_SETTINGS: ChatSettingsForm = { system: '', temperature: '', numCtx: '', numPredict: '', keepAlive: '' };
// Ollama default window. It is only used for the context warning.
export const DEFAULT_NUM_CTX = 4096;

function optionalNumber(label: string, raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${label} must be a number.`);
  return value;
}

export function formToSettings(form: ChatSettingsForm, think: boolean | undefined): StoredSettings {
  const options: Record<string, unknown> = {};
  const temperature = optionalNumber('Temperature', form.temperature);
  const numCtx = optionalNumber('Context', form.numCtx);
  const numPredict = optionalNumber('Max tokens', form.numPredict);
  if (temperature !== undefined) options.temperature = temperature;
  if (numCtx !== undefined) options.num_ctx = numCtx;
  if (numPredict !== undefined) options.num_predict = numPredict;
  const settings: StoredSettings = {};
  if (form.system.trim() !== '') settings.system = form.system;
  if (Object.keys(options).length > 0) settings.options = options;
  const keepAlive = parseKeepAlive(form.keepAlive);
  if (keepAlive !== undefined) settings.keep_alive = keepAlive;
  if (think !== undefined) settings.think = think;
  return settings;
}

export function settingsToForm(settings: StoredSettings): ChatSettingsForm {
  const options = settings.options ?? {};
  const text = (value: unknown): string => (value === undefined ? '' : String(value));
  return {
    system: settings.system ?? '',
    temperature: text(options.temperature),
    numCtx: text(options.num_ctx),
    numPredict: text(options.num_predict),
    keepAlive: text(settings.keep_alive),
  };
}
