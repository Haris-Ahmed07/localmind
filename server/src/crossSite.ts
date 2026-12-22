import os from 'node:os';
import type { Request, RequestHandler } from 'express';
import { extractKey, safeEqual } from './auth.js';
import { HttpError } from './errors.js';
import { lanAddresses } from './network.js';

const CHANGING_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Generation endpoints stay open to other sites and tools. They change no settings.
const GENERATION_PATHS: ReadonlySet<string> = new Set(['/agent/api/chat', '/agent/v1/chat/completions']);
const FIXED_HOSTS = ['localhost', '127.0.0.1', '::1'];

/** The ALLOWED_HOSTS list: names or addresses, comma separated, without ports. */
export function parseAllowedHosts(raw: string | undefined): string[] {
  return (raw ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
}

/** The host part of a Host header or an origin host. `[::1]:3000` gives `::1`. */
export function hostnameOf(hostHeader: string): string {
  const value = hostHeader.trim().toLowerCase();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? value.slice(1) : value.slice(1, end);
  }
  return value.split(':')[0] ?? '';
}

export interface CrossSiteOptions {
  apiKey: string | null;
  /** From ALLOWED_HOSTS. */
  extraHosts: string[];
  /** Names of this PC. Tests replace it. */
  localHosts?: () => string[];
}

const defaultLocalHosts = (): string[] => {
  const name = os.hostname().toLowerCase();
  return [...FIXED_HOSTS, ...lanAddresses(), name, `${name}.local`];
};

const hasValidKey = (req: Request, apiKey: string | null): boolean => {
  const provided = extractKey(req);
  return apiKey !== null && provided !== null && safeEqual(provided, apiKey);
};

/** The origin host is not the host that was asked. A page of another site sent the request. */
const isCrossOrigin = (req: Request): boolean => {
  const origin = req.get('origin');
  if (origin === undefined) return false;
  try {
    return new URL(origin).host.toLowerCase() !== (req.get('host') ?? '').toLowerCase();
  } catch {
    return true;
  }
};

/**
 * Stops other websites from changing settings through the browser of the user.
 * Two checks for POST, PUT, PATCH and DELETE: the Origin must match the Host, and the Host must be a name of this server (DNS rebinding).
 * A valid API key skips both: a website cannot know it.
 */
export function createCrossSiteGuard({ apiKey, extraHosts, localHosts = defaultLocalHosts }: CrossSiteOptions): RequestHandler {
  return (req, _res, next) => {
    if (!CHANGING_METHODS.has(req.method) || GENERATION_PATHS.has(req.baseUrl + req.path) || hasValidKey(req, apiKey)) {
      next();
      return;
    }
    if (isCrossOrigin(req)) {
      next(new HttpError(403, 'Blocked: this request came from another website'));
      return;
    }
    const host = hostnameOf(req.get('host') ?? '');
    if (!new Set([...localHosts(), ...extraHosts]).has(host)) {
      next(new HttpError(403, 'Blocked: unknown host name. Add it to ALLOWED_HOSTS in .env to allow it.'));
      return;
    }
    next();
  };
}
