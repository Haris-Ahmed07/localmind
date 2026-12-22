import { describe, expect, it } from 'vitest';
import { escapeHtml } from '../lib/markdown.js';
import { chatToPrintHtml } from './printChat.js';

const chat = {
  title: 'A <b>title</b>', model: 'qwen3', updatedAt: '2026-01-02T10:00:00Z',
  messages: [
    { role: 'system' as const, content: 'secret system prompt', createdAt: '' },
    { role: 'user' as const, content: 'Question?', createdAt: '' },
    { role: 'assistant' as const, content: 'Answer.', thinking: 'private reasoning', createdAt: '' },
  ],
};

describe('chatToPrintHtml', () => {
  const html = chatToPrintHtml(chat, escapeHtml);

  it('escapes the title', () => {
    expect(html).toContain('<h1>A &lt;b&gt;title&lt;/b&gt;</h1>');
  });

  it('prints the user and assistant turns in order', () => {
    expect(html.indexOf('Question?')).toBeLessThan(html.indexOf('Answer.'));
    expect(html).toContain('class="turn user"');
    expect(html).toContain('class="turn assistant"');
  });

  it('leaves out the system prompt and the thinking', () => {
    expect(html).not.toContain('secret system prompt');
    expect(html).not.toContain('private reasoning');
  });
});
