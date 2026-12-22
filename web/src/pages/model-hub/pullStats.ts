export interface SpeedSample {
  /** Ollama sends one progress line per layer. A new key (status or total) restarts the measure. */
  key: string;
  completed: number;
  at: number;
}

export interface SpeedState extends SpeedSample {
  bytesPerSec: number | null;
}

const MIN_WINDOW_MS = 400;
const SMOOTHING = 0.3;

/** A smoothed download speed. Samples that come too fast are skipped, so the number stays calm. */
export function nextSpeed(prev: SpeedState | null, sample: SpeedSample): SpeedState {
  if (!prev || prev.key !== sample.key || sample.completed < prev.completed) return { ...sample, bytesPerSec: null };
  const elapsed = sample.at - prev.at;
  if (elapsed < MIN_WINDOW_MS) return prev;
  const instant = ((sample.completed - prev.completed) * 1000) / elapsed;
  const bytesPerSec = prev.bytesPerSec === null ? instant : prev.bytesPerSec + SMOOTHING * (instant - prev.bytesPerSec);
  return { ...sample, bytesPerSec };
}

/** Seconds left for the current layer, or null when it cannot be told. */
export function etaSeconds(total: number, completed: number, bytesPerSec: number | null): number | null {
  if (bytesPerSec === null || bytesPerSec <= 0 || total <= 0 || completed > total) return null;
  return (total - completed) / bytesPerSec;
}

const MB = 1024 ** 2;

export function formatSpeed(bytesPerSec: number | null): string {
  if (bytesPerSec === null) return '-';
  return bytesPerSec >= MB ? `${(bytesPerSec / MB).toFixed(1)} MB/s` : `${Math.round(bytesPerSec / 1024)} KB/s`;
}

/** 75 becomes "1m 15s". 3700 becomes "1h 1m". */
export function formatDuration(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds < 0) return '-';
  const seconds = Math.round(totalSeconds);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
