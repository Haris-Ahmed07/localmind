import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isBlockedAddress } from '../tools/ssrf.js';

export type Resolver = (hostname: string) => Promise<string[]>;

export const resolveHost: Resolver = async (hostname) => (await lookup(hostname, { all: true })).map((entry) => entry.address);

/**
 * Decides if the browser may load one request. Only http(s) to public addresses is allowed.
 * file://, chrome://, data:, private, loopback, link-local and metadata addresses are blocked.
 */
export async function allowRequest(rawUrl: string, resolve: Resolver = resolveHost): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol === 'about:' && rawUrl === 'about:blank') return true;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username !== '' || url.password !== '') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) !== 0 ? [host] : await resolve(host).catch(() => []);
  return addresses.length > 0 && !addresses.some(isBlockedAddress);
}
