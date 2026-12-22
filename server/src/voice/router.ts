import express, { Router } from 'express';
import type { HttpsConfig, VoiceConfig } from '../config.js';
import { HttpError } from '../errors.js';
import { cleanSpeakText, type PiperRunner } from './piper.js';
import { lanAddresses } from '../network.js';
import { detectVoice, type VoiceStatus } from './status.js';
import { assertWav, MAX_WAV_BYTES } from './wav.js';
import type { WhisperManager } from './whisper.js';

/** The longest text for one speak request. The browser sends one sentence at a time. */
export const MAX_SPEAK_CHARS = 1000;
const SPEAK_BODY_LIMIT = '16kb';
/** At most this many transcriptions run at once. More get 429. */
export const MAX_TRANSCRIBE_IN_FLIGHT = 2;

export interface VoiceDeps {
  config: VoiceConfig;
  https: HttpsConfig;
  httpPort: number;
  whisper: Pick<WhisperManager, 'transcribe' | 'warm'>;
  piper: Pick<PiperRunner, 'speak'>;
  /** Tests replace it. */
  status?: () => VoiceStatus;
}

function speakText(body: unknown): string {
  const raw = typeof body === 'object' && body !== null && 'text' in body ? body.text : undefined;
  if (typeof raw !== 'string') throw new HttpError(400, 'Send JSON with a "text" string.');
  const text = cleanSpeakText(raw);
  if (text === '') throw new HttpError(400, 'The text is empty.');
  if (text.length > MAX_SPEAK_CHARS) throw new HttpError(413, `The text is too long. The limit is ${MAX_SPEAK_CHARS} characters.`);
  return text;
}

/**
 * GET /voice/status, POST /voice/transcribe (raw 16 kHz mono WAV) and POST /voice/speak ({ text }).
 * Mounted at /agent before its JSON parser, because the transcribe body is raw.
 */
export function createVoiceRouter(deps: VoiceDeps): Router {
  const router = Router();
  let transcribing = 0;
  const status = deps.status ?? ((): VoiceStatus => detectVoice(deps.config, deps.https, { httpPort: deps.httpPort, addresses: lanAddresses() }));

  router.get('/voice/status', (_req, res) => {
    res.json(status());
  });

  // Voice mode calls this every minute or two, so the first turn does not wait for the model to load.
  router.post('/voice/warm', async (_req, res) => {
    const stt = status().stt;
    if (!stt.ready) throw new HttpError(503, stt.problem ?? 'Speech to text is not set up.');
    await deps.whisper.warm();
    res.status(204).end();
  });

  router.post('/voice/transcribe', express.raw({ type: () => true, limit: MAX_WAV_BYTES }), async (req, res) => {
    const body: unknown = req.body;
    const wav = Buffer.isBuffer(body) ? body : Buffer.alloc(0);
    assertWav(wav);
    const stt = status().stt;
    if (!stt.ready) throw new HttpError(503, stt.problem ?? 'Speech to text is not set up.');
    if (transcribing >= MAX_TRANSCRIBE_IN_FLIGHT) throw new HttpError(429, 'Too many transcriptions at once. Try again soon.');
    transcribing += 1;
    try {
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const text = await deps.whisper.transcribe(wav, controller.signal).catch((error: unknown) => {
        if (controller.signal.aborted) return null;
        throw error;
      });
      if (text !== null) res.json({ text });
    } finally {
      transcribing -= 1;
    }
  });

  router.post('/voice/speak', express.json({ limit: SPEAK_BODY_LIMIT }), async (req, res) => {
    const text = speakText(req.body);
    const tts = status().tts;
    if (!tts.ready) throw new HttpError(503, tts.problem ?? 'Text to speech is not set up.');
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    const wav = await deps.piper.speak(text, controller.signal).catch((error: unknown) => {
      // The browser left. There is nobody to answer.
      if (controller.signal.aborted) return null;
      throw error;
    });
    if (wav === null) return;
    res.type('audio/wav').set('Cache-Control', 'no-store').send(wav);
  });

  return router;
}
