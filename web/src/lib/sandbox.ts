import type { CodingTask } from './testData.js';

export interface TestOutcome {
  passed: boolean;
  detail: string;
}

const WORKER_TIMEOUT_MS = 3000;

// The frame has an opaque origin (no allow-same-origin) and this policy blocks all network access, imports and
// other origins. The policy also covers the worker, because a blob worker inherits it from the frame.
const FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'";

// Runs inside the worker. The nonce stays in a closure the model code cannot reach, so it cannot forge a result.
const WORKER_SOURCE = `
function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return keysA.length === keysB.length && keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && deepEqual(a[key], b[key]));
}
function show(value) {
  try { return JSON.stringify(value); } catch (e) { return String(value); }
}
self.onmessage = (event) => {
  const { nonce, code, functionName, tests } = event.data;
  const reply = (outcomes) => self.postMessage({ nonce, outcomes });
  let fn;
  try {
    fn = new Function(code + '\\nreturn typeof ' + functionName + ' === "function" ? ' + functionName + ' : undefined;')();
  } catch (error) {
    reply(tests.map(() => ({ passed: false, detail: 'Code error: ' + error.message })));
    return;
  }
  if (!fn) {
    reply(tests.map(() => ({ passed: false, detail: 'Function ' + functionName + ' is not defined' })));
    return;
  }
  reply(tests.map((test) => {
    try {
      const actual = fn(...JSON.parse(JSON.stringify(test.args)));
      return deepEqual(actual, test.expected)
        ? { passed: true, detail: 'ok' }
        : { passed: false, detail: 'Expected ' + show(test.expected) + ', got ' + show(actual) };
    } catch (error) {
      return { passed: false, detail: 'Runtime error: ' + error.message };
    }
  }));
};
`;

// Runs inside the frame. It starts one worker and passes only well formed replies on to the parent.
const FRAME_SCRIPT = `
const workerUrl = URL.createObjectURL(new Blob([${JSON.stringify(WORKER_SOURCE).replace(/</g, '\\u003c')}], { type: 'text/javascript' }));
let started = false;
window.addEventListener('message', (event) => {
  if (event.source !== window.parent || started) return;
  started = true;
  const { nonce, code, functionName, tests } = event.data;
  const worker = new Worker(workerUrl);
  worker.onmessage = (reply) => {
    if (reply.data && reply.data.nonce === nonce) window.parent.postMessage({ nonce, outcomes: reply.data.outcomes }, '*');
  };
  worker.onerror = (error) => window.parent.postMessage({ nonce, error: String(error.message) }, '*');
  worker.postMessage({ nonce, code, functionName, tests });
});
`;

export const FRAME_SOURCE = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"></head><body><script>${FRAME_SCRIPT}</script></body></html>`;

function failAll(task: CodingTask, detail: string): TestOutcome[] {
  return task.tests.map(() => ({ passed: false, detail }));
}

function isOutcome(value: unknown): value is TestOutcome {
  if (typeof value !== 'object' || value === null) return false;
  const { passed, detail } = value as Record<string, unknown>;
  return typeof passed === 'boolean' && typeof detail === 'string';
}

/** Turns a frame message into outcomes. It returns null for messages that are not for this run. */
export function parseFrameMessage(data: unknown, nonce: string, task: CodingTask): TestOutcome[] | null {
  if (typeof data !== 'object' || data === null) return null;
  const message = data as Record<string, unknown>;
  if (message.nonce !== nonce) return null;
  if (typeof message.error === 'string') return failAll(task, `Worker error: ${message.error}`);
  const outcomes = message.outcomes;
  if (!Array.isArray(outcomes) || outcomes.length !== task.tests.length || !outcomes.every(isOutcome)) {
    return failAll(task, 'The sandbox returned an invalid reply');
  }
  return outcomes.map(({ passed, detail }) => ({ passed, detail }));
}

/** Runs model code in a hidden sandboxed frame. The frame is removed after 3 seconds, which also ends any loop. */
export function runInSandbox(task: CodingTask, code: string): Promise<TestOutcome[]> {
  return new Promise((resolve) => {
    const nonce = crypto.randomUUID();
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    frame.srcdoc = FRAME_SOURCE;

    const finish = (outcomes: TestOutcome[]): void => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      frame.remove();
      resolve(outcomes);
    };
    const onMessage = (event: MessageEvent<unknown>): void => {
      if (event.source !== frame.contentWindow) return;
      const outcomes = parseFrameMessage(event.data, nonce, task);
      if (outcomes) finish(outcomes);
    };
    const timer = setTimeout(() => finish(failAll(task, `Timeout after ${WORKER_TIMEOUT_MS / 1000} s`)), WORKER_TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    // The frame has an opaque origin, so "*" is the only possible target. The nonce and the source check guard the replies.
    frame.onload = () => frame.contentWindow?.postMessage({ nonce, code, functionName: task.functionName, tests: task.tests }, '*');
    document.body.append(frame);
  });
}
