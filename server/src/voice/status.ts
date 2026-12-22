import { existsSync } from 'node:fs';
import type { HttpsConfig, VoiceConfig } from '../config.js';

export const SETUP_HINT = 'Run setup-voice.bat, then restart LocalMind.';

export interface PartStatus {
  /** Both files are found. */
  ready: boolean;
  /** Why the part is not ready. Null when it is ready. */
  problem: string | null;
}

export interface VoiceStatus {
  stt: PartStatus;
  tts: PartStatus;
  /** The whisper server runs on the GPU instead of the CPU. */
  gpu: boolean;
  /** The port of the HTTPS server, or null when it is off. The mic needs HTTPS on a LAN address. */
  httpsPort: number | null;
  /** The port of the plain HTTP server. */
  httpPort: number;
  /** LAN IPv4 addresses of this PC, for the Phone tab. */
  addresses: string[];
}

const reported = new Set<string>();

/** The path goes to the server log once. Clients get the generic hint only. */
function logMissing(message: string): void {
  if (reported.has(message)) return;
  reported.add(message);
  console.warn(message);
}

function checkPart(label: string, program: string | null, data: string | null, dataLabel: string, exists: (file: string) => boolean): PartStatus {
  if (program === null || data === null) return { ready: false, problem: `${label} is not set up. ${SETUP_HINT}` };
  if (!exists(program)) {
    logMissing(`${label} program not found at ${program}`);
    return { ready: false, problem: `${label} program not found. ${SETUP_HINT}` };
  }
  if (!exists(data)) {
    logMissing(`${label} ${dataLabel} not found at ${data}`);
    return { ready: false, problem: `${label} ${dataLabel} not found. ${SETUP_HINT}` };
  }
  return { ready: true, problem: null };
}

/** Looks for the programs and models on disk. `exists` is replaceable for tests. */
export function detectVoice(config: VoiceConfig, https: HttpsConfig, net: { httpPort: number; addresses: string[] }, exists: (file: string) => boolean = existsSync): VoiceStatus {
  return {
    stt: checkPart('Speech to text', config.whisperServerPath, config.whisperModelPath, 'model', exists),
    tts: checkPart('Text to speech', config.piperPath, config.piperVoicePath, 'voice', exists),
    gpu: config.whisperUseGpu,
    httpsPort: https.port,
    httpPort: net.httpPort,
    addresses: net.addresses,
  };
}
