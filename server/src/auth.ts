import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

// Hashing gives equal length buffers, so the compare time does not leak the key length.
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

export function extractKey(req: Request): string | null {
  const header = req.get('authorization');
  const bearer = header?.match(/^Bearer\s+(.+)$/i);
  if (bearer?.[1]) return bearer[1].trim();
  return req.get('x-api-key')?.trim() || null;
}

export function createAuth(apiKey: string | null): RequestHandler {
  return (req, res, next) => {
    if (apiKey === null || req.method === 'OPTIONS') {
      next();
      return;
    }
    const provided = extractKey(req);
    if (provided !== null && safeEqual(provided, apiKey)) {
      next();
      return;
    }
    res.status(401).json({ error: 'Unauthorized: missing or invalid API key' });
  };
}
