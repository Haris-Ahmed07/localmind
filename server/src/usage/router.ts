import express, { Router } from 'express';
import { HttpError } from '../errors.js';
import { ollamaGet } from '../ollama.js';
import { isPlainObject } from '../presets.js';
import { aggregate, isGroupBy } from './aggregate.js';
import { addDays, dayKey, parseDay, type UsageRecord } from './record.js';
import type { UsageStore } from './store.js';

const DEFAULT_DAYS = 30;
const LATEST_TAG = ':latest';

export interface ModelDiskRow {
  name: string;
  sizeBytes: number;
  modifiedAt: string | null;
  lastUsed: string | null;
  totalTokens: number;
  requests: number;
}

function queryText(raw: unknown, name: string): string | null {
  if (raw === undefined) return null;
  if (typeof raw !== 'string') throw new HttpError(400, `"${name}" must be a single value`);
  return raw;
}

/** from and to are local days. The default is the last 30 days. */
export function parseRange(query: Record<string, unknown>, now: Date): { from: string; to: string } {
  const toText = queryText(query.to, 'to');
  const fromText = queryText(query.from, 'from');
  const toDate = toText === null ? now : parseDay(toText);
  if (toDate === null) throw new HttpError(400, 'to must be a date like 2026-12-04');
  const fromDate = fromText === null ? addDays(toDate, -(DEFAULT_DAYS - 1)) : parseDay(fromText);
  if (fromDate === null) throw new HttpError(400, 'from must be a date like 2026-12-04');
  return { from: dayKey(fromDate), to: dayKey(toDate) };
}

/** Ollama lists "qwen3" as "qwen3:latest". Compare on that form. */
const canonicalModel = (name: string): string => (name.includes(':') ? name : `${name}${LATEST_TAG}`);

function lastUse(records: readonly UsageRecord[]): Map<string, { lastUsed: string; totalTokens: number; requests: number }> {
  const result = new Map<string, { lastUsed: string; totalTokens: number; requests: number }>();
  for (const record of records) {
    if (record.model === null || record.status >= 400) continue;
    const key = canonicalModel(record.model);
    const current = result.get(key) ?? { lastUsed: record.time, totalTokens: 0, requests: 0 };
    result.set(key, {
      lastUsed: record.time > current.lastUsed ? record.time : current.lastUsed,
      totalTokens: current.totalTokens + (record.cacheHit ? 0 : (record.promptTokens ?? 0) + (record.outputTokens ?? 0)),
      requests: current.requests + 1,
    });
  }
  return result;
}

export function modelDiskRows(tags: unknown, records: readonly UsageRecord[]): ModelDiskRow[] {
  const used = lastUse(records);
  const models = isPlainObject(tags) && Array.isArray(tags.models) ? tags.models.filter(isPlainObject) : [];
  return models.flatMap((model): ModelDiskRow[] => {
    if (typeof model.name !== 'string') return [];
    const use = used.get(canonicalModel(model.name));
    return [{
      name: model.name,
      sizeBytes: typeof model.size === 'number' ? model.size : 0,
      modifiedAt: typeof model.modified_at === 'string' ? model.modified_at : null,
      lastUsed: use?.lastUsed ?? null,
      totalTokens: use?.totalTokens ?? 0,
      requests: use?.requests ?? 0,
    }];
  });
}

export function createUsageRouter(usage: UsageStore, ollamaUrl: string): Router {
  const router = Router();

  router.get('/usage', async (req, res) => {
    const groupBy: unknown = req.query.groupBy ?? 'day';
    if (!isGroupBy(groupBy)) throw new HttpError(400, 'groupBy must be day, model, device or endpoint');
    const { from, to } = parseRange(req.query, new Date());
    const report = aggregate(await usage.range(from, to), groupBy, (ip) => usage.labelFor(ip));
    res.json({ from, to, ...report });
  });

  router.get('/usage/models-disk', async (_req, res) => {
    const tags = await ollamaGet(ollamaUrl, '/api/tags');
    if (tags === null) throw new HttpError(502, `Ollama is not reachable at ${ollamaUrl}`);
    res.json({ models: modelDiskRows(tags, await usage.all()) });
  });

  router.get('/usage/devices', async (_req, res) => {
    const records = await usage.range(dayKey(addDays(new Date(), -DEFAULT_DAYS)), dayKey(new Date()));
    const seen = [...new Set(records.map((record) => record.ip))];
    res.json({ names: usage.devices(), seen });
  });

  router.put('/usage/devices/:ip', express.json({ limit: '4kb' }), async (req, res) => {
    const name: unknown = isPlainObject(req.body) ? req.body.name : undefined;
    res.json({ names: await usage.setDevice(req.params.ip, name) });
  });

  return router;
}
