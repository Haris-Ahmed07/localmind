import path from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};
const STORED_EXTENSION = /^\.[a-z0-9]{1,8}$/;
const MAX_NAME_LENGTH = 255;

export function contentTypeOf(name: string): string {
  return CONTENT_TYPES[path.extname(name).toLowerCase()] ?? 'text/plain; charset=utf-8';
}

/** The extension that the stored copy keeps. It is lowercase and short, so the stored name is always safe. */
export function storedExtension(name: string): string {
  const extension = path.extname(name).toLowerCase();
  return STORED_EXTENSION.test(extension) ? extension : '';
}

/** A file name from a client: no folders, no control characters, not empty. Null when nothing is left. */
export function cleanFileName(raw: string): string | null {
  // eslint-disable-next-line no-control-regex -- control characters are the thing to remove
  const base = raw.replace(/[\u0000-\u001f\u007f]/g, '').split(/[\\/]/).pop()?.trim() ?? '';
  if (base === '' || base === '.' || base === '..' || base.length > MAX_NAME_LENGTH) return null;
  return base;
}

/** RFC 6266 and RFC 5987: an ASCII fallback plus the UTF-8 name. PDFs open in the browser. Other types download. */
export function contentDisposition(name: string, inline: boolean): string {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%;]/g, '_');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
