import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown.js';

describe('renderMarkdown', () => {
  it('escapes HTML everywhere', () => {
    const html = renderMarkdown('# <script>alert(1)</script>\n\ntext <img src=x onerror=1>\n\n```\n<b>x</b>\n```');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('allows only http(s) links', () => {
    expect(renderMarkdown('[a](https://x.io)')).toContain('<a href="https://x.io"');
    expect(renderMarkdown('[a](javascript:alert(1))')).not.toContain('<a ');
  });

  it('renders tables, lists, code and inline code', () => {
    const html = renderMarkdown('| A | B |\n|---|---|\n| `x` | **y** |\n\n1. one\n2. two\n\n- up');
    expect(html).toContain('<th>A</th>');
    expect(html).toContain('<td><code>x</code></td><td><strong>y</strong></td>');
    expect(html).toContain('<ol><li>one</li><li>two</li></ol>');
    expect(html).toContain('<ul><li>up</li></ul>');
  });
});

describe('renderCode option', () => {
  it('lets the caller render fenced blocks', () => {
    const html = renderMarkdown('```py\nx=1\n```', { renderCode: (code, lang) => `<b>${lang}:${code}</b>` });
    expect(html).toBe('<b>py:x=1</b>');
  });

  it('renders quotes, rules and emphasis, and still escapes', () => {
    const html = renderMarkdown('> a *quoted* <b>x</b>\n> second\n\n---\n\n2 * 3 * 4');
    expect(html).toContain('<blockquote><p>a <em>quoted</em> &lt;b&gt;x&lt;/b&gt; second</p></blockquote>');
    expect(html).toContain('<hr>');
    expect(html).toContain('<p>2 * 3 * 4</p>');
  });
});
