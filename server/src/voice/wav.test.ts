import { describe, expect, it } from 'vitest';
import { HttpError } from '../errors.js';
import { assertWav, MAX_WAV_BYTES } from './wav.js';

function wav(overrides: { rate?: number; channels?: number; bits?: number; format?: number; dataBytes?: number; declared?: number; magic?: string } = {}): Buffer {
  const dataBytes = overrides.dataBytes ?? 3200;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write(overrides.magic ?? 'RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVEfmt ', 8, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(overrides.format ?? 1, 20);
  buffer.writeUInt16LE(overrides.channels ?? 1, 22);
  buffer.writeUInt32LE(overrides.rate ?? 16000, 24);
  buffer.writeUInt16LE(overrides.bits ?? 16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(overrides.declared ?? dataBytes, 40);
  return buffer;
}

const statusOf = (body: Buffer): number | null => {
  try {
    assertWav(body);
    return null;
  } catch (error) {
    return error instanceof HttpError ? error.status : -1;
  }
};

describe('assertWav', () => {
  it('accepts 16 kHz mono 16-bit PCM', () => {
    expect(statusOf(wav())).toBeNull();
  });

  it('accepts a file of exactly the size cap', () => {
    expect(statusOf(wav({ dataBytes: MAX_WAV_BYTES - 44 }))).toBeNull();
  });

  it('rejects a file over the cap with 413', () => {
    expect(statusOf(wav({ dataBytes: MAX_WAV_BYTES - 43 }))).toBe(413);
  });

  it('rejects bytes that are not a WAV file', () => {
    expect(statusOf(Buffer.from('hello'))).toBe(400);
    expect(statusOf(wav({ magic: 'RIFX' }))).toBe(400);
  });

  it('rejects a data chunk that is larger than the body', () => {
    expect(statusOf(wav({ declared: 3201 }))).toBe(400);
  });

  it('rejects another sample rate, channel count, bit depth or format', () => {
    expect(statusOf(wav({ rate: 44100 }))).toBe(400);
    expect(statusOf(wav({ channels: 2 }))).toBe(400);
    expect(statusOf(wav({ bits: 8 }))).toBe(400);
    expect(statusOf(wav({ format: 3 }))).toBe(400);
  });
});
