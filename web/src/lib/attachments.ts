/** The server limit for one uploaded file. */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const DOCUMENT_EXTENSIONS = new Set([
  'pdf', 'docx', 'html', 'json', 'txt', 'md', 'csv', 'js', 'ts', 'jsx', 'tsx', 'py', 'css', 'yml', 'yaml', 'xml', 'sql', 'sh', 'java', 'c',
  'cpp', 'h', 'cs', 'go', 'rs', 'php', 'rb', 'toml', 'ini', 'log',
]);
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** A document goes to the chat upload route. An image is sent as base64 to a vision model. */
export type AttachmentKind = 'document' | 'image';

export interface FileInfo {
  name: string;
  size: number;
  type: string;
}

export type Validation = { ok: true; kind: AttachmentKind } | { ok: false; reason: string };

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function validateFile(file: FileInfo, visionSupported: boolean): Validation {
  if (IMAGE_TYPES.has(file.type)) {
    if (!visionSupported) return { ok: false, reason: `${file.name}: this model cannot read images.` };
    if (file.size > MAX_IMAGE_BYTES) return { ok: false, reason: `${file.name}: image is larger than 8 MB.` };
    return { ok: true, kind: 'image' };
  }
  if (!DOCUMENT_EXTENSIONS.has(extensionOf(file.name))) return { ok: false, reason: `${file.name}: file type is not supported.` };
  if (file.size > MAX_DOCUMENT_BYTES) return { ok: false, reason: `${file.name}: file is larger than 20 MB.` };
  return { ok: true, kind: 'document' };
}
