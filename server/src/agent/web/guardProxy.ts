import { randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { connect, isIP, type Socket } from 'node:net';
import { isBlockedAddress } from '../tools/ssrf.js';
import { resolveHost, type Resolver } from './netGuard.js';

const ALLOWED_PORTS: ReadonlySet<number> = new Set([80, 443]);
const MAX_TUNNELS = 64;
const IDLE_TIMEOUT_MS = 30_000;
const PROXY_USER = 'guard';
/** Marks a refusal, so the browser code can tell a block from a network error. */
export const GUARD_HEADER = 'x-ai-server-guard';
const HOP_HEADERS = ['proxy-authorization', 'proxy-connection', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade'];

export interface ProxyCredentials {
  server: string;
  username: string;
  password: string;
}

export type ProxyDecision =
  | { allow: true; address: string }
  | { allow: false; status: 403 | 407; reason: string };

export interface ProxyRequestInfo {
  /** Value of the Proxy-Authorization header. */
  authorization: string | undefined;
  token: string;
  host: string;
  port: number;
}

function tokenMatches(authorization: string | undefined, token: string): boolean {
  const match = /^Basic\s+(\S+)$/i.exec(authorization ?? '');
  if (match === null) return false;
  const given = Buffer.from(Buffer.from(match[1] ?? '', 'base64').toString('utf8'));
  const expected = Buffer.from(`${PROXY_USER}:${token}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Decides one proxy request. The token comes first, then the port, then the address.
 * The host is resolved once. The caller connects to the returned address, never to the name.
 */
export async function decideProxyRequest(info: ProxyRequestInfo, resolve: Resolver): Promise<ProxyDecision> {
  if (!tokenMatches(info.authorization, info.token)) return { allow: false, status: 407, reason: 'Proxy authentication required' };
  if (!ALLOWED_PORTS.has(info.port)) return { allow: false, status: 403, reason: 'Port not allowed' };
  const host = info.host.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) !== 0 ? [host] : await resolve(host).catch(() => []);
  const first = addresses[0];
  if (first === undefined) return { allow: false, status: 403, reason: 'Host cannot be resolved' };
  if (addresses.some(isBlockedAddress)) return { allow: false, status: 403, reason: 'Address is private, local or reserved' };
  return { allow: true, address: first };
}

function parseAuthority(authority: string): { host: string; port: number } | null {
  try {
    const url = new URL(`http://${authority}`);
    return url.hostname === '' ? null : { host: url.hostname, port: Number(url.port || 80) };
  } catch {
    return null;
  }
}

const isLoopback = (address: string | undefined): boolean => address === '127.0.0.1' || address === '::ffff:127.0.0.1';

function refuse(socket: Socket, status: number, reason: string): void {
  const challenge = status === 407 ? 'Proxy-Authenticate: Basic realm="guard"\r\n' : '';
  socket.end(`HTTP/1.1 ${status} ${reason}\r\n${challenge}${GUARD_HEADER}: blocked\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/**
 * A local proxy for Chromium. It checks every target address and connects to the checked IP,
 * so DNS rebinding cannot reach a private address. It accepts only local clients with the launch token.
 */
export class GuardProxy {
  private readonly token = randomBytes(24).toString('hex');
  private readonly sockets = new Set<Socket>();
  private tunnels = 0;
  private readonly server = http.createServer((req, res) => void this.handleHttp(req, res));

  private constructor(private readonly resolve: Resolver) {
    this.server.on('connection', (socket) => {
      if (!isLoopback(socket.remoteAddress)) return void socket.destroy();
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    this.server.on('connect', (req, socket: Socket, head) => void this.handleConnect(req, socket, head));
  }

  static async start(resolve: Resolver = resolveHost): Promise<GuardProxy> {
    const proxy = new GuardProxy(resolve);
    await new Promise<void>((done, fail) => {
      proxy.server.once('error', fail);
      proxy.server.listen(0, '127.0.0.1', done);
    });
    return proxy;
  }

  get port(): number {
    const address = this.server.address();
    return typeof address === 'object' && address !== null ? address.port : 0;
  }

  /** Playwright's proxy option. */
  get credentials(): ProxyCredentials {
    return { server: `http://127.0.0.1:${this.port}`, username: PROXY_USER, password: this.token };
  }

  async stop(): Promise<void> {
    this.sockets.forEach((socket) => socket.destroy());
    await new Promise<void>((done) => this.server.close(() => done()));
  }

  private async handleConnect(req: http.IncomingMessage, client: Socket, head: Buffer): Promise<void> {
    client.on('error', () => client.destroy());
    const target = parseAuthority(req.url ?? '');
    if (target === null) return refuse(client, 403, 'Bad target');
    const decision = await decideProxyRequest({ authorization: req.headers['proxy-authorization'], token: this.token, host: target.host, port: target.port }, this.resolve);
    // The client may close while DNS resolves; its close event is then already gone.
    if (client.destroyed) return;
    if (!decision.allow) return refuse(client, decision.status, decision.reason);
    if (this.tunnels >= MAX_TUNNELS) return refuse(client, 503, 'Too many tunnels');
    this.tunnels++;
    const upstream = connect({ host: decision.address, port: target.port });
    const close = (): void => {
      client.destroy();
      upstream.destroy();
    };
    upstream.once('close', () => { this.tunnels--; });
    let established = false;
    upstream.on('error', () => (established ? close() : refuse(client, 502, 'Bad gateway')));
    client.on('close', close);
    client.setTimeout(IDLE_TIMEOUT_MS, close);
    upstream.setTimeout(IDLE_TIMEOUT_MS, close);
    upstream.once('connect', () => {
      established = true;
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const deny = (status: number, reason: string): void => {
      res.writeHead(status, { [GUARD_HEADER]: 'blocked', ...(status === 407 && { 'proxy-authenticate': 'Basic realm="guard"' }), connection: 'close' });
      res.end(reason);
    };
    let url: URL;
    try {
      url = new URL(req.url ?? '');
    } catch {
      return deny(403, 'Only absolute proxy requests are allowed');
    }
    if (url.protocol !== 'http:') return deny(403, 'Only http is proxied here');
    const decision = await decideProxyRequest({ authorization: req.headers['proxy-authorization'], token: this.token, host: url.hostname, port: Number(url.port || 80) }, this.resolve);
    // The client may leave during the lookup. Its 'close' event is gone then, so a counted tunnel would never end.
    if (res.destroyed || req.destroyed) return;
    if (!decision.allow) return deny(decision.status, decision.reason);
    if (this.tunnels >= MAX_TUNNELS) return deny(503, 'Too many requests');
    this.tunnels++;
    const headers = { ...req.headers };
    HOP_HEADERS.forEach((name) => delete headers[name]);
    const upstream = http.request({ host: decision.address, port: Number(url.port || 80), method: req.method, path: `${url.pathname}${url.search}`, headers }, (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(res);
    });
    const done = (): void => { this.tunnels--; };
    res.once('close', done);
    upstream.setTimeout(IDLE_TIMEOUT_MS, () => upstream.destroy());
    upstream.on('error', () => (res.headersSent ? res.destroy() : deny(502, 'Bad gateway')));
    req.on('aborted', () => upstream.destroy());
    req.pipe(upstream);
  }
}
