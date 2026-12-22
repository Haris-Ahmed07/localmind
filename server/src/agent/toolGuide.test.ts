import { describe, expect, it } from 'vitest';
import { toolGuide, withToolGuide } from './toolGuide.js';

describe('toolGuide', () => {
  it('is empty without web tools', () => {
    expect(toolGuide(['calculator', 'datetime'])).toBe('');
    expect(withToolGuide([{ role: 'user', content: 'hi' }], ['calculator'])).toEqual([{ role: 'user', content: 'hi' }]);
  });

  it('mentions only the attached web tools', () => {
    const guide = toolGuide(['fetch_url']);
    expect(guide).toContain('fetch_url');
    expect(guide).not.toContain('deep_research');
    expect(guide).toContain('Never say that you cannot access websites');
  });

  it('appends to an existing system message', () => {
    const out = withToolGuide([{ role: 'system', content: 'You are a doctor.' }, { role: 'user', content: 'hi' }], ['web_search']);
    expect(out).toHaveLength(2);
    expect(String(out[0]?.content)).toMatch(/^You are a doctor\.\n\n# Tools/);
  });

  it('adds a system message when there is none', () => {
    const out = withToolGuide([{ role: 'user', content: 'hi' }], ['web_search']);
    expect(out[0]).toMatchObject({ role: 'system' });
    expect(out[1]).toEqual({ role: 'user', content: 'hi' });
  });

  it('gives the same text for the same tools (stable prefix)', () => {
    expect(toolGuide(['fetch_url', 'web_search'])).toBe(toolGuide(['web_search', 'fetch_url']));
  });
});
