import { apiFetch, apiJson } from '../lib/api.js';

export interface VoicePartStatus {
  ready: boolean;
  /** Why the part is not ready, for example "Run setup-voice.bat". */
  problem: string | null;
}

export interface VoiceStatus {
  stt: VoicePartStatus;
  tts: VoicePartStatus;
  gpu: boolean;
  /** The HTTPS port of the server, or null when HTTPS is off. */
  httpsPort: number | null;
  httpPort: number;
  /** LAN IPv4 addresses of the PC. */
  addresses: string[];
}

export const loadVoiceStatus = (): Promise<VoiceStatus> => apiJson<VoiceStatus>('/agent/voice/status');

/** Sends a 16 kHz mono WAV file and returns the text. */
export async function transcribe(wav: Uint8Array<ArrayBuffer>, signal?: AbortSignal): Promise<string> {
  const response = await apiFetch('/agent/voice/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav, signal });
  const body: unknown = await response.json();
  return typeof body === 'object' && body !== null && 'text' in body && typeof body.text === 'string' ? body.text.trim() : '';
}

/** One piece of text in, one WAV file out. */
export async function speak(text: string, signal?: AbortSignal): Promise<Blob> {
  const response = await apiFetch('/agent/voice/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal });
  return response.blob();
}

/** Keeps whisper-server loaded while voice mode is on. */
export async function keepWarm(signal?: AbortSignal): Promise<void> {
  await apiFetch('/agent/voice/warm', { method: 'POST', signal });
}
