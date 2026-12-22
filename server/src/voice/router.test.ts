import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadVoiceConfig } from '../config.js';
import { errorHandler } from '../errors.js';
import { createVoiceRouter, MAX_SPEAK_CHARS, MAX_TRANSCRIBE_IN_FLIGHT } from './router.js';
import { detectVoice } from './status.js';
import { MAX_WAV_BYTES } from './wav.js';

const servers: Server[] = [];
const ready = (): boolean => true;

function wav(dataBytes: number): Buffer {
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVEfmt ', 8, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}

async function start(installed: boolean, hold?: Promise<void>): Promise<{ url: string; spoken: string[]; heard: number[] }> {
  const config = loadVoiceConfig({ WHISPER_SERVER_PATH: 'w', WHISPER_MODEL_PATH: 'm', PIPER_PATH: 'p', PIPER_VOICE_PATH: 'v' }, path.resolve('/project'));
  const https = { port: null, dir: '/tls' };
  const spoken: string[] = [];
  const heard: number[] = [];
  const router = createVoiceRouter({
    config, https, httpPort: 3000,
    status: () => detectVoice(config, https, { httpPort: 3000, addresses: [] }, installed ? ready : () => false),
    whisper: { transcribe: (audio: Buffer) => { heard.push(audio.length); return (hold ?? Promise.resolve()).then(() => 'hello world'); }, warm: () => Promise.resolve() },
    piper: { speak: (text: string) => { spoken.push(text); return Promise.resolve(Buffer.from('RIFFdata')); } },
  });
  const app = express();
  app.use('/agent', router);
  app.use(errorHandler);
  const server = createServer(app);
  servers.push(server);
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
  return { url: `http://127.0.0.1:${port}/agent/voice`, spoken, heard };
}

const post = (url: string, body: string | Uint8Array, type: string): Promise<Response> => fetch(url, { method: 'POST', headers: { 'content-type': type }, body });
const speak = (url: string, body: unknown): Promise<Response> => post(`${url}/speak`, JSON.stringify(body), 'application/json');

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); })));
});

describe('GET /voice/status', () => {
  it('reports found and missing files', async () => {
    const { url } = await start(false);
    const body = (await (await fetch(`${url}/status`)).json()) as { stt: { ready: boolean } };
    expect(body.stt.ready).toBe(false);
  });
});

describe('POST /voice/warm', () => {
  it('answers 204 when voice is installed and 503 when it is not', async () => {
    expect((await fetch(`${(await start(true)).url}/warm`, { method: 'POST' })).status).toBe(204);
    expect((await fetch(`${(await start(false)).url}/warm`, { method: 'POST' })).status).toBe(503);
  });
});

describe('POST /voice/transcribe', () => {
  it('returns the text of a valid WAV file', async () => {
    const { url, heard } = await start(true);
    const response = await post(`${url}/transcribe`, new Uint8Array(wav(3200)), 'audio/wav');
    expect(await response.json()).toEqual({ text: 'hello world' });
    expect(heard).toEqual([3244]);
  });

  it('rejects a body over the size cap with 413', async () => {
    const { url, heard } = await start(true);
    const response = await post(`${url}/transcribe`, new Uint8Array(wav(MAX_WAV_BYTES)), 'audio/wav');
    expect(response.status).toBe(413);
    expect(heard).toEqual([]);
  });

  it('rejects bytes that are not a WAV file with 400', async () => {
    const { url } = await start(true);
    expect((await post(`${url}/transcribe`, 'not audio', 'audio/wav')).status).toBe(400);
    expect((await post(`${url}/transcribe`, new Uint8Array(), 'audio/wav')).status).toBe(400);
  });

  it('answers 429 over the in-flight limit', async () => {
    let release = (): void => undefined;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const { url } = await start(true, hold);
    const body = new Uint8Array(wav(3200));
    const running = Array.from({ length: MAX_TRANSCRIBE_IN_FLIGHT }, () => post(`${url}/transcribe`, body, 'audio/wav'));
    await vi.waitFor(async () => expect((await post(`${url}/transcribe`, body, 'audio/wav')).status).toBe(429));
    release();
    expect((await Promise.all(running)).map((response) => response.status)).toEqual([200, 200]);
  });

  it('answers 503 with the setup hint when voice is not installed', async () => {
    const { url } = await start(false);
    const response = await post(`${url}/transcribe`, new Uint8Array(wav(3200)), 'audio/wav');
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('setup-voice.bat');
  });
});

describe('POST /voice/speak', () => {
  it('returns audio/wav for a text', async () => {
    const { url, spoken } = await start(true);
    const response = await speak(url, { text: 'Hello there.' });
    expect(response.headers.get('content-type')).toBe('audio/wav');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('RIFFdata');
    expect(spoken).toEqual(['Hello there.']);
  });

  it('accepts a text of exactly the cap and rejects one character more', async () => {
    const { url } = await start(true);
    expect((await speak(url, { text: 'a'.repeat(MAX_SPEAK_CHARS) })).status).toBe(200);
    expect((await speak(url, { text: 'a'.repeat(MAX_SPEAK_CHARS + 1) })).status).toBe(413);
  });

  it('rejects a missing, empty or non-string text with 400', async () => {
    const { url, spoken } = await start(true);
    expect((await speak(url, {})).status).toBe(400);
    expect((await speak(url, { text: '   ' })).status).toBe(400);
    expect((await speak(url, { text: 42 })).status).toBe(400);
    expect(spoken).toEqual([]);
  });

  it('rejects a huge body with 413', async () => {
    const { url } = await start(true);
    expect((await speak(url, { text: 'a'.repeat(40_000) })).status).toBe(413);
  });
});
