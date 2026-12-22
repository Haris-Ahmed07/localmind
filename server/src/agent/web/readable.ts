import { Readability } from '@mozilla/readability';
import { JSDOM, type DomDocument, type DomElement } from 'jsdom';
import TurndownService from 'turndown';

export interface ReadablePage {
  title: string;
  markdown: string;
}

export const MAX_MARKDOWN_CHARS = 12_000;

function cell(node: DomElement): string {
  return (node.textContent ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
}

function tableToMarkdown(table: DomElement): string {
  const rows = Array.from(table.querySelectorAll('tr'), (row) => Array.from(row.querySelectorAll('th,td'), cell)).filter((row) => row.length > 0);
  const [head, ...body] = rows;
  if (head === undefined) return '';
  const width = Math.max(...rows.map((row) => row.length));
  const line = (row: string[]): string => `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
  return `\n\n${[line(head), line(Array<string>(width).fill('---')), ...body.map(line)].join('\n')}\n\n`;
}

function createConverter(): TurndownService {
  const converter = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
  converter.remove(['script', 'style', 'noscript']);
  converter.addRule('table', { filter: 'table', replacement: (_content, node) => tableToMarkdown(node as unknown as DomElement) });
  return converter;
}

/** Main content of an HTML page as markdown with headings, lists, tables and links. Scripts do not run. */
export function extractReadable(html: string, url: string, limit = MAX_MARKDOWN_CHARS): ReadablePage {
  const dom = new JSDOM(html, { url });
  const document = dom.window.document;
  const title = (document.title || '').trim();
  const article = new Readability(document.cloneNode(true) as DomDocument, { keepClasses: false }).parse();
  const source = article?.content ?? document.body?.innerHTML ?? '';
  const markdown = createConverter().turndown(source).replace(/\n{3,}/g, '\n\n').trim();
  dom.window.close();
  const cut = markdown.length > limit ? `${markdown.slice(0, limit)}\n[cut at ${limit} characters]` : markdown;
  return { title: article?.title?.trim() || title, markdown: cut };
}
