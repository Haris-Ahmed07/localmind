import { afterEach, describe, expect, it } from 'vitest';
import type { ToolOption } from '../lib/agentApi.js';
import { DEFAULT_TOOLS_CHOICE, loadToolsChoice, saveToolsChoice, selectedTools } from './toolsChoice.js';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
});

afterEach(() => store.clear());

describe('toolsChoice', () => {
  it('starts with tools on', () => {
    expect(loadToolsChoice().on).toBe(true);
  });

  it('turns tools on for a legacy choice but keeps its other fields', () => {
    store.set('aiServer.chatTools', JSON.stringify({ on: false, disabled: ['run_code'], collections: ['docs'] }));
    expect(loadToolsChoice()).toMatchObject({ on: true, disabled: ['run_code'], collections: ['docs'] });
  });

  it('keeps a saved "off" choice', () => {
    saveToolsChoice({ ...DEFAULT_TOOLS_CHOICE, on: false });
    expect(loadToolsChoice().on).toBe(false);
  });

  it('selects enabled, available, not unchecked tools', () => {
    const options: ToolOption[] = [
      { name: 'web_search', enabled: true, unavailable: null },
      { name: 'run_code', enabled: false, unavailable: 'Docker was not found' },
      { name: 'fetch_url', enabled: true, unavailable: null },
    ];
    expect(selectedTools({ ...DEFAULT_TOOLS_CHOICE, disabled: ['fetch_url'] }, options)).toEqual(['web_search']);
  });
});
