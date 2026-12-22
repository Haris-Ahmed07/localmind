import type { StoredChat } from '../lib/chatApi.js';
import { escapeHtml } from '../lib/markdown.js';
import { renderSafeMarkdown } from '../lib/safeMarkdown.js';

const PRINT_CSS = `
  @page { margin: 16mm; }
  body { font: 14px/1.6 system-ui, sans-serif; color: #111; margin: 0; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .meta { color: #555; font-size: 12px; margin-bottom: 24px; }
  .turn { margin-bottom: 18px; break-inside: avoid-page; }
  .role { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #555; margin-bottom: 4px; }
  .user .body { background: #f2f2f2; border-radius: 10px; padding: 8px 12px; }
  pre { background: #f6f6f6; padding: 10px; border-radius: 6px; white-space: pre-wrap; word-break: break-word; font-size: 12px; }
  code { font-family: ui-monospace, monospace; }
  table { border-collapse: collapse; } td, th { border: 1px solid #bbb; padding: 4px 8px; }
  blockquote { margin: 0; padding-left: 12px; border-left: 3px solid #ccc; color: #444; }
  [data-copy-code], .md-code-head { display: none; }
  img { max-width: 100%; }
`;

/** One HTML document of the chat for the print dialog. The system prompt, the thinking and the images are left out. `render` turns markdown into safe HTML. */
export function chatToPrintHtml(chat: Pick<StoredChat, 'title' | 'model' | 'updatedAt' | 'messages'>, render: (markdown: string) => string): string {
  const turns = chat.messages
    .filter((message) => message.role !== 'system')
    .map((message) => {
      const role = message.role === 'user' ? 'You' : 'Assistant';
      return `<section class="turn ${message.role}"><div class="role">${role}</div><div class="body">${render(message.content)}</div></section>`;
    })
    .join('\n');
  const when = Number.isNaN(Date.parse(chat.updatedAt)) ? '' : ` · ${new Date(chat.updatedAt).toLocaleString()}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(chat.title)}</title><style>${PRINT_CSS}</style></head><body><h1>${escapeHtml(chat.title)}</h1><div class="meta">${escapeHtml(chat.model)}${escapeHtml(when)}</div>${turns}</body></html>`;
}

const CLEANUP_MS = 60_000;

/** Opens the print dialog for the chat. The user picks "Save as PDF". A hidden frame keeps the page itself unchanged. */
export function printChat(chat: Pick<StoredChat, 'title' | 'model' | 'updatedAt' | 'messages'>): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = chatToPrintHtml(chat, renderSafeMarkdown);
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), CLEANUP_MS);
  };
  document.body.append(frame);
}
