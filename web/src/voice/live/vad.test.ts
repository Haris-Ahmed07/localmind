import { describe, expect, it } from 'vitest';
import { isNoiseTranscript } from './transcript.js';
import { DEFAULT_VAD, rms, Vad, type VadEvent } from './vad.js';

const CHUNK_MS = 20;
const LOUD = 0.2;
const QUIET = 0.001;

/** Feeds `ms` of the same level and returns the events. */
function feed(vad: Vad, level: number, ms: number): VadEvent[] {
  const events: VadEvent[] = [];
  for (let spent = 0; spent < ms; spent += CHUNK_MS) {
    const event = vad.push(level, CHUNK_MS);
    if (event !== null) events.push(event);
  }
  return events;
}

/** A Vad that has listened to a quiet room for its calibration time. */
function ready(): Vad {
  const vad = new Vad();
  feed(vad, QUIET, DEFAULT_VAD.calibrationMs);
  return vad;
}

describe('rms', () => {
  it('measures the energy of samples', () => {
    expect(rms(new Float32Array(0))).toBe(0);
    expect(rms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
  });
});

describe('Vad', () => {
  it('does not start in the first 400 ms, while it listens to the room', () => {
    expect(feed(new Vad(), LOUD, 300)).toEqual([]);
  });

  it('stays idle in silence', () => {
    expect(feed(ready(), QUIET, 5000)).toEqual([]);
  });

  it('starts after a short loud run, not on a click', () => {
    expect(feed(ready(), LOUD, 60)).toEqual([]);
    expect(feed(ready(), LOUD, 140)).toEqual([{ type: 'start' }]);
  });

  it('ends a turn after 700 ms of quiet, not before', () => {
    const vad = ready();
    expect(feed(vad, LOUD, 1000)).toEqual([{ type: 'start' }]);
    expect(feed(vad, QUIET, 680)).toEqual([]);
    expect(feed(vad, QUIET, 40)).toEqual([{ type: 'end', reason: 'silence', valid: true }]);
    expect(vad.isSpeaking).toBe(false);
  });

  it('keeps the turn through a short pause', () => {
    const vad = ready();
    feed(vad, LOUD, 500);
    expect(feed(vad, QUIET, 400)).toEqual([]);
    feed(vad, LOUD, 300);
    expect(feed(vad, QUIET, 400)).toEqual([]);
    expect(vad.isSpeaking).toBe(true);
  });

  it('uses a lower level to stay in speech than to start it (hysteresis)', () => {
    const vad = ready();
    feed(vad, LOUD, 200);
    // Above the stop level, below the start level: still speech.
    const middle = (DEFAULT_VAD.minStopLevel + DEFAULT_VAD.minStartLevel) / 2 + 0.002;
    expect(middle).toBeLessThan(DEFAULT_VAD.minStartLevel);
    expect(feed(vad, middle, 3000)).toEqual([]);
    expect(vad.isSpeaking).toBe(true);
  });

  it('marks a turn with too little voice as not valid', () => {
    const vad = ready();
    expect(feed(vad, LOUD, 140)).toEqual([{ type: 'start' }]);
    expect(feed(vad, QUIET, 720)).toEqual([{ type: 'end', reason: 'silence', valid: false }]);
  });

  it('cuts a turn that never ends', () => {
    const vad = ready();
    const events = feed(vad, LOUD, 56_000);
    // The loud sound goes on, so a new turn starts at once after the cut.
    expect(events.slice(0, 2)).toEqual([{ type: 'start' }, { type: 'end', reason: 'max', valid: true }]);
  });

  it('can start a new turn after one ended', () => {
    const vad = ready();
    feed(vad, LOUD, 500);
    feed(vad, QUIET, 800);
    expect(feed(vad, LOUD, 200)).toEqual([{ type: 'start' }]);
  });

  it('follows a noisy room: noise alone does not start a turn, speech above it does', () => {
    const noise = 0.03;
    expect(feed(new Vad(), noise, 6000)).toEqual([]);
    const vad = new Vad();
    feed(vad, noise, 6000);
    // Start level is now about 3 times the floor, above the fixed minimum.
    expect(feed(vad, noise * 2, 400)).toEqual([]);
    expect(feed(vad, noise * 6, 200)).toEqual([{ type: 'start' }]);
  });

  it('needs louder and longer sound to barge in while the app speaks', () => {
    const quietVoice = 0.03;
    expect(feed(ready(), quietVoice, 200)).toEqual([{ type: 'start' }]);
    const speaking = ready();
    speaking.setBargeIn(true);
    expect(feed(speaking, quietVoice, 1000)).toEqual([]);
    expect(feed(speaking, LOUD, 200)).toEqual([]);
    expect(feed(speaking, LOUD, 100)).toEqual([{ type: 'start' }]);
  });

  it('reset drops a running turn', () => {
    const vad = ready();
    feed(vad, LOUD, 300);
    vad.reset();
    expect(vad.isSpeaking).toBe(false);
    expect(feed(vad, QUIET, 2000)).toEqual([]);
  });
});

describe('isNoiseTranscript', () => {
  it('rejects empty text, sound tags and stock phrases', () => {
    for (const text of ['', '  ', '[BLANK_AUDIO]', '(music)', '*sigh*', '...', 'Thank you.', 'you']) expect(isNoiseTranscript(text)).toBe(true);
  });

  it('keeps real speech, in English and Urdu', () => {
    expect(isNoiseTranscript('What is the weather today?')).toBe(false);
    expect(isNoiseTranscript('[BLANK_AUDIO] open the file')).toBe(false);
    expect(isNoiseTranscript('آپ کیسے ہیں')).toBe(false);
  });
});
