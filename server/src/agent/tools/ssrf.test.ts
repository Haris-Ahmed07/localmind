import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { fetchPublic, isBlockedAddress, pinnedLookup, requestPinned, type FetchDeps, type RawResponse } from './ssrf.js';

describe('isBlockedAddress', () => {
  it('blocks private, loopback, link-local and metadata IPv4', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255', '192.0.2.5', '198.51.100.7', '203.0.113.200']) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it('allows public IPv4', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '93.184.216.34']) expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it('blocks IPv6 loopback, local ranges and mapped private addresses', () => {
    for (const ip of ['::1', '::', 'fe80::1', 'fc00::1', 'fd00:ec2::254', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::a9fe:a9fe', 'fec0::1', 'febf::1', '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2002:7f00:1::1', '2002:a9fe:a9fe::', '2002:c000:0204::1']) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    expect(isBlockedAddress('2606:4700:4700::1111')).toBe(false);
    expect(isBlockedAddress('::ffff:8.8.8.8')).toBe(false);
    expect(isBlockedAddress('2002:0808:0808::1')).toBe(false); // 6to4 of 8.8.8.8
    expect(isBlockedAddress('2001:4860::1')).toBe(false);
  });

  it('treats junk as blocked', () => {
    expect(isBlockedAddress('not-an-ip')).toBe(true);
  });
});

const page = (extra: Partial<RawResponse> = {}): RawResponse => ({ status: 200, contentType: 'text/html', location: null, body: Buffer.from('ok'), ...extra });
const signal = new AbortController().signal;

function deps(routes: Record<string, RawResponse>, dns: Record<string, string[]>): FetchDeps & { connected: string[] } {
  const connected: string[] = [];
  return {
    connected,
    resolve: async (host) => dns[host] ?? [],
    request: async (url, address) => {
      connected.push(`${url.hostname}@${address}`);
      return routes[url.toString()] ?? page();
    },
  };
}

describe('fetchPublic', () => {
  it('blocks a literal loopback address before connecting', async () => {
    const d = deps({}, {});
    await expect(fetchPublic('http://127.0.0.1/', signal, d)).rejects.toThrow(/Blocked/);
    await expect(fetchPublic('http://[::1]/', signal, d)).rejects.toThrow(/Blocked/);
    expect(d.connected).toEqual([]);
  });

  it('blocks a name that resolves to a private address (also if only one answer is private)', async () => {
    const d = deps({}, { 'evil.test': ['8.8.8.8', '10.0.0.5'] });
    await expect(fetchPublic('http://evil.test/', signal, d)).rejects.toThrow(/Blocked/);
  });

  it('allows only http and https, and no credentials', async () => {
    const d = deps({}, { 'a.test': ['8.8.8.8'] });
    await expect(fetchPublic('file:///etc/passwd', signal, d)).rejects.toThrow(/http/);
    await expect(fetchPublic('http://user:pw@a.test/', signal, d)).rejects.toThrow(/user name/);
  });

  it('checks the target of a redirect again', async () => {
    const d = deps({ 'http://a.test/': page({ status: 302, location: 'http://169.254.169.254/latest/meta-data' }) }, { 'a.test': ['8.8.8.8'] });
    await expect(fetchPublic('http://a.test/', signal, d)).rejects.toThrow(/Blocked/);
    expect(d.connected).toEqual(['a.test@8.8.8.8']);
  });

  it('follows up to 3 redirects, not more', async () => {
    const routes: Record<string, RawResponse> = {};
    for (let i = 0; i < 6; i++) routes[`http://a.test/${i === 0 ? '' : i}`] = page({ status: 301, location: `/${i + 1}` });
    const d = deps(routes, { 'a.test': ['8.8.8.8'] });
    await expect(fetchPublic('http://a.test/', signal, d)).rejects.toThrow(/redirects/);
    const ok = deps({ 'http://a.test/': page({ status: 301, location: '/x' }), 'http://a.test/x': page({ body: Buffer.from('done') }) }, { 'a.test': ['8.8.8.8'] });
    expect((await fetchPublic('http://a.test/', signal, ok)).body.toString()).toBe('done');
  });
});

describe('requestPinned', () => {
  it('connects to the pinned address for a hostname that does not resolve', async () => {
    const server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/plain');
      res.end(`host=${req.headers.host ?? ''}`);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const response = await requestPinned(new URL(`http://pinned.invalid:${port}/`), '127.0.0.1', new AbortController().signal);
      expect(response.status).toBe(200);
      expect(response.body.toString()).toBe(`host=pinned.invalid:${port}`);
    } finally {
      server.close();
    }
  });
});

describe('pinnedLookup', () => {
  it('returns an array when all is set and a single address otherwise', () => {
    const lookup = pinnedLookup('93.184.216.34');
    lookup('x', { all: true }, (error, result) => expect([error, result]).toEqual([null, [{ address: '93.184.216.34', family: 4 }]]));
    lookup('x', {}, (error, result, family) => expect([error, result, family]).toEqual([null, '93.184.216.34', 4]));
  });
});
