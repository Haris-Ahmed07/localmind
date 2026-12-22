import { useSyncExternalStore } from 'react';
import { isAbort } from '../lib/api.js';
import { errorText } from '../lib/format.js';
import { loadVoiceStatus, speak, type VoiceStatus } from './api.js';
import { takeSentences } from './sentences.js';
import { encodeWav } from './wav.js';

const VOICE_MODE_KEY = 'aiServer.voiceMode';
const AUTO_SEND_KEY = 'aiServer.voiceAutoSend';
const BLOCKED_MESSAGE = 'The browser blocked the sound. Tap the speaker button on a message to play it.';

export interface VoiceState {
  /** Null until the server answers. */
  status: VoiceStatus | null;
  statusError: string | null;
  /** Read replies aloud while they stream. */
  voiceMode: boolean;
  /** The hands-free conversation (live mode) is open. Replies are read aloud then, whatever voiceMode says. */
  live: boolean;
  autoSend: boolean;
  /** The text that is being read aloud, or null. */
  speakingKey: string | null;
  /** The last playback error. The mic button shows it once. */
  error: string | null;
}

const readFlag = (key: string): boolean => localStorage.getItem(key) === 'true';

let state: VoiceState = { status: null, statusError: null, voiceMode: readFlag(VOICE_MODE_KEY), live: false, autoSend: readFlag(AUTO_SEND_KEY), speakingKey: null, error: null };
const listeners = new Set<() => void>();

function update(patch: Partial<VoiceState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useVoiceState(): VoiceState {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => state);
}

let statusRequest: Promise<void> | null = null;

/** Asks the server once what is installed. */
export function refreshVoiceStatus(force = false): Promise<void> {
  if (force || statusRequest === null) {
    statusRequest = loadVoiceStatus().then(
      (status) => update({ status, statusError: null }),
      (reason: unknown) => update({ statusError: errorText(reason) }),
    );
  }
  return statusRequest;
}

export function setVoiceMode(on: boolean): void {
  localStorage.setItem(VOICE_MODE_KEY, String(on));
  if (!on) speaker.stop();
  update({ voiceMode: on });
}

export function setLive(on: boolean): void {
  update({ live: on });
}

export function setAutoSend(on: boolean): void {
  localStorage.setItem(AUTO_SEND_KEY, String(on));
  update({ autoSend: on });
}

export function clearVoiceError(): void {
  update({ error: null });
}

interface Clip {
  /** The WAV file, loading. */
  audio: Promise<Blob>;
}

/**
 * Speaks sentences one after the other. Each sentence is fetched as soon as it is queued,
 * so the next clip is ready when the current one ends. stop() ends everything at once.
 */
class Speaker {
  /** Changes on every stop. A caller that remembers an old value knows its speech was cancelled. */
  generation = 0;
  private queue: Clip[] = [];
  private playing = false;
  private controller = new AbortController();
  private player: HTMLAudioElement | null = null;

  say(sentences: string[], key: string | null = null): void {
    if (sentences.length === 0) return;
    const { signal } = this.controller;
    for (const sentence of sentences) {
      const audio = speak(sentence, signal);
      // The pump reports the failure. This keeps a failed clip from being an unhandled rejection.
      audio.catch(() => undefined);
      this.queue.push({ audio });
    }
    if (key !== null || state.speakingKey === null) update({ speakingKey: key ?? '' });
    if (!this.playing) void this.pump(this.generation);
  }

  /** Reads a whole text aloud and cancels what was playing. */
  readAloud(text: string): void {
    this.stop();
    this.say(takeSentences(text, true).sentences, text);
  }

  stop(): void {
    this.generation += 1;
    this.controller.abort();
    this.controller = new AbortController();
    this.queue = [];
    this.player?.pause();
    this.playing = false;
    if (state.speakingKey !== null) update({ speakingKey: null });
  }

  private async pump(generation: number): Promise<void> {
    this.playing = true;
    try {
      for (let clip = this.queue.shift(); clip !== undefined; clip = this.queue.shift()) {
        const blob = await clip.audio;
        if (generation !== this.generation) return;
        await this.play(blob, generation);
        if (generation !== this.generation) return;
      }
    } catch (error) {
      if (generation === this.generation && !isAbort(error)) {
        const blocked = error instanceof DOMException && error.name === 'NotAllowedError';
        this.stop();
        update({ error: blocked ? BLOCKED_MESSAGE : errorText(error) });
        return;
      }
    }
    if (generation === this.generation) {
      this.playing = false;
      update({ speakingKey: null });
    }
  }

  /** One audio element for all clips. A phone allows sound for an element that a tap has started once. */
  get element(): HTMLAudioElement {
    this.player ??= new Audio();
    return this.player;
  }

  private play(blob: Blob, generation: number): Promise<void> {
    const url = URL.createObjectURL(blob);
    const player = this.element;
    const listeners = new AbortController();
    return new Promise<void>((resolve, reject) => {
      const done = (action: () => void): void => {
        listeners.abort();
        URL.revokeObjectURL(url);
        action();
      };
      player.addEventListener('ended', () => done(resolve), { signal: listeners.signal });
      // stop() pauses the player and never fires "ended". The generation check ends the wait.
      player.addEventListener('pause', () => {
        if (generation !== this.generation) done(resolve);
      }, { signal: listeners.signal });
      player.addEventListener('error', () => done(() => reject(new Error('The browser cannot play the audio.'))), { signal: listeners.signal });
      player.src = url;
      player.play().catch((error: unknown) => done(() => reject(error)));
    });
  }
}

export const speaker = new Speaker();

const SILENT_SAMPLES = 160;
let unlocked = false;

/** Plays a silent clip inside a tap. After this, the browser lets the page play replies on its own. */
function unlockAudio(): void {
  if (unlocked) return;
  unlocked = true;
  const url = URL.createObjectURL(new Blob([encodeWav(new Float32Array(SILENT_SAMPLES))], { type: 'audio/wav' }));
  const player = speaker.element;
  player.src = url;
  // A real reply may have taken the player already. Then the pause would cut it.
  player.play().then(() => { if (player.src === url) player.pause(); }).catch(() => undefined).finally(() => URL.revokeObjectURL(url));
}

for (const type of ['pointerdown', 'keydown'] as const) {
  document.addEventListener(type, unlockAudio, { once: true, capture: true });
}
