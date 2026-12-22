import { X509Certificate } from 'node:crypto';
import { chmod, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { createCaRouter } from './caRouter.js';
import { ConfigError, loadHttpsConfig } from './config.js';
import { altNamesOf, ensureTls, namesOf, reissueReason, wantedNames } from './tls.js';

const dirs: string[] = [];
const servers: Server[] = [];
const tempDir = async (): Promise<string> => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ai-server-tls-'));
  dirs.push(dir);
  return dir;
};

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); })));
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('loadHttpsConfig', () => {
  const data = path.resolve('/project/data');

  it('is on at 3443 by default', () => {
    expect(loadHttpsConfig({}, data, 3000)).toEqual({ port: 3443, dir: path.join(data, 'tls') });
  });

  it('reads the port and the off switch', () => {
    expect(loadHttpsConfig({ HTTPS_PORT: ' 4443 ' }, data, 3000).port).toBe(4443);
    expect(loadHttpsConfig({ HTTPS_PORT: 'off' }, data, 3000).port).toBeNull();
  });

  it('rejects a bad port, or the same port as PORT', () => {
    expect(() => loadHttpsConfig({ HTTPS_PORT: 'x' }, data, 3000)).toThrow(ConfigError);
    expect(() => loadHttpsConfig({ HTTPS_PORT: '70000' }, data, 3000)).toThrow(/HTTPS_PORT/);
    expect(() => loadHttpsConfig({ HTTPS_PORT: '3000' }, data, 3000)).toThrow(/differ/);
  });
});

describe('wantedNames', () => {
  it('lists localhost, the host name and the IPv4 addresses once, sorted', () => {
    const wanted = wantedNames(['192.168.1.20', '10.0.0.5', '192.168.1.20', 'fe80::1'], 'MyPC');
    expect(wanted.dns).toEqual(['localhost', 'mypc', 'mypc.local']);
    expect(wanted.ips).toEqual(['10.0.0.5', '127.0.0.1', '192.168.1.20']);
  });

  it('turns the names into SAN entries', () => {
    const entries = altNamesOf(wantedNames(['192.168.1.20'], 'pc'));
    expect(entries).toContainEqual({ type: 2, value: 'pc.local' });
    expect(entries).toContainEqual({ type: 7, ip: '192.168.1.20' });
  });
});

describe('ensureTls', () => {
  it('makes a CA and a server certificate that the CA signed, with the right names', async () => {
    const dir = await tempDir();
    const tls = await ensureTls(dir, ['192.168.1.20'], 'testpc');
    const ca = new X509Certificate(tls.caCert);
    const server = new X509Certificate(tls.cert);
    expect(ca.ca).toBe(true);
    expect(server.ca).toBe(false);
    expect(server.verify(ca.publicKey)).toBe(true);
    expect(server.checkIssued(ca)).toBe(true);
    expect(namesOf(server)).toEqual(wantedNames(['192.168.1.20'], 'testpc'));
    expect(new Date(ca.validTo).getTime()).toBeGreaterThan(Date.now() + 9 * 365 * 24 * 3600 * 1000);
    expect(new Date(server.validTo).getTime()).toBeLessThan(Date.now() + 826 * 24 * 3600 * 1000);
    expect(server.checkHost('192.168.1.20')).toBeUndefined();
    expect(server.checkIP('192.168.1.20')).toBe('192.168.1.20');
  });

  it('keeps both files on a second start with the same addresses', async () => {
    const dir = await tempDir();
    const first = await ensureTls(dir, ['192.168.1.20'], 'testpc');
    const second = await ensureTls(dir, ['192.168.1.20'], 'testpc');
    expect(second).toEqual(first);
  });

  it('makes a new server certificate, with the same CA, when the LAN addresses change', async () => {
    const dir = await tempDir();
    const first = await ensureTls(dir, ['192.168.1.20'], 'testpc');
    const second = await ensureTls(dir, ['10.0.0.9'], 'testpc');
    expect(second.cert).not.toBe(first.cert);
    expect(second.caCert).toBe(first.caCert);
    expect(namesOf(new X509Certificate(second.cert)).ips).toEqual(['10.0.0.9', '127.0.0.1']);
    expect(new X509Certificate(second.cert).verify(new X509Certificate(first.caCert).publicKey)).toBe(true);
  });

  it('keeps the keys private on Linux and macOS', async () => {
    if (process.platform === 'win32') return;
    const dir = await tempDir();
    await ensureTls(dir, [], 'testpc');
    for (const name of ['ca.key', 'server.key']) expect((await stat(path.join(dir, name))).mode & 0o077).toBe(0);
    expect((await readdir(dir)).sort()).toEqual(['ca.crt', 'ca.key', 'server.crt', 'server.key']);
  });

  it('tightens a CA key that is too open on every start', async () => {
    if (process.platform === 'win32') return;
    const dir = await tempDir();
    await ensureTls(dir, [], 'testpc');
    await chmod(path.join(dir, 'ca.key'), 0o644);
    await ensureTls(dir, [], 'testpc');
    expect((await stat(path.join(dir, 'ca.key'))).mode & 0o077).toBe(0);
  });
});

describe('reissueReason', () => {
  it('has a reason for each case and null for a good certificate', async () => {
    const dir = await tempDir();
    const now = new Date();
    const tls = await ensureTls(dir, ['192.168.1.20'], 'testpc', now);
    const ca = new X509Certificate(tls.caCert);
    const server = new X509Certificate(tls.cert);
    const wanted = wantedNames(['192.168.1.20'], 'testpc');
    expect(reissueReason(server, ca, wanted, now)).toBeNull();
    expect(reissueReason(null, ca, wanted, now)).toMatch(/no certificate/);
    expect(reissueReason(server, ca, wantedNames(['192.168.1.21'], 'testpc'), now)).toMatch(/changed/);
    expect(reissueReason(server, ca, wantedNames([], 'testpc'), now)).toMatch(/changed/);
    expect(reissueReason(server, ca, wantedNames(['192.168.1.20'], 'other'), now)).toMatch(/changed/);
    expect(reissueReason(server, ca, wanted, new Date(now.getTime() + 800 * 24 * 3600 * 1000))).toMatch(/expires/);
    expect(reissueReason(server, ca, wanted, new Date(now.getTime() - 24 * 3600 * 1000))).toMatch(/not valid yet/);
    const otherCa = new X509Certificate((await ensureTls(await tempDir(), [], 'x')).caCert);
    expect(reissueReason(server, otherCa, wanted, now)).toMatch(/not signed/);
  });
});

describe('GET /ca.crt', () => {
  async function start(): Promise<{ url: string; caKey: string; caCert: string }> {
    const dir = await tempDir();
    const tls = await ensureTls(dir, ['192.168.1.20'], 'testpc');
    const app = express();
    app.use(createCaRouter(tls.caCert));
    const server = createServer(app);
    servers.push(server);
    const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
    return { url: `http://127.0.0.1:${port}`, caKey: await readFile(path.join(dir, 'ca.key'), 'utf8'), caCert: tls.caCert };
  }

  it('serves the CA certificate with the right content type', async () => {
    const { url, caCert } = await start();
    const response = await fetch(`${url}/ca.crt`);
    expect(response.headers.get('content-type')).toBe('application/x-x509-ca-cert');
    expect(new X509Certificate(Buffer.from(await response.arrayBuffer())).fingerprint256).toBe(new X509Certificate(caCert).fingerprint256);
  });

  it('never serves the CA key, in any form', async () => {
    const { url, caKey } = await start();
    const body = Buffer.from(await (await fetch(`${url}/ca.crt`)).arrayBuffer());
    expect(body.toString('latin1')).not.toContain('PRIVATE KEY');
    expect(body.includes(Buffer.from(caKey))).toBe(false);
    for (const route of ['/ca.key', '/tls/ca.key', '/server.key', '/data/tls/ca.key']) expect((await fetch(`${url}${route}`)).status).toBe(404);
  });
});
