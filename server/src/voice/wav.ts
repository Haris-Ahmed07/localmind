import { HttpError } from '../errors.js';

const SAMPLE_RATE = 16_000;
const MAX_AUDIO_SECONDS = 60;
const BYTES_PER_SAMPLE = 2;
const HEADER_BYTES = 44;
/** The cap of the request body. One minute of 16 kHz mono 16-bit audio, plus the header. */
export const MAX_WAV_BYTES = HEADER_BYTES + MAX_AUDIO_SECONDS * SAMPLE_RATE * BYTES_PER_SAMPLE;
const PCM_FORMAT = 1;
const CHUNK_HEADER_BYTES = 8;
const RIFF_HEADER_BYTES = 12;

/** Walks the chunks and returns the declared size of the data chunk, or null when there is none. */
function declaredDataBytes(body: Buffer): { size: number; start: number } | null {
  let offset = RIFF_HEADER_BYTES;
  while (offset + CHUNK_HEADER_BYTES <= body.length) {
    const size = body.readUInt32LE(offset + 4);
    if (body.toString('ascii', offset, offset + 4) === 'data') return { size, start: offset + CHUNK_HEADER_BYTES };
    offset += CHUNK_HEADER_BYTES + size + (size % 2);
  }
  return null;
}

/** Checks that the bytes are a 16 kHz mono 16-bit PCM WAV file of at most one minute. */
export function assertWav(body: Buffer): void {
  if (body.length < HEADER_BYTES) throw new HttpError(400, 'Send a 16 kHz mono WAV file.');
  if (body.length > MAX_WAV_BYTES) throw new HttpError(413, `The audio is too long. The limit is ${MAX_AUDIO_SECONDS} seconds.`);
  const isWav = body.toString('ascii', 0, 4) === 'RIFF' && body.toString('ascii', 8, 12) === 'WAVE' && body.toString('ascii', 12, 16) === 'fmt ';
  if (!isWav) throw new HttpError(400, 'Send a 16 kHz mono WAV file.');
  const format = body.readUInt16LE(20);
  const channels = body.readUInt16LE(22);
  const rate = body.readUInt32LE(24);
  const bits = body.readUInt16LE(34);
  if (format !== PCM_FORMAT || channels !== 1 || rate !== SAMPLE_RATE || bits !== BYTES_PER_SAMPLE * 8) {
    throw new HttpError(400, 'The WAV file must be 16 kHz, mono, 16-bit PCM.');
  }
  const data = declaredDataBytes(body);
  if (data === null || data.size > body.length - data.start) throw new HttpError(400, 'The WAV data is cut short.');
}
