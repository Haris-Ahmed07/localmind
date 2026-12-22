export interface MicEnvironment {
  isSecureContext: boolean;
  hasGetUserMedia: boolean;
  hasMediaRecorder: boolean;
  protocol: string;
  hostname: string;
  /** From the server status. */
  httpsPort: number | null;
}

/** live: the page records itself. file: the phone recorder app opens (no secure page needed). none: no way. */
export type MicMode = 'live' | 'file' | 'none';

export function micMode(env: MicEnvironment): MicMode {
  if (!env.isSecureContext) return 'file';
  return env.hasGetUserMedia && env.hasMediaRecorder ? 'live' : 'none';
}

/** Why the mic cannot work in mode "none". */
export function micProblem(env: MicEnvironment): string | null {
  if (micMode(env) !== 'none') return null;
  return env.hasGetUserMedia ? 'This browser cannot record audio.' : 'This browser cannot use the mic.';
}

/** Shown once, the first time the phone recorder opens. */
export function insecureHint(env: Pick<MicEnvironment, 'hostname' | 'httpsPort'>): string {
  const secure = env.httpsPort === null ? 'https://<pc>:<HTTPS_PORT>' : `https://${env.hostname}:${env.httpsPort}`;
  return `On HTTP the phone recorder opens. For live mic, use ${secure} or the Chrome flag (see the README).`;
}

export function currentMicEnvironment(httpsPort: number | null): MicEnvironment {
  return {
    isSecureContext: window.isSecureContext,
    hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
    hasMediaRecorder: typeof MediaRecorder !== 'undefined',
    protocol: window.location.protocol,
    hostname: window.location.hostname,
    httpsPort,
  };
}

/** The https twin of the current page: same host and path, other scheme and port. */
export function secureUrl(location: Pick<Location, 'hostname' | 'pathname' | 'search' | 'hash'>, httpsPort: number): string {
  const host = location.hostname.includes(':') ? `[${location.hostname}]` : location.hostname;
  return `https://${host}:${httpsPort}${location.pathname}${location.search}${location.hash}`;
}
