import type { HarnessSettings } from '../../../lib/harnessApi.js';

/** True when the draft differs from the saved settings. */
export function isDirty(saved: HarnessSettings, draft: HarnessSettings): boolean {
  return JSON.stringify(saved) !== JSON.stringify(draft);
}

/** "a, b ,,c" becomes ["a", "b", "c"]. Names are lower case and without duplicates, like the server stores them. */
export function parseCollections(text: string): string[] {
  const names = text.split(',').map((item) => item.trim().toLowerCase()).filter((item) => item !== '');
  return [...new Set(names)];
}

export const collectionsText = (names: string[]): string => names.join(', ');

/** Changes one section and keeps the others. */
export function patchSection<K extends keyof HarnessSettings>(settings: HarnessSettings, key: K, change: Partial<HarnessSettings[K]>): HarnessSettings {
  const current = settings[key];
  if (typeof current !== 'object' || current === null) return settings;
  return { ...settings, [key]: { ...current, ...change } };
}

/** A NumberInput gives null for an empty field. The form keeps NaN so validation reports it. */
export const numberOrNaN = (value: number | null): number => value ?? Number.NaN;

/** Select cannot hold an empty value, so "none" is stored under a marker. */
export const NONE_VALUE = '__none__';
