import { describe, expect, it } from 'vitest';
import { minimalDocx, minimalPdf } from './testkit.js';
import { extractDocumentText, isSupportedFile, MAX_TEXT_CHARS } from './extract.js';

describe('extractDocumentText', () => {
  it('reads text files as they are', async () => {
    expect(await extractDocumentText('a.md', Buffer.from('# Title'))).toBe('# Title');
  });

  it('reads the text of a PDF', async () => {
    expect(await extractDocumentText('a.pdf', minimalPdf('Hello PDF world'))).toContain('Hello PDF world');
  });

  it('rejects unknown types, damaged PDFs and big files', async () => {
    expect(isSupportedFile('x.exe')).toBe(false);
    await expect(extractDocumentText('x.exe', Buffer.from('x'))).rejects.toThrow(/not supported/);
    await expect(extractDocumentText('bad.pdf', Buffer.from('not a pdf'))).rejects.toThrow(/PDF/);
    await expect(extractDocumentText('big.txt', Buffer.alloc(20 * 1024 * 1024 + 1))).rejects.toThrow(/20 MB/);
  });
});

describe('more file types', () => {
  it('reads the text of a .docx', async () => {
    const text = await extractDocumentText('plan.docx', minimalDocx(['First paragraph.', 'Second paragraph.']));
    expect(text).toContain('First paragraph.');
    expect(text).toContain('Second paragraph.');
    await expect(extractDocumentText('bad.docx', Buffer.from('not a zip'))).rejects.toThrow(/docx/);
  });

  it('strips an .html page to text', async () => {
    const html = '<html><head><title>T</title><style>p{}</style></head><body><script>evil()</script><h1>Title</h1><p>Hello &amp; welcome</p></body></html>';
    const text = await extractDocumentText('page.html', Buffer.from(html));
    expect(text).toContain('Title');
    expect(text).toContain('Hello & welcome');
    expect(text).not.toContain('evil');
    expect(text).not.toContain('<p>');
  });

  it('formats .json and keeps invalid JSON as it is', async () => {
    expect(await extractDocumentText('a.json', Buffer.from('{"a":1}'))).toBe('{\n  "a": 1\n}');
    expect(await extractDocumentText('b.json', Buffer.from('{oops'))).toBe('{oops');
  });

  it('says clearly that a PDF without text cannot be read', async () => {
    await expect(extractDocumentText('scan.pdf', minimalPdf(''))).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/no text layer; OCR is not supported/) });
  });

  it('cuts very long text', async () => {
    const text = await extractDocumentText('big.txt', Buffer.alloc(MAX_TEXT_CHARS + 10, 'a'));
    expect(text.length).toBe(MAX_TEXT_CHARS);
  });
});
