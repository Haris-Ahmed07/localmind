import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { readdir, readFile, rm } from 'node:fs/promises';
import { isIP } from 'node:net';
import path from 'node:path';
import { writeFileAtomic } from '../atomicFile.js';
import { AtomicJson } from '../atomicJson.js';
import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';
import type { LogEntry } from '../requestLog.js';
import { addDays, dayKey, isUsageEntry, parseDay, toUsageRecord, type UsageRecord } from './record.js';

const DEVICES_FILE = 'devices.json';
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;
const FLUSH_DELAY_MS = 5000;
const MAX_DEVICE_NAME = 40;
const MAX_DEVICES = 200;
const MAX_RANGE_DAYS = 3660;

function isUsageRecord(value: unknown): value is UsageRecord {
  return isPlainObject(value) && typeof value.time === 'string' && typeof value.endpoint === 'string' && typeof value.ip === 'string'
    && typeof value.durationMs === 'number' && typeof value.status === 'number';
}

export function parseDayFile(text: string): UsageRecord[] {
  const data: unknown = JSON.parse(text);
  return isPlainObject(data) && Array.isArray(data.records) ? data.records.filter(isUsageRecord) : [];
}

/** Checks the name of a device. An empty name means: remove it. */
function validateDevice(ip: unknown, name: unknown): { ip: string; name: string } {
  if (typeof ip !== 'string' || isIP(ip) === 0) throw new HttpError(400, 'The device key must be an IP address');
  if (typeof name !== 'string') throw new HttpError(400, '"name" must be a string');
  const clean = name.trim();
  // eslint-disable-next-line no-control-regex
  if (clean.length > MAX_DEVICE_NAME || /[\u0000-\u001f]/.test(clean)) throw new HttpError(400, `"name" must be at most ${MAX_DEVICE_NAME} characters without control characters`);
  return { ip, name: clean };
}

/**
 * One JSON file per day in DATA_DIR/usage, plus devices.json (IP to name).
 * Requests go into memory first. A short timer writes the changed days atomically.
 */
export class UsageStore {
  private readonly days = new Map<string, UsageRecord[]>();
  private readonly dirty = new Set<string>();
  private readonly devicesFile: AtomicJson;
  private names: Record<string, string> = {};
  private timer: NodeJS.Timeout | null = null;
  private lastPrunedDay = '';

  constructor(private readonly dir: string, private readonly keepDays: number) {
    mkdirSync(dir, { recursive: true });
    this.devicesFile = new AtomicJson(path.join(dir, DEVICES_FILE));
    this.names = this.readDevices();
  }

  private readDevices(): Record<string, string> {
    const raw = this.devicesFile.read();
    if (!isPlainObject(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter((pair): pair is [string, string] => isIP(pair[0]) !== 0 && typeof pair[1] === 'string'));
  }

  devices(): Record<string, string> {
    return { ...this.names };
  }

  /** The device label: the name the user gave to the IP, or the IP. */
  labelFor(ip: string): string {
    return this.names[ip] ?? ip;
  }

  async setDevice(ip: unknown, name: unknown): Promise<Record<string, string>> {
    const valid = validateDevice(ip, name);
    const next = { ...this.names };
    if (valid.name === '') delete next[valid.ip];
    else next[valid.ip] = valid.name;
    if (Object.keys(next).length > MAX_DEVICES) throw new HttpError(400, `At most ${MAX_DEVICES} device names`);
    await this.devicesFile.write(next);
    this.names = next;
    return this.devices();
  }

  private dayFile(day: string): string {
    return path.join(this.dir, `${day}.json`);
  }

  private loadDaySync(day: string): UsageRecord[] {
    const cached = this.days.get(day);
    if (cached) return cached;
    let records: UsageRecord[] = [];
    if (existsSync(this.dayFile(day))) {
      try {
        records = parseDayFile(readFileSync(this.dayFile(day), 'utf8'));
      } catch (error) {
        // Keep the unreadable file: a write now would replace it. The records of this day stay in memory only.
        console.warn(`Usage: cannot read ${this.dayFile(day)} (${error instanceof Error ? error.message : String(error)}).`);
      }
    }
    this.days.set(day, records);
    return records;
  }

  /** Called for every logged request. Management calls are skipped. */
  record(entry: LogEntry): void {
    if (!isUsageEntry(entry)) return;
    const record = toUsageRecord(entry, this.labelFor(entry.ip));
    const parsed = new Date(record.time);
    const day = dayKey(Number.isNaN(parsed.getTime()) ? new Date() : parsed);
    this.loadDaySync(day).push(record);
    this.dirty.add(day);
    this.scheduleFlush();
    if (day !== this.lastPrunedDay) {
      this.lastPrunedDay = day;
      void this.prune(new Date()).catch((error: unknown) => console.warn(`Usage: prune failed (${error instanceof Error ? error.message : String(error)}).`));
    }
  }

  private scheduleFlush(): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch((error: unknown) => console.warn(`Usage: write failed (${error instanceof Error ? error.message : String(error)}).`));
    }, FLUSH_DELAY_MS);
    this.timer.unref();
  }

  /** Writes the changed days now. The server calls this when it stops. */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const days = [...this.dirty];
    this.dirty.clear();
    await Promise.all(days.map((day) => writeFileAtomic(this.dayFile(day), JSON.stringify({ date: day, records: this.days.get(day) ?? [] }))))
      .catch((error: unknown) => {
        days.forEach((day) => this.dirty.add(day));
        throw error;
      });
  }

  private async loadDay(day: string): Promise<UsageRecord[]> {
    const cached = this.days.get(day);
    if (cached) return cached;
    try {
      return parseDayFile(await readFile(this.dayFile(day), 'utf8'));
    } catch {
      return [];
    }
  }

  /** Records of the days from..to (YYYY-MM-DD, both included). */
  async range(from: string, to: string): Promise<UsageRecord[]> {
    const start = parseDay(from);
    const end = parseDay(to);
    if (start === null || end === null) throw new HttpError(400, 'from and to must be dates like 2026-12-04');
    if (start > end) throw new HttpError(400, 'from must not be after to');
    const count = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
    if (count > MAX_RANGE_DAYS) throw new HttpError(400, `The range is at most ${MAX_RANGE_DAYS} days`);
    const keys = Array.from({ length: count }, (_, index) => dayKey(addDays(start, index)));
    return (await Promise.all(keys.map((day) => this.loadDay(day)))).flat();
  }

  async storedDays(): Promise<string[]> {
    const names = await readdir(this.dir).catch(() => []);
    return names.filter((name) => DAY_FILE.test(name)).map((name) => name.slice(0, -'.json'.length)).sort();
  }

  /** Every stored record. Used for the last use date of each model. */
  async all(): Promise<UsageRecord[]> {
    const days = [...new Set([...(await this.storedDays()), ...this.days.keys()])];
    return (await Promise.all(days.map((day) => this.loadDay(day)))).flat();
  }

  /** Deletes the day files that are older than keepDays. Returns the deleted days. */
  async prune(now: Date): Promise<string[]> {
    const oldest = dayKey(addDays(now, -this.keepDays));
    const doomed = [...new Set([...(await this.storedDays()), ...this.days.keys()])].filter((day) => day < oldest).sort();
    await Promise.all(doomed.map((day) => rm(this.dayFile(day), { force: true })));
    for (const day of doomed) {
      this.days.delete(day);
      this.dirty.delete(day);
    }
    return doomed;
  }
}
