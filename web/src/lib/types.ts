export interface ModelDetails {
  family?: string;
  parameter_size?: string;
  quantization_level?: string;
}

export interface TagModel {
  name: string;
  size: number;
  modified_at: string;
  details?: ModelDetails;
}

export interface PsModel {
  name: string;
  size: number;
  size_vram: number;
  expires_at?: string;
}

export interface ShowResponse {
  capabilities?: string[];
  modelfile?: string;
  parameters?: string;
  template?: string;
  model_info?: Record<string, unknown>;
}

export interface ServerInfo {
  lanAddresses: string[];
  port: number;
  authEnabled: boolean;
  ollama: { reachable: boolean; version?: string };
}

export interface GpuInfo {
  name: string;
  memoryUsedMb: number | null;
  memoryTotalMb: number | null;
  utilizationPercent: number | null;
  temperatureC: number | null;
  powerW: number | null;
}

export type GpuResult = { available: false } | { available: true; gpus: GpuInfo[] };

export interface LogEntry {
  id: number;
  time: string;
  ip: string;
  method: string;
  path: string;
  model: string | null;
  status: number;
  durationMs: number;
  evalCount: number | null;
  promptEvalCount: number | null;
  tokensPerSecond: number | null;
}

export interface Preset {
  options?: Record<string, unknown>;
  keep_alive?: string | number;
  system?: string;
  think?: boolean;
}

export type PresetMap = Record<string, Preset>;

export const GLOBAL_PRESET_KEY = '*';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}
