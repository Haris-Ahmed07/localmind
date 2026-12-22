import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadVoiceConfig } from '../config.js';
import { buildWhisperArgs } from './whisper.js';
import { buildPiperArgs, cleanSpeakText } from './piper.js';

const root = path.resolve('/project');

describe('buildWhisperArgs', () => {
  it('binds to loopback and stays off the GPU by default', () => {
    const args = buildWhisperArgs(loadVoiceConfig({ WHISPER_PORT: '11500' }, root), '/m/ggml-base.bin');
    expect(args).toEqual(['-m', '/m/ggml-base.bin', '--host', '127.0.0.1', '--port', '11500', '-l', 'auto', '-ng']);
  });

  it('leaves out -ng when the GPU is on', () => {
    expect(buildWhisperArgs(loadVoiceConfig({ WHISPER_USE_GPU: '1', WHISPER_LANGUAGE: 'ur' }, root), 'm.bin')).not.toContain('-ng');
  });
});

describe('piper input', () => {
  it('puts the text on stdin only, never in the arguments', () => {
    expect(buildPiperArgs('/v/en.onnx', '/tmp/out.wav')).toEqual(['--model', '/v/en.onnx', '--output_file', '/tmp/out.wav']);
  });

  it('joins lines, so one request is one utterance', () => {
    expect(cleanSpeakText('  Hello\n\nthere \t friend ')).toBe('Hello there friend');
  });
});
