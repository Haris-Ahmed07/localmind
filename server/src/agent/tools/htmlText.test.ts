import { describe, expect, it } from 'vitest';
import { htmlToText } from './htmlText.js';

describe('htmlToText', () => {
  it('keeps readable text and drops scripts, styles and tags', () => {
    const html = '<html><head><title>x</title></head><body><script>alert(1)</script><style>a{}</style><h1>Title</h1><p>Hello &amp; <b>bye</b></p></body></html>';
    expect(htmlToText(html)).toBe('Title\nHello & bye');
  });

  it('cuts long pages', () => {
    const text = htmlToText(`<p>${'word '.repeat(5000)}</p>`);
    expect(text.length).toBeLessThan(8100);
    expect(text).toContain('[cut at 8000 characters]');
  });
});
