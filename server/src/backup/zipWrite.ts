import { createHash } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import { lstat, open, readdir, rm } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { Zip, ZipDeflate } from 'fflate';
import { HttpError } from '../errors.js';
import { GROUP_TARGETS, groupOfPath, type BackupGroup } from './groups.js';
import { buildManifest, MANIFEST_NAME, type Manifest, type ManifestFile } from './manifest.js';

const READ_CHUNK = 64 * 1024;
const DEFLATE_LEVEL = 6;
const BYTES_PER_MB = 1024 * 1024;
const ZIP32_LIMIT = 0xffffffff;

export interface SourceFile {
  rel: string;
  abs: string;
  size: number;
}

async function statRegular(abs: string): Promise<number | null> {
  try {
    const info = await lstat(abs);
    return info.isFile() ? info.size : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

const MAX_DEPTH = 3;

/** Paths of the entries under `rel`, folders included. A symlink is not followed. */
async function walk(dataDir: string, rel: string, depth: number): Promise<string[]> {
  const info = await lstat(path.join(dataDir, rel)).catch(() => null);
  if (info === null) return [];
  if (!info.isDirectory()) return [rel];
  if (depth >= MAX_DEPTH) return [];
  const names = await readdir(path.join(dataDir, rel));
  return (await Promise.all(names.map((name) => walk(dataDir, `${rel}/${name}`, depth + 1)))).flat();
}

/** Lists the files of the chosen groups. Temp files, symlinks and unknown names stay out. */
async function listSourceFiles(dataDir: string, groups: readonly BackupGroup[]): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for (const group of groups) {
    for (const target of GROUP_TARGETS[group]) {
      for (const rel of await walk(dataDir, target, 0)) {
        if (rel.endsWith('.tmp') || groupOfPath(rel) !== group) continue;
        const size = await statRegular(path.join(dataDir, rel));
        if (size !== null) files.push({ rel, abs: path.join(dataDir, rel), size });
      }
    }
  }
  return files;
}

const drain = async (out: WriteStream): Promise<void> => {
  if (out.writableNeedDrain) await once(out, 'drain');
};

/** Streams the files into a zip on disk, 64 KB at a time. The manifest is the last entry. */
export async function writeBackupZip(dataDir: string, groups: BackupGroup[], destination: string, maxBytes: number, now: Date): Promise<Manifest> {
  const sources = await listSourceFiles(dataDir, groups);
  const declared = sources.reduce((sum, file) => sum + file.size, 0);
  if (declared > maxBytes) {
    throw new HttpError(413, `The data is ${Math.ceil(declared / BYTES_PER_MB)} MB. BACKUP_MAX_MB is ${Math.floor(maxBytes / BYTES_PER_MB)}. Raise it or choose fewer groups.`);
  }
  if (declared > ZIP32_LIMIT) throw new HttpError(413, 'The data is bigger than the zip format here allows (4 GB).');
  const out = createWriteStream(destination, { flags: 'wx' });
  const outFinished = finished(out);
  outFinished.catch(() => undefined);
  let zipError: Error | null = null;
  const zip = new Zip((error, chunk, final) => {
    if (error) {
      zipError = error;
      return;
    }
    out.write(chunk);
    if (final) out.end();
  });
  try {
    const manifestFiles: ManifestFile[] = [];
    let total = 0;
    for (const source of sources) {
      const handle = await open(source.abs, 'r').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (handle === null) continue;
      try {
        const entry = new ZipDeflate(source.rel, { level: DEFLATE_LEVEL });
        zip.add(entry);
        const hash = createHash('sha256');
        let size = 0;
        for await (const chunk of handle.createReadStream({ highWaterMark: READ_CHUNK, autoClose: false })) {
          const bytes = chunk as Buffer;
          size += bytes.length;
          total += bytes.length;
          if (total > maxBytes) throw new HttpError(413, 'The data grew over BACKUP_MAX_MB during the backup.');
          hash.update(bytes);
          entry.push(bytes, false);
          await drain(out);
        }
        entry.push(new Uint8Array(0), true);
        manifestFiles.push({ path: source.rel, group: groupOfPath(source.rel) as BackupGroup, size, sha256: hash.digest('hex') });
      } finally {
        await handle.close();
      }
    }
    const manifest = buildManifest(groups, manifestFiles, now);
    const entry = new ZipDeflate(MANIFEST_NAME, { level: DEFLATE_LEVEL });
    zip.add(entry);
    entry.push(Buffer.from(JSON.stringify(manifest, null, 2)), true);
    zip.end();
    await outFinished;
    if (zipError) throw zipError;
    return manifest;
  } catch (error) {
    out.destroy();
    await rm(destination, { force: true });
    throw error;
  }
}
