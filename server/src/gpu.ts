import { execFile } from 'node:child_process';

export interface GpuInfo {
  name: string;
  memoryUsedMb: number | null;
  memoryTotalMb: number | null;
  utilizationPercent: number | null;
  temperatureC: number | null;
  powerW: number | null;
}

export type GpuResult = { available: false } | { available: true; gpus: GpuInfo[] };

const QUERY_ARGS = [
  '--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw',
  '--format=csv,noheader,nounits',
];
const TIMEOUT_MS = 3000;

function toNumber(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number(value.trim());
  return value.trim() !== '' && Number.isFinite(parsed) ? parsed : null;
}

export function parseGpuCsv(output: string): GpuInfo[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = 'Unknown GPU', used, total, util, temp, power] = line.split(',').map((part) => part.trim());
      return {
        name,
        memoryUsedMb: toNumber(used),
        memoryTotalMb: toNumber(total),
        utilizationPercent: toNumber(util),
        temperatureC: toNumber(temp),
        powerW: toNumber(power),
      };
    });
}

export function readGpu(): Promise<GpuResult> {
  return new Promise((resolve) => {
    execFile('nvidia-smi', QUERY_ARGS, { timeout: TIMEOUT_MS, windowsHide: true }, (error, stdout) => {
      const gpus = error ? [] : parseGpuCsv(stdout);
      resolve(gpus.length > 0 ? { available: true, gpus } : { available: false });
    });
  });
}
