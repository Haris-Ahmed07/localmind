import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadVoiceConfig } from '../config.js';
import { detectVoice } from './status.js';

const root = path.resolve('/project');
const none = { port: null, dir: '/data/tls' };
const net = { httpPort: 3000, addresses: ['192.168.1.20'] };
const env = { WHISPER_SERVER_PATH: 'voice/whisper/whisper-server.exe', WHISPER_MODEL_PATH: 'voice/models/ggml-base.bin', PIPER_PATH: 'voice/piper/piper.exe', PIPER_VOICE_PATH: 'voice/piper/en.onnx' };

describe('detectVoice', () => {
  it('says "not set up" when the paths are empty', () => {
    const status = detectVoice(loadVoiceConfig({}, root), none, net, () => true);
    expect(status.stt).toMatchObject({ ready: false, problem: expect.stringContaining('setup-voice.bat') });
    expect(status.tts.ready).toBe(false);
  });

  it('is ready when every file exists', () => {
    const status = detectVoice(loadVoiceConfig(env, root), { port: 3443, dir: '/data/tls' }, net, () => true);
    expect(status).toEqual({ stt: { ready: true, problem: null }, tts: { ready: true, problem: null }, gpu: false, httpsPort: 3443, httpPort: 3000, addresses: ['192.168.1.20'] });
  });

  it('names the missing part but sends no file path', () => {
    const missing = path.resolve(root, 'voice/models/ggml-base.bin');
    const status = detectVoice(loadVoiceConfig(env, root), none, net, (file) => file !== missing);
    expect(status.stt.problem).toContain('model not found');
    expect(status.stt.problem).not.toContain(missing);
    expect(status.tts.ready).toBe(true);
  });

  it('reports each part on its own', () => {
    const piper = path.resolve(root, 'voice/piper/piper.exe');
    const status = detectVoice(loadVoiceConfig(env, root), none, net, (file) => file !== piper);
    expect(status.stt.ready).toBe(true);
    expect(status.tts.problem).toContain('program not found');
  });
});

describe('loadVoiceConfig', () => {
  it('runs whisper on the CPU unless WHISPER_USE_GPU is on', () => {
    expect(loadVoiceConfig({}, root).whisperUseGpu).toBe(false);
    expect(loadVoiceConfig({ WHISPER_USE_GPU: 'true' }, root).whisperUseGpu).toBe(true);
  });

  it('rejects a bad language and a bad flag', () => {
    expect(() => loadVoiceConfig({ WHISPER_LANGUAGE: 'English!' }, root)).toThrow(/WHISPER_LANGUAGE/);
    expect(() => loadVoiceConfig({ WHISPER_USE_GPU: 'maybe' }, root)).toThrow(/WHISPER_USE_GPU/);
  });
});
