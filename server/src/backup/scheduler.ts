const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TICK_MS = 60 * 1000;
const RETRY_AFTER_FAILURE_MS = HOUR_MS;
const AUTO_HOUR = 3;

function atAutoHour(day: Date, offsetDays: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offsetDays, AUTO_HOUR, 0, 0, 0);
}

/** A backup is due when none exists, the last one is over 24 h old, or the 03:00 slot passed since the last one. */
export function isAutoDue(last: Date | null, now: Date): boolean {
  if (last === null || now.getTime() - last.getTime() >= DAY_MS) return true;
  const slot = atAutoHour(now, 0);
  return now >= slot && last < slot;
}

/** "Now" means: due, waiting for an idle moment. */
export function nextAutoRun(last: Date | null, now: Date): Date {
  if (isAutoDue(last, now)) return now;
  return atAutoHour(now, now >= atAutoHour(now, 0) ? 1 : 0);
}

export interface SchedulerDeps {
  enabled: boolean;
  lastRun: () => Promise<Date | null>;
  run: () => Promise<void>;
  isIdle: () => boolean;
  now?: () => Date;
}

export class BackupScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private failedAt = 0;

  constructor(private readonly deps: SchedulerDeps) {}

  start(): void {
    if (!this.deps.enabled || this.timer !== null) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
    void this.tick();
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(): Promise<boolean> {
    const now = (this.deps.now ?? (() => new Date()))();
    if (!this.deps.enabled || this.running || now.getTime() - this.failedAt < RETRY_AFTER_FAILURE_MS) return false;
    if (!isAutoDue(await this.deps.lastRun(), now) || !this.deps.isIdle()) return false;
    this.running = true;
    try {
      await this.deps.run();
      return true;
    } catch (error) {
      this.failedAt = now.getTime();
      console.error(`Auto backup failed: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    } finally {
      this.running = false;
    }
  }

  async status(): Promise<{ enabled: boolean; lastRun: string | null; nextRun: string | null }> {
    const last = await this.deps.lastRun();
    const now = (this.deps.now ?? (() => new Date()))();
    return { enabled: this.deps.enabled, lastRun: last?.toISOString() ?? null, nextRun: this.deps.enabled ? nextAutoRun(last, now).toISOString() : null };
  }
}
