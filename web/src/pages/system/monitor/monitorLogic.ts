import type { QueueEntry, QueueSnapshot } from '../../../lib/harnessApi.js';

export type MeterTone = 'normal' | 'warn' | 'danger';

const WARN_PERCENT = 85;
const DANGER_PERCENT = 95;
const WARN_TEMP_C = 80;
const DANGER_TEMP_C = 90;
const SECONDS_PER_YEAR = 60 * 60 * 24 * 365;

/** Percent of VRAM in use, 0 to 100. Null when the card does not report it. */
export function percentOf(used: number | null, total: number | null): number | null {
  if (used === null || total === null || total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)));
}

export function memoryTone(percent: number | null): MeterTone {
  if (percent === null) return 'normal';
  return percent >= DANGER_PERCENT ? 'danger' : percent >= WARN_PERCENT ? 'warn' : 'normal';
}

export function temperatureTone(celsius: number | null): MeterTone {
  if (celsius === null) return 'normal';
  return celsius >= DANGER_TEMP_C ? 'danger' : celsius >= WARN_TEMP_C ? 'warn' : 'normal';
}

/** When a loaded model unloads: "in 45s", "never" or "expiring". */
export function expiry(iso: string | undefined, now: number = Date.now()): string {
  if (!iso) return '-';
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  if (Number.isNaN(seconds)) return '-';
  if (seconds > SECONDS_PER_YEAR) return 'never';
  if (seconds <= 0) return 'expiring';
  return seconds >= 120 ? `in ${Math.round(seconds / 60)} min` : `in ${seconds}s`;
}

export interface QueueRow extends QueueEntry {
  state: 'running' | 'waiting';
}

export function queueRows(queue: QueueSnapshot): QueueRow[] {
  return [
    ...queue.running.map((entry): QueueRow => ({ ...entry, state: 'running' })),
    ...queue.waiting.map((entry): QueueRow => ({ ...entry, state: 'waiting' })),
  ];
}

export type StatusTone = 'success' | 'warning' | 'danger';

export function statusTone(status: number): StatusTone {
  return status >= 500 ? 'danger' : status >= 400 ? 'warning' : 'success';
}
