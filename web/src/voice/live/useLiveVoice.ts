import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { errorText } from '../../lib/format.js';
import { keepWarm, transcribe } from '../api.js';
import { setLive, speaker, useVoiceState } from '../speaker.js';
import { toWav16k } from '../wav.js';
import { MicStream } from './MicStream.js';
import { isNoiseTranscript } from './transcript.js';
import { rms, Vad } from './vad.js';

export type LivePhase = 'starting' | 'listening' | 'hearing' | 'transcribing' | 'thinking' | 'speaking';

export interface LiveVoice {
  phase: LivePhase;
  /** What the user said last. */
  heard: string;
  error: string | null;
  /** The smoothed mic level (0 to 1). A ref, so the orb reads it every frame without a re-render. */
  level: MutableRefObject<number>;
}

interface Options {
  /** Voice mode is on while true. */
  active: boolean;
  /** Sends the text as a chat message. */
  send: (text: string) => void;
  /** Stops the reply that streams. */
  stopReply: () => void;
  /** A reply streams. */
  streaming: boolean;
}

const WARM_EVERY_MS = 90_000;
// Audio from just before the start event is kept, so the first syllable is not cut.
const PREROLL_MS = 400;
const LEVEL_SMOOTHING = 0.3;
// If no reply starts this long after a send, the send failed. Voice mode goes back to listening.
const REPLY_WAIT_MS = 8000;

const concat = (parts: Float32Array[]): Float32Array => {
  const all = new Float32Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};

/**
 * Hands-free conversation. The mic stays open. The Vad finds each turn. A turn is transcribed and sent.
 * The reply is read aloud by useAutoSpeak. When the user talks over the reply, the reply stops and the new turn starts.
 */
export function useLiveVoice({ active, send, stopReply, streaming }: Options): LiveVoice {
  const { speakingKey } = useVoiceState();
  const speaking = speakingKey !== null;
  const [micReady, setMicReady] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [waitingForReply, setWaitingForReply] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState<string | null>(null);
  const level = useRef(0);

  // The audio callback reads the newest values from here.
  const live = useRef({ send, stopReply, speaking, streaming });
  live.current = { send, stopReply, speaking, streaming };

  useEffect(() => {
    if (streaming) setWaitingForReply(false);
  }, [streaming]);
  useEffect(() => {
    if (!waitingForReply) return;
    const timer = window.setTimeout(() => setWaitingForReply(false), REPLY_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [waitingForReply]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const aborter = new AbortController();
    let mic: MicStream | null = null;
    const vad = new Vad();
    const preroll: Float32Array[] = [];
    let prerollMs = 0;
    let turn: Float32Array[] = [];
    let busy = false;
    setLive(true);
    setError(null);
    setHeard('');

    const finishTurn = async (chunks: Float32Array[], sampleRate: number): Promise<void> => {
      busy = true;
      setHearing(false);
      setTranscribing(true);
      try {
        const text = await transcribe(toWav16k([concat(chunks)], sampleRate), aborter.signal);
        if (!cancelled && !isNoiseTranscript(text)) {
          setHeard(text);
          setWaitingForReply(true);
          live.current.send(text);
        }
      } catch (reason) {
        // An abort comes from the cleanup. It is not an error.
        if (!cancelled && !aborter.signal.aborted) setError(errorText(reason));
      } finally {
        busy = false;
        vad.reset();
        if (!cancelled) setTranscribing(false);
      }
    };

    const onChunk = (samples: Float32Array, sampleRate: number): void => {
      const chunkMs = (samples.length / sampleRate) * 1000;
      const current = rms(samples);
      level.current += (current - level.current) * LEVEL_SMOOTHING;
      if (busy) return;
      // The app's own voice must not start a turn. While it speaks or streams, the Vad wants louder sound.
      vad.setBargeIn(live.current.speaking || live.current.streaming);
      const event = vad.push(current, chunkMs);
      if (event?.type === 'start') {
        // Barge-in: stop the voice and the reply, then take the new turn.
        if (live.current.speaking || live.current.streaming) {
          speaker.stop();
          live.current.stopReply();
        }
        turn = [...preroll];
        preroll.length = 0;
        prerollMs = 0;
        setHearing(true);
      }
      if (vad.isSpeaking || event?.type === 'end') turn.push(samples);
      else {
        preroll.push(samples);
        prerollMs += chunkMs;
        while (prerollMs > PREROLL_MS && preroll.length > 1) prerollMs -= ((preroll.shift()?.length ?? 0) / sampleRate) * 1000;
      }
      if (event?.type === 'end') {
        const chunks = turn;
        turn = [];
        if (event.valid) void finishTurn(chunks, sampleRate);
        else setHearing(false);
      }
    };

    const warm = (): void => void keepWarm().catch(() => undefined);
    warm();
    const warmTimer = window.setInterval(warm, WARM_EVERY_MS);

    MicStream.open(onChunk).then(
      (opened) => {
        if (cancelled) void opened.close();
        else {
          mic = opened;
          setMicReady(true);
        }
      },
      (reason: unknown) => {
        if (cancelled) return;
        const denied = reason instanceof DOMException && reason.name === 'NotAllowedError';
        setError(denied ? 'The browser has no permission for the mic. Allow it in the site settings.' : errorText(reason));
      },
    );

    return () => {
      cancelled = true;
      aborter.abort();
      window.clearInterval(warmTimer);
      void mic?.close();
      speaker.stop();
      setLive(false);
      setMicReady(false);
      setHearing(false);
      setTranscribing(false);
      setWaitingForReply(false);
      level.current = 0;
    };
  }, [active]);

  const phase: LivePhase = !micReady ? 'starting' : transcribing ? 'transcribing' : speaking ? 'speaking' : streaming || waitingForReply ? 'thinking' : hearing ? 'hearing' : 'listening';
  return { phase, heard, error, level };
}
