import type { ServerInfo } from './types.js';

const BYTES_PER_GB = 1024 ** 3;
const BYTES_PER_MB = 1024 ** 2;

export function formatBytes(bytes: number): string {
  return bytes >= BYTES_PER_GB ? `${(bytes / BYTES_PER_GB).toFixed(1)} GB` : `${Math.round(bytes / BYTES_PER_MB)} MB`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  return value === null || value === undefined ? '-' : value.toFixed(digits);
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Other devices need the LAN address. The page address is the fallback. */
export function lanBaseUrl(info: ServerInfo | null): string {
  const ip = info?.lanAddresses[0];
  return info && ip ? `http://${ip}:${info.port}` : window.location.origin;
}
