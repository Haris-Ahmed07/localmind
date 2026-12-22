/** Levels are RMS values of the samples, from 0 to 1. */
export interface VadConfig {
  /** Lowest level that can start speech. The real limit is the noise floor times `startFactor`, if that is higher. */
  minStartLevel: number;
  minStopLevel: number;
  startFactor: number;
  stopFactor: number;
  /** Loud time needed to start a turn. */
  minSpeechMs: number;
  /** Quiet time that ends a turn. */
  silenceMs: number;
  /** A turn this long is cut. */
  maxTurnMs: number;
  /** A turn with less voiced time than this is noise. */
  minVoicedMs: number;
  /** While the app speaks, speech needs to be louder and longer, so its own voice does not start a turn. */
  bargeInStartFactor: number;
  bargeInMinSpeechMs: number;
  /** How fast the noise floor follows quiet sound, from 0 to 1 per chunk. */
  floorSmoothing: number;
  /** At the start, the Vad only listens to the room for this long. Speak after it. */
  calibrationMs: number;
}

export const DEFAULT_VAD: VadConfig = {
  minStartLevel: 0.02,
  minStopLevel: 0.01,
  startFactor: 3,
  stopFactor: 1.8,
  minSpeechMs: 120,
  silenceMs: 700,
  maxTurnMs: 55_000,
  minVoicedMs: 300,
  bargeInStartFactor: 2,
  bargeInMinSpeechMs: 250,
  floorSmoothing: 0.05,
  calibrationMs: 400,
};

export type VadEvent =
  | { type: 'start' }
  | { type: 'end'; reason: 'silence' | 'max'; /** False when the turn was too short to be speech. */ valid: boolean };

/** Root mean square of a block of samples. */
export function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

/**
 * Energy-based voice activity detection. Feed it the level and the length of each chunk.
 * It has two states: idle and speaking. A start needs a short loud run. An end needs 700 ms of quiet.
 * The end level is lower than the start level (hysteresis), so a quiet word in the middle of a turn does not cut it.
 */
export class Vad {
  private speaking = false;
  private loudMs = 0;
  private quietMs = 0;
  private turnMs = 0;
  private voicedMs = 0;
  private floor = 0;
  private bargeIn = false;
  private heardMs = 0;

  constructor(private readonly config: VadConfig = DEFAULT_VAD) {}

  get isSpeaking(): boolean {
    return this.speaking;
  }

  /** Set it while the app plays a reply. */
  setBargeIn(on: boolean): void {
    this.bargeIn = on;
  }

  reset(): void {
    this.speaking = false;
    this.loudMs = 0;
    this.quietMs = 0;
    this.turnMs = 0;
    this.voicedMs = 0;
  }

  private get startLevel(): number {
    const base = Math.max(this.config.minStartLevel, this.floor * this.config.startFactor);
    return this.bargeIn ? base * this.config.bargeInStartFactor : base;
  }

  private get stopLevel(): number {
    return Math.max(this.config.minStopLevel, this.floor * this.config.stopFactor);
  }

  push(level: number, chunkMs: number): VadEvent | null {
    return this.speaking ? this.pushSpeaking(level, chunkMs) : this.pushIdle(level, chunkMs);
  }

  private pushIdle(level: number, chunkMs: number): VadEvent | null {
    if (this.heardMs < this.config.calibrationMs) {
      this.heardMs += chunkMs;
      this.floor += (level - this.floor) * this.config.floorSmoothing * 2;
      return null;
    }
    if (level < this.startLevel) {
      this.loudMs = 0;
      // Only quiet sound moves the floor, so speech does not raise it.
      this.floor += (level - this.floor) * this.config.floorSmoothing;
      return null;
    }
    this.loudMs += chunkMs;
    const needed = this.bargeIn ? this.config.bargeInMinSpeechMs : this.config.minSpeechMs;
    if (this.loudMs < needed) return null;
    this.speaking = true;
    this.quietMs = 0;
    this.turnMs = this.loudMs;
    this.voicedMs = this.loudMs;
    return { type: 'start' };
  }

  private pushSpeaking(level: number, chunkMs: number): VadEvent | null {
    this.turnMs += chunkMs;
    if (level >= this.stopLevel) {
      this.quietMs = 0;
      this.voicedMs += chunkMs;
    } else {
      this.quietMs += chunkMs;
    }
    const reason = this.quietMs >= this.config.silenceMs ? 'silence' : this.turnMs >= this.config.maxTurnMs ? 'max' : null;
    if (reason === null) return null;
    const valid = this.voicedMs >= this.config.minVoicedMs;
    this.reset();
    return { type: 'end', reason, valid };
  }
}
