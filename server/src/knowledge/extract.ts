import path from 'node:path';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { HttpError } from '../errors.js';
import { htmlToText } from '../agent/tools/htmlText.js';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
/** Extracted text is cut here. 2 million characters is about 500 chunks. */
export const MAX_TEXT_CHARS = 2_000_000;
const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.yaml', '.yml', '.toml', '.ini', '.xml', '.css', '.log', '.sql', '.sh',
  '.js', '.mjs', '.ts', '.tsx', '.jsx', '.py', '.java', '.c', '.h', '.cpp', '.cs', '.go', '.rs', '.rb', '.php', '.kt', '.swift',
]);
const HTML_EXTENSIONS = new Set(['.html', '.htm']);
const NO_TEXT_PDF = 'This PDF has no text layer; OCR is not supported.';

export function isSupportedFile(name: string): boolean {
  const extension = path.extname(name).toLowerCase();
  return extension === '.pdf' || extension === '.docx' || HTML_EXTENSIONS.has(extension) || TEXT_EXTENSIONS.has(extension);
}

async function pdfText(bytes: Buffer): Promise<string> {
  let text: string;
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    ({ text } = await extractText(pdf, { mergePages: true }));
  } catch {
    throw new HttpError(400, 'The PDF could not be read');
  }
  if (text.trim() === '') throw new HttpError(422, NO_TEXT_PDF);
  return text;
}

async function docxText(bytes: Buffer): Promise<string> {
  try {
    return (await mammoth.extractRawText({ buffer: bytes })).value;
  } catch {
    throw new HttpError(400, 'The .docx file could not be read');
  }
}

/** JSON is shown with indents, so the chunk cuts fall at line ends. Invalid JSON stays as it is. */
function jsonText(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

/** Plain text of an uploaded file, cut to MAX_TEXT_CHARS. PDF text comes from unpdf, .docx text from mammoth. */
export async function extractDocumentText(name: string, bytes: Buffer): Promise<string> {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'The file is larger than 20 MB');
  if (!isSupportedFile(name)) throw new HttpError(400, `File type not supported: ${path.extname(name) || name}. Use .txt .md .pdf .docx .html .json .csv or a code file.`);
  const extension = path.extname(name).toLowerCase();
  let text: string;
  if (extension === '.pdf') text = await pdfText(bytes);
  else if (extension === '.docx') text = await docxText(bytes);
  else if (HTML_EXTENSIONS.has(extension)) text = htmlToText(bytes.toString('utf8'), MAX_TEXT_CHARS);
  else if (extension === '.json') text = jsonText(bytes.toString('utf8'));
  else text = bytes.toString('utf8');
  return text.length > MAX_TEXT_CHARS ? text.slice(0, MAX_TEXT_CHARS) : text;
}
