import { connect } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { decideProxyRequest, GuardProxy } from './guardProxy.js';

const TOKEN = 'secret-token';
const auth = (token = TOKEN): string => `Basic ${Buffer.from(`guard:${token}`).toString('base64')}`;
const dns: Record<string, string[]> = { 'example.com': ['93.184.216.34'], 'rebind.test': ['10.0.0.5'], 'mixed.test': ['93.184.216.34', '192.168.1.2'] };
const resolve = (host: string): Promise<string[]> => Promise.resolve(dns[host] ?? []);
const decide = (host: string, port: number, authorization: string | null = auth()): ReturnType<typeof decideProxyRequest> =>
  decideProxyRequest({ authorization: authorization ?? undefined, token: TOKEN, host, port }, resolve);

describe('decideProxyRequest', () => {
  it('allows a public host and returns the checked address', async () => {
    expect(await decide('example.com', 443)).toEqual({ allow: true, address: '93.184.216.34' });
    expect(await decide('93.184.216.34', 80)).toEqual({ allow: true, address: '93.184.216.34' });
  });

  it('blocks private, loopback, metadata and mixed answers', async () => {
    for (const host of ['rebind.test', 'mixed.test', '127.0.0.1', '[::1]', '169.254.169.254', '192.168.100.1']) {
      expect(await decide(host, 443)).toMatchObject({ allow: false, status: 403 });
    }
  });

  it('blocks other ports and unknown hosts', async () => {
    expect(await decide('example.com', 22)).toMatchObject({ allow: false, status: 403 });
    expect(await decide('nothing.test', 443)).toMatchObject({ allow: false, status: 403 });
  });

  it('asks for the token first', async () => {
    expect(await decide('example.com', 443, null)).toMatchObject({ allow: false, status: 407 });
    expect(await decide('example.com', 443, auth('wrong'))).toMatchObject({ allow: false, status: 407 });
  });
});

describe('GuardProxy', () => {
  let proxy: GuardProxy | null = null;
  afterEach(async () => {
    await proxy?.stop();
    proxy = null;
  });

  function send(port: number, request: string): Promise<string> {
    return new Promise((done, fail) => {
      const socket = connect(port, '127.0.0.1', () => socket.write(request));
      let reply = '';
      socket.on('data', (chunk) => { reply += chunk.toString(); });
      socket.on('close', () => done(reply));
      socket.on('error', fail);
    });
  }

  it('refuses a CONNECT to a loopback address', async () => {
    proxy = await GuardProxy.start(resolve);
    const { password } = proxy.credentials;
    const header = `Basic ${Buffer.from(`guard:${password}`).toString('base64')}`;
    const reply = await send(proxy.port, `CONNECT 127.0.0.1:${proxy.port} HTTP/1.1\r\nHost: 127.0.0.1\r\nProxy-Authorization: ${header}\r\n\r\n`);
    expect(reply).toMatch(/^HTTP\/1\.1 403 /);
  });

  it('asks for credentials when the token is missing', async () => {
    proxy = await GuardProxy.start(resolve);
    const reply = await send(proxy.port, 'CONNECT example.com:443 HTTP/1.1\r\nHost: example.com\r\n\r\n');
    expect(reply).toMatch(/^HTTP\/1\.1 407 /);
  });
});
