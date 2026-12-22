import { describe, expect, it } from 'vitest';
import { dockerArgs, interpretRun, MAX_OUTPUT_CHARS, runInDocker } from './runCode.js';

describe('dockerArgs', () => {
  it('drops capabilities, blocks privilege gain and runs as an unprivileged user', () => {
    const args = dockerArgs('python', 'box').join(' ');
    expect(args).toContain('--cap-drop ALL');
    expect(args).toContain('--security-opt no-new-privileges');
    expect(args).toContain('--user 65534:65534');
  });
});

describe('interpretRun', () => {
  it('returns the cut output with a note when the output limit is hit', () => {
    const error = Object.assign(new Error('maxBuffer'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true });
    const answer = interpretRun(error, 'x'.repeat(MAX_OUTPUT_CHARS + 50), '', 'box');
    expect(answer.startsWith('x'.repeat(MAX_OUTPUT_CHARS))).toBe(true);
    expect(answer).toContain('Output was cut');
    expect(answer).not.toContain('ran longer');
  });

  it('reports a timeout as an error', () => {
    expect(() => interpretRun(Object.assign(new Error('t'), { killed: true }), '', '', 'box')).toThrow(/ran longer than/);
  });

  it('says there was no output', () => {
    expect(interpretRun(null, '', '', 'box')).toBe('(no output)');
  });
});

describe('runInDocker', () => {
  it('survives a child that exits before it reads the code (EPIPE)', async () => {
    // node rejects the docker arguments and exits at once, while 20 MB of code is still being written.
    const answer = await runInDocker('python', 'x'.repeat(20 * 1024 * 1024), new AbortController().signal, process.execPath);
    expect(typeof answer).toBe('string');
  });
});
