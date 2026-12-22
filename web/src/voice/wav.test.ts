import { describe, expect, it } from 'vitest';
import { encodeWav, mixToMono, resample, toWav16k } from './wav.js';

const sine = (hz: number, rate: number, seconds: number): Float32Array =>
  Float32Array.from({ length: Math.floor(rate * seconds) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
const rms = (data: Float32Array): number => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);

describe('encodeWav', () => {
  it('writes a 16 kHz mono 16-bit PCM header', () => {
    const bytes = encodeWav(new Float32Array([0, 1, -1, 0.5]));
    const view = new DataView(bytes.buffer);
    const tag = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint16(32, true), view.getUint16(34, true)]).toEqual([1, 1, 16000, 32000, 2, 16]);
    expect(view.getUint32(40, true)).toBe(8);
    expect(bytes.length).toBe(44 + 8);
  });

  it('converts and clips samples', () => {
    const view = new DataView(encodeWav(new Float32Array([0, 1, -1, 2, -2, 0.5])).buffer);
    const read = (i: number): number => view.getInt16(44 + i * 2, true);
    expect([0, 1, 2, 3, 4, 5].map(read)).toEqual([0, 32767, -32767, 32767, -32767, 16384]);
  });

  it('makes an empty file for no samples', () => {
    expect(encodeWav(new Float32Array(0)).length).toBe(44);
  });
});

describe('mixToMono', () => {
  it('averages channels', () => {
    expect(Array.from(mixToMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
  });

  it('keeps one channel and handles none', () => {
    const one = new Float32Array([0.25]);
    expect(mixToMono([one])).toBe(one);
    expect(mixToMono([]).length).toBe(0);
  });
});

describe('resample', () => {
  it('returns the same data for the same rate', () => {
    const input = new Float32Array([1, 2, 3]);
    expect(resample(input, 16000, 16000)).toBe(input);
  });

  it('makes the expected length', () => {
    expect(resample(new Float32Array(48000), 48000, 16000).length).toBe(16000);
    expect(resample(new Float32Array(44100), 44100, 16000).length).toBe(16000);
    expect(resample(new Float32Array(8000), 8000, 16000).length).toBe(16000);
  });

  it('keeps a speech tone when it goes from 48 kHz to 16 kHz', () => {
    const output = resample(sine(440, 48000, 1), 48000, 16000);
    expect(rms(output)).toBeGreaterThan(0.69);
    expect(rms(output)).toBeLessThan(0.72);
  });

  it('removes a tone above the new Nyquist limit instead of folding it back', () => {
    // 12 kHz is above 8 kHz. A box filter over 3 samples (a 12 kHz tone has a period of 4) leaves a weak signal.
    expect(rms(resample(sine(12000, 48000, 1), 48000, 16000))).toBeLessThan(0.3);
  });

  it('interpolates when it goes up', () => {
    expect(Array.from(resample(new Float32Array([0, 1]), 8000, 16000))).toEqual([0, 0.5, 1, 1]);
  });

  it('rejects a bad rate', () => {
    expect(() => resample(new Float32Array(1), 0, 16000)).toThrow(RangeError);
  });
});

describe('toWav16k', () => {
  it('gives a 16 kHz mono file from stereo 48 kHz audio', () => {
    const left = sine(300, 48000, 1);
    const bytes = toWav16k([left, left], 48000);
    expect(bytes.length).toBe(44 + 16000 * 2);
  });

  it('cuts audio longer than the limit', () => {
    const bytes = toWav16k([new Float32Array(16000 * 70)], 16000);
    expect(bytes.length).toBe(44 + 58 * 16000 * 2);
  });
});
