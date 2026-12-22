const TARGET_RATE = 16_000;
/** The server accepts about 60 s. The recorder stops a little before. */
export const MAX_RECORD_SECONDS = 58;
const HEADER_BYTES = 44;
const INT16_MAX = 0x7fff;

/** Averages all channels into one. */
export function mixToMono(channels: Float32Array[]): Float32Array {
  const first = channels[0];
  if (first === undefined) return new Float32Array(0);
  if (channels.length === 1) return first;
  const mono = new Float32Array(first.length);
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / channels.length;
  }
  return mono;
}

/**
 * Converts samples to another rate. A downsample averages the input samples under each output sample
 * (a box filter), so high tones do not fold back into the speech band. An upsample interpolates.
 */
export function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate <= 0 || toRate <= 0) throw new RangeError('Sample rates must be positive.');
  if (fromRate === toRate) return input;
  const length = Math.floor((input.length * toRate) / fromRate);
  const output = new Float32Array(length);
  const ratio = fromRate / toRate;
  for (let i = 0; i < length; i++) {
    if (ratio > 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j] ?? 0;
      output[i] = sum / (end - start);
    } else {
      const position = i * ratio;
      const index = Math.floor(position);
      const next = Math.min(index + 1, input.length - 1);
      const fraction = position - index;
      output[i] = (input[index] ?? 0) * (1 - fraction) + (input[next] ?? 0) * fraction;
    }
  }
  return output;
}

/** A WAV file of 16-bit mono PCM. Samples outside -1..1 are clipped. */
export function encodeWav(samples: Float32Array, sampleRate: number = TARGET_RATE): Uint8Array<ArrayBuffer> {
  const dataBytes = samples.length * 2;
  const bytes = new Uint8Array(HEADER_BYTES + dataBytes);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string): void => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  samples.forEach((sample, i) => {
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(HEADER_BYTES + i * 2, Math.round(clipped * INT16_MAX), true);
  });
  return bytes;
}

/** Channels at any rate to a 16 kHz mono WAV file, capped at MAX_RECORD_SECONDS. */
export function toWav16k(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const mono = resample(mixToMono(channels), sampleRate, TARGET_RATE);
  return encodeWav(mono.subarray(0, MAX_RECORD_SECONDS * TARGET_RATE));
}
