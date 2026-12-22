import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { ToolError, stringArg, type Tool } from './types.js';

const RUN_TIMEOUT_MS = 15_000;
export const MAX_OUTPUT_CHARS = 20_000;
const IMAGES = { python: { image: 'python:3.12-alpine', command: ['python', '-'] }, javascript: { image: 'node:22-alpine', command: ['node', '-'] } } as const;
type Language = keyof typeof IMAGES;

/** True when `docker version` works. Checked once at startup. */
export function detectDocker(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 5000 }, (error) => resolve(error === null));
  });
}

export function dockerArgs(language: Language, name: string): string[] {
  const { image, command } = IMAGES[language];
  return ['run', '--rm', '-i', '--name', name, '--network', 'none', '--memory', '256m', '--cpus', '1', '--pids-limit', '64', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', '65534:65534', image, ...command];
}

function parseLanguage(value: unknown): Language {
  if (value === 'python' || value === 'javascript') return value;
  throw new ToolError('Argument "language" must be "python" or "javascript"');
}

const OUTPUT_CUT_NOTE = '\n[Output was cut: it passed the size limit and the code was stopped.]';

type ExecError = Error & { code?: string | number; killed?: boolean };

/** Turns the result of the docker child into the tool answer. Exported for tests. */
export function interpretRun(error: ExecError | null, stdout: string, stderr: string, name: string): string {
  const output = `${stdout}${stderr}`.slice(0, MAX_OUTPUT_CHARS);
  if (error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
    execFile('docker', ['kill', name], () => undefined);
    return `${output}${OUTPUT_CUT_NOTE}`;
  }
  if (error?.killed) {
    execFile('docker', ['kill', name], () => undefined);
    throw new ToolError(`The code ran longer than ${RUN_TIMEOUT_MS / 1000} s and was stopped`);
  }
  return output === '' ? '(no output)' : output;
}

/** The code goes in through stdin. execFile runs no shell. */
export function runInDocker(language: Language, code: string, signal: AbortSignal, binary = 'docker'): Promise<string> {
  const name = `ai-server-${randomUUID()}`;
  return new Promise((resolve, reject) => {
    const child = execFile(binary, dockerArgs(language, name), { timeout: RUN_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_CHARS * 4, signal }, (error, stdout, stderr) => {
      try {
        resolve(interpretRun(error, stdout, stderr, name));
      } catch (thrown) {
        reject(thrown);
      }
    });
    // Docker may exit before it reads the code. The EPIPE would otherwise crash the server. The exit callback reports the result.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(code);
  });
}

export const runCodeTool: Tool = {
  name: 'run_code',
  description: 'Run Python or JavaScript code in an isolated container with no network. Print results to stdout.',
  parameters: {
    type: 'object',
    properties: { language: { type: 'string', enum: ['python', 'javascript'] }, code: { type: 'string' } },
    required: ['language', 'code'],
  },
  run: (args, { signal }) => runInDocker(parseLanguage(args.language), stringArg(args, 'code'), signal),
};
