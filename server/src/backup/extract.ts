import path from 'node:path';
import { HttpError } from '../errors.js';
import { MANIFEST_NAME, MAX_ENTRIES, parseManifest, validateEntryPath, type Manifest } from './manifest.js';
import { extractEntry, MAX_MANIFEST_BYTES, openZip, readEntryBuffer, type ZipFile } from './zipRead.js';

/** Reads and checks the manifest without unpacking the data. */
export async function readManifest(zipPath: string, maxBytes: number): Promise<Manifest> {
  const zip = await openZip(zipPath, { maxEntries: MAX_ENTRIES + 1, maxBytes });
  try {
    return await manifestOf(zip);
  } finally {
    await zip.close();
  }
}

async function manifestOf(zip: ZipFile): Promise<Manifest> {
  const entry = zip.entries.find((item) => item.name === MANIFEST_NAME);
  if (!entry) throw new HttpError(400, 'The backup has no manifest.json');
  let raw: unknown;
  try {
    raw = JSON.parse((await readEntryBuffer(zip, entry, MAX_MANIFEST_BYTES)).toString('utf8'));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'The manifest is not valid JSON');
  }
  return parseManifest(raw);
}

/**
 * Checks the whole zip and unpacks the files to `<filesDir>/<path>`.
 * Every entry must be in the manifest, and every sha256 must match.
 */
export async function extractValidated(zipPath: string, filesDir: string, maxBytes: number): Promise<Manifest> {
  const zip = await openZip(zipPath, { maxEntries: MAX_ENTRIES + 1, maxBytes });
  try {
    const manifest = await manifestOf(zip);
    const wanted = new Map(manifest.files.map((file) => [file.path, file]));
    const budget = { remaining: maxBytes };
    for (const entry of zip.entries) {
      if (entry.isDirectory) continue;
      if (entry.isSymlink) throw new HttpError(400, `The backup holds a symlink: ${JSON.stringify(entry.name)}`);
      if (entry.name === MANIFEST_NAME) continue;
      validateEntryPath(entry.name);
      const file = wanted.get(entry.name);
      if (!file) throw new HttpError(400, `${entry.name} is in the zip but not in the manifest`);
      if (entry.size !== file.size) throw new HttpError(400, `Size mismatch for ${entry.name}`);
      wanted.delete(entry.name);
      const hash = await extractEntry(zip, entry, path.join(filesDir, ...entry.name.split('/')), budget);
      if (hash !== file.sha256) throw new HttpError(400, `Checksum mismatch for ${entry.name}. The backup is damaged or changed.`);
    }
    const [missing] = wanted.keys();
    if (missing !== undefined) throw new HttpError(400, `${missing} is in the manifest but not in the zip`);
    return manifest;
  } finally {
    await zip.close();
  }
}
