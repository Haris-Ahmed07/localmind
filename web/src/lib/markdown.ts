const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

// Text is escaped first, so no input can create a tag. Links accept only http(s).
function renderInline(text: string): string {
  const codeSpans: string[] = [];
  const withoutCode = text.replace(/`([^`]+)`/g, (_match, code: string) => {
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `\uE000${codeSpans.length - 1}\uE000`;
  });
  const html = escapeHtml(withoutCode)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer noopener">$1</a>');
  return html.replace(/\uE000(\d+)\uE000/g, (_match, index: string) => codeSpans[Number(index)] ?? '');
}

const TABLE_SEPARATOR = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;
const QUOTE_LINE = /^\s*>\s?(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const LIST_ITEM = /^\s*(?:[-*]|\d+\.)\s+(.*)$/;

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

function renderTable(rows: string[]): string {
  const [header = '', , ...body] = rows;
  const head = splitRow(header).map((cell) => `<th>${renderInline(cell)}</th>`).join('');
  const bodyHtml = body
    .map((row) => `<tr>${splitRow(row).map((cell) => `<td>${renderInline(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${bodyHtml}</tbody></table>`;
}

export interface MarkdownOptions {
  /** Returns HTML for a fenced block. The default is a plain escaped block. */
  renderCode?: (code: string, language: string) => string;
}

export function renderMarkdown(markdown: string, options: MarkdownOptions = {}): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const fence = line.match(/^```(\w*)/);
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (fence) {
      const code: string[] = [];
      index++;
      while (index < lines.length && !(lines[index] ?? '').startsWith('```')) code.push(lines[index++] ?? '');
      index++;
      const source = code.join('\n');
      html.push(options.renderCode ? options.renderCode(source, fence[1] ?? '') : `<pre><code>${escapeHtml(source)}</code></pre>`);
    } else if (RULE.test(line)) {
      html.push('<hr>');
      index++;
    } else if (QUOTE_LINE.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && QUOTE_LINE.test(lines[index] ?? '')) quoted.push((lines[index++] ?? '').replace(QUOTE_LINE, '$1'));
      html.push(`<blockquote>${renderMarkdown(quoted.join('\n'), options)}</blockquote>`);
    } else if (heading) {
      const level = (heading[1] ?? '#').length;
      html.push(`<h${level}>${renderInline(heading[2] ?? '')}</h${level}>`);
      index++;
    } else if (line.trim().startsWith('|') && TABLE_SEPARATOR.test((lines[index + 1] ?? '').trim())) {
      const rows: string[] = [];
      while (index < lines.length && (lines[index] ?? '').trim().startsWith('|')) rows.push(lines[index++] ?? '');
      html.push(renderTable(rows));
    } else if (LIST_ITEM.test(line)) {
      const tag = /^\s*\d+\./.test(line) ? 'ol' : 'ul';
      const items: string[] = [];
      while (index < lines.length && LIST_ITEM.test(lines[index] ?? '')) {
        items.push(`<li>${renderInline((lines[index++] ?? '').replace(LIST_ITEM, '$1'))}</li>`);
      }
      html.push(`<${tag}>${items.join('')}</${tag}>`);
    } else if (line.trim() === '') {
      index++;
    } else {
      const paragraph: string[] = [];
      while (index < lines.length && (lines[index] ?? '').trim() !== '' && !/^(```|#{1,6}\s|\||\s*>)/.test(lines[index] ?? '') && !RULE.test(lines[index] ?? '') && !LIST_ITEM.test(lines[index] ?? '')) {
        paragraph.push((lines[index++] ?? '').trim());
      }
      if (paragraph.length === 0) paragraph.push(lines[index++] ?? '');
      html.push(`<p>${renderInline(paragraph.join(' '))}</p>`);
    }
  }
  return html.join('\n');
}
