import { lookup as dnsLookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { BlockedUrlError, ToolError } from './types.js';

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_FETCH_BYTES = 2 * 1024 * 1024;

function ipv4Blocked(address: string): boolean {
  const [a = 0, b = 0, c = 0] = address.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) || // TEST-NET-1
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224
  );
}

/** Expands an IPv6 address into eight 16-bit groups. */
function ipv6Groups(address: string): number[] {
  let text = address.toLowerCase().split('%')[0] ?? '';
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(text)?.[1];
  if (tail) {
    const [a = 0, b = 0, c = 0, d = 0] = tail.split('.').map(Number);
    text = `${text.slice(0, -tail.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = '', rest] = text.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = rest === undefined || rest === '' ? [] : rest.split(':');
  const fill = rest === undefined ? [] : Array<string>(8 - left.length - right.length).fill('0');
  return [...left, ...fill, ...right].map((group) => parseInt(group || '0', 16));
}

function ipv6Blocked(address: string): boolean {
  const g = ipv6Groups(address);
  const embeddedV4 = `${(g[6] ?? 0) >> 8}.${(g[6] ?? 0) & 255}.${(g[7] ?? 0) >> 8}.${(g[7] ?? 0) & 255}`;
  const first = g[0] ?? 0;
  const allZeroBefore6 = g.slice(0, 5).every((n) => n === 0);
  if (g.every((n) => n === 0)) return true; // ::
  if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return true; // ::1
  if (allZeroBefore6 && (g[5] === 0xffff || g[5] === 0)) return ipv4Blocked(embeddedV4); // ::ffff:a.b.c.d and ::a.b.c.d
  if (first === 0x64 && g[1] === 0xff9b) return ipv4Blocked(embeddedV4); // NAT64
  if (first === 0x2002) return ipv4Blocked(`${(g[1] ?? 0) >> 8}.${(g[1] ?? 0) & 255}.${(g[2] ?? 0) >> 8}.${(g[2] ?? 0) & 255}`); // 6to4 holds the v4 address in bits 16-47
  if (first === 0x2001 && g[1] === 0) return true; // Teredo
  // unique local (fd00:ec2::254 too), link-local, site-local (deprecated), multicast
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xffc0) === 0xfec0 || (first & 0xff00) === 0xff00;
}

/** True for loopback, private, link-local, metadata, multicast and reserved addresses. Unparsable input counts as blocked. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return ipv4Blocked(address);
  if (family === 6) return ipv6Blocked(address);
  return true;
}

export interface RawResponse {
  status: number;
  contentType: string;
  location: string | null;
  body: Buffer;
}

export interface FetchDeps {
  resolve: (hostname: string) => Promise<string[]>;
  /** Connects to the given, already checked address. */
  request: (url: URL, address: string, signal: AbortSignal) => Promise<RawResponse>;
}

async function resolveAll(hostname: string): Promise<string[]> {
  const results = await dnsLookup(hostname, { all: true });
  return results.map((entry) => entry.address);
}

type LookupCallback = (error: Error | null, address: string | { address: string; family: number }[], family?: number) => void;

/** Node 20+ calls lookup with { all: true } (autoSelectFamily) and expects an array then. */
export function pinnedLookup(address: string): (host: string, options: { all?: boolean }, callback: LookupCallback) => void {
  return (_host, options, callback) => {
    const family = isIP(address);
    if (options.all) callback(null, [{ address, family }]);
    else callback(null, address, family);
  };
}

export function requestPinned(url: URL, address: string, signal: AbortSignal): Promise<RawResponse> {
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.request(
      url,
      {
        method: 'GET',
        signal,
        headers: { 'user-agent': 'ai-server-fetch/1.0', accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.1' },
        // The address was checked. Connecting to it directly closes the DNS rebinding gap.
        lookup: pinnedLookup(address),
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_FETCH_BYTES) {
            request.destroy(new ToolError('The page is larger than 2 MB'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            contentType: String(response.headers['content-type'] ?? ''),
            location: typeof response.headers.location === 'string' ? response.headers.location : null,
            body: Buffer.concat(chunks),
          }),
        );
        response.on('error', reject);
      },
    );
    request.on('error', reject);
    request.end();
  });
}

export const defaultFetchDeps: FetchDeps = { resolve: resolveAll, request: requestPinned };

async function checkedAddress(url: URL, deps: FetchDeps): Promise<string> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BlockedUrlError('Only http and https URLs are allowed');
  if (url.username !== '' || url.password !== '') throw new BlockedUrlError('URLs with a user name or password are not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) !== 0 ? [host] : await deps.resolve(host).catch(() => []);
  if (addresses.length === 0) throw new ToolError(`Cannot resolve "${host}"`);
  const blocked = addresses.find(isBlockedAddress);
  if (blocked !== undefined) throw new BlockedUrlError('Blocked: this address is private, local or reserved');
  return addresses[0] as string;
}

/** Fetches a public page. Each hop (also after a redirect, max 3) is resolved and checked before any connection. */
export async function fetchPublic(rawUrl: string, signal: AbortSignal, deps: FetchDeps = defaultFetchDeps): Promise<RawResponse> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ToolError('The URL is not valid');
  }
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const address = await checkedAddress(url, deps);
    const response = await deps.request(url, address, timeout);
    if (response.status >= 300 && response.status < 400 && response.location) {
      try {
        url = new URL(response.location, url);
      } catch {
        throw new ToolError('The server sent a bad redirect');
      }
      continue;
    }
    return response;
  }
  throw new ToolError(`Too many redirects (more than ${MAX_REDIRECTS})`);
}
