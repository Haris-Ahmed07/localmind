import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw, inflateRawSync } from 'node:zlib';
import { HttpError } from '../errors.js';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;
const CENTRAL_FIXED = 46;
const LOCAL_FIXED = 30;
const MAX_DIRECTORY_BYTES = 64 * 1024 * 1024;
const UNIX_HOST = 3;
const MODE_TYPE_MASK = 0xf000;
const MODE_SYMLINK = 0xa000;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const FLAG_ENCRYPTED = 1;
/** The manifest is small. This cap keeps a hostile one from using the memory. */
export const MAX_MANIFEST_BYTES = 32 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
  isSymlink: boolean;
  isDirectory: boolean;
}

export interface ZipLimits {
  maxEntries: number;
  /** Cap on the total uncompressed size, as the central directory declares it. */
  maxBytes: number;
}

export interface ZipFile {
  entries: ZipEntry[];
  handle: FileHandle;
  fileSize: number;
  close: () => Promise<void>;
}

const bad = (message: string): HttpError => new HttpError(400, `Not a valid backup zip: ${message}`);

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) throw bad('the file is cut short');
  return buffer;
}

function findEocd(tail: Buffer): number {
  for (let at = tail.length - EOCD_SIZE; at >= 0; at -= 1) {
    if (tail.readUInt32LE(at) === EOCD_SIGNATURE && at + EOCD_SIZE + tail.readUInt16LE(at + 20) === tail.length) return at;
  }
  throw bad('no end of directory record');
}

function parseCentralDirectory(directory: Buffer, count: number): ZipEntry[] {
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let at = 0;
  for (let index = 0; index < count; index += 1) {
    if (at + CENTRAL_FIXED > directory.length || directory.readUInt32LE(at) !== CENTRAL_SIGNATURE) throw bad('damaged directory');
    const madeBy = directory.readUInt16LE(at + 4);
    const flags = directory.readUInt16LE(at + 8);
    const method = directory.readUInt16LE(at + 10);
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    const attributes = directory.readUInt32LE(at + 38);
    const end = at + CENTRAL_FIXED + nameLength + extraLength + commentLength;
    if (end > directory.length) throw bad('damaged directory');
    const name = directory.toString('utf8', at + CENTRAL_FIXED, at + CENTRAL_FIXED + nameLength);
    const compressedSize = directory.readUInt32LE(at + 20);
    const size = directory.readUInt32LE(at + 24);
    const offset = directory.readUInt32LE(at + 42);
    if (compressedSize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw bad('zip64 is not supported');
    if (flags & FLAG_ENCRYPTED) throw bad(`encrypted entry ${JSON.stringify(name)}`);
    if (names.has(name)) throw bad(`duplicate entry ${JSON.stringify(name)}`);
    names.add(name);
    const isSymlink = madeBy >> 8 === UNIX_HOST && ((attributes >>> 16) & MODE_TYPE_MASK) === MODE_SYMLINK;
    entries.push({ name, method, compressedSize, size, offset, isSymlink, isDirectory: name.endsWith('/') });
    at = end;
  }
  return entries;
}

/** Reads only the end of the file and the directory. It never reads the file data. */
export async function openZip(filePath: string, limits: ZipLimits): Promise<ZipFile> {
  const handle = await open(filePath, 'r');
  try {
    const { size: fileSize } = await handle.stat();
    if (fileSize < EOCD_SIZE) throw bad('the file is too small');
    const tailLength = Math.min(fileSize, EOCD_SIZE + MAX_COMMENT);
    const tail = await readAt(handle, fileSize - tailLength, tailLength);
    const eocd = findEocd(tail);
    const count = tail.readUInt16LE(eocd + 10);
    const directorySize = tail.readUInt32LE(eocd + 12);
    const directoryOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || directorySize === 0xffffffff) throw bad('zip64 is not supported');
    if (count > limits.maxEntries) throw new HttpError(413, `The zip has too many entries (limit ${limits.maxEntries})`);
    if (directorySize > MAX_DIRECTORY_BYTES || directoryOffset + directorySize > fileSize) throw bad('damaged directory');
    const entries = parseCentralDirectory(await readAt(handle, directoryOffset, directorySize), count);
    const total = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (total > limits.maxBytes) throw new HttpError(413, 'The zip is too big when unpacked (zip bomb guard). Raise BACKUP_MAX_MB if the backup is real.');
    return { entries, handle, fileSize, close: () => handle.close() };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function dataRange(zip: ZipFile, entry: ZipEntry): Promise<{ start: number; end: number }> {
  if (entry.method !== METHOD_STORED && entry.method !== METHOD_DEFLATE) throw bad(`unsupported compression in ${JSON.stringify(entry.name)}`);
  if (entry.offset + LOCAL_FIXED > zip.fileSize) throw bad('damaged entry');
  const header = await readAt(zip.handle, entry.offset, LOCAL_FIXED);
  if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) throw bad('damaged entry');
  const nameLength = header.readUInt16LE(26);
  const start = entry.offset + LOCAL_FIXED + nameLength + header.readUInt16LE(28);
  if (start + entry.compressedSize > zip.fileSize) throw bad('damaged entry');
  // The directory is the one source of truth. A different local name means a doctored zip.
  const localName = await readAt(zip.handle, entry.offset + LOCAL_FIXED, nameLength);
  if (localName.toString('utf8') !== entry.name) throw bad(`name mismatch in ${JSON.stringify(entry.name)}`);
  return { start, end: start + entry.compressedSize };
}

/** For small entries such as the manifest. The output cap guards against a bomb. */
export async function readEntryBuffer(zip: ZipFile, entry: ZipEntry, maxBytes: number): Promise<Buffer> {
  if (entry.size > maxBytes) throw new HttpError(413, `${entry.name} is too big`);
  const { start, end } = await dataRange(zip, entry);
  const data = await readAt(zip.handle, start, end - start);
  if (entry.method === METHOD_STORED) return data;
  try {
    const out = inflateRawSync(data, { maxOutputLength: maxBytes });
    if (out.length !== entry.size) throw bad(`size mismatch in ${entry.name}`);
    return out;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw bad(`cannot unpack ${entry.name}`);
  }
}

export interface ByteBudget {
  remaining: number;
}

/** Counts and hashes the bytes. It stops the stream when the entry or the shared budget is over. */
class Meter extends Transform {
  readonly hash = createHash('sha256');
  bytes = 0;

  constructor(
    private readonly limit: number,
    private readonly budget: ByteBudget,
  ) {
    super();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null, data?: Buffer) => void): void {
    this.bytes += chunk.length;
    this.budget.remaining -= chunk.length;
    if (this.bytes > this.limit || this.budget.remaining < 0) {
      done(new HttpError(413, 'An entry is bigger than it declares (zip bomb guard)'));
      return;
    }
    this.hash.update(chunk);
    done(null, chunk);
  }
}

/** Unpacks one entry to a file. It checks the size and returns the sha256 of the bytes written. */
export async function extractEntry(zip: ZipFile, entry: ZipEntry, destination: string, budget: ByteBudget): Promise<string> {
  const { start, end } = await dataRange(zip, entry);
  await mkdir(path.dirname(destination), { recursive: true });
  const meter = new Meter(entry.size, budget);
  const source = end > start ? zip.handle.createReadStream({ start, end: end - 1, autoClose: false }) : Readable.from([]);
  try {
    await pipeline(
      source,
      ...(entry.method === METHOD_DEFLATE ? [createInflateRaw()] : []),
      meter,
      createWriteStream(destination, { flags: 'wx' }),
    );
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw bad(`cannot unpack ${JSON.stringify(entry.name)}`);
  }
  if (meter.bytes !== entry.size) throw bad(`size mismatch in ${JSON.stringify(entry.name)}`);
  return meter.hash.digest('hex');
}
