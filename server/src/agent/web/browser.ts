import { existsSync } from 'node:fs';
import type { Browser } from 'playwright';
import { allowRequest, resolveHost, type Resolver } from './netGuard.js';
import { GUARD_HEADER, GuardProxy, type ProxyCredentials } from './guardProxy.js';
import { BlockedUrlError, ToolError } from '../tools/types.js';

export type BrowserStatus = 'installed' | 'missing';

export interface RenderedPage {
  html: string;
  finalUrl: string;
}

export interface RenderOptions {
  /** Navigation timeout. Default: PAGE_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Wait up to SELECTOR_WAIT_MS for this selector instead of for an idle network. */
  waitForSelector?: string;
}

/** What the search and read code needs from the browser. Tests replace it. */
export interface BrowserPort {
  status(): Promise<BrowserStatus>;
  /** Loads a public page in a page of its own and returns the HTML after scripts ran. */
  render(url: string, signal: AbortSignal, options?: RenderOptions): Promise<RenderedPage>;
  close(): Promise<void>;
}

const IDLE_CLOSE_MS = 5 * 60_000;
const MAX_PAGES = 3;
const PAGE_TIMEOUT_MS = 15_000;
const SETTLE_MS = 2_500;
const SELECTOR_WAIT_MS = 5_000;
const BLOCKED_RESOURCES: ReadonlySet<string> = new Set(['image', 'font', 'media']);
const BLOCKED_MESSAGE = 'Blocked: this address is private, local or reserved';
// Chromium reports a refused CONNECT with this error.
const TUNNEL_REFUSED = /ERR_TUNNEL_CONNECTION_FAILED/;
/** A page text above this is cut. */
const MAX_HTML_CHARS = 5 * 1024 * 1024;
// No WebRTC leaks of local addresses or UDP outside a proxy.
const CHROMIUM_ARGS = ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-features=WebRtcHideLocalIpsWithMdns'];
// A normal desktop Chrome string. It carries no personal data.
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const BROWSER_MISSING_HINT = 'Chromium is not installed. Run "npm run setup:browser" once. Web search uses HTTP only until then.';

/** Lets at most `limit` jobs run at once. */
class Gate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await job();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}

export interface BrowserManagerDeps {
  resolve: Resolver;
  /** True when the Chromium file exists. */
  installed: () => Promise<boolean>;
  /** Starts Chromium behind the given guard proxy. */
  launch: (proxy: ProxyCredentials) => Promise<Browser>;
  setTimer: (callback: () => void, ms: number) => NodeJS.Timeout;
}

async function chromiumInstalled(): Promise<boolean> {
  try {
    const { chromium } = await import('playwright');
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

async function launchChromium(proxy: ProxyCredentials): Promise<Browser> {
  const { chromium } = await import('playwright');
  // The chromium channel is the full Chromium in headless mode. It is the file that status() checks.
  // <-loopback> sends localhost through the proxy too, where it is refused.
  return chromium.launch({ channel: 'chromium', headless: true, args: CHROMIUM_ARGS, proxy: { ...proxy, bypass: '<-loopback>' } });
}

const defaultDeps: BrowserManagerDeps = { resolve: resolveHost, installed: chromiumInstalled, launch: launchChromium, setTimer: setTimeout };

/** One shared headless Chromium. It starts at the first use and closes after 5 minutes without use. */
export class BrowserManager implements BrowserPort {
  private browser: Promise<Browser> | null = null;
  private proxy: GuardProxy | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly gate = new Gate(MAX_PAGES);
  private running = 0;

  constructor(private readonly deps: BrowserManagerDeps = defaultDeps) {}

  async status(): Promise<BrowserStatus> {
    return (await this.deps.installed()) ? 'installed' : 'missing';
  }

  private start(): Promise<Browser> {
    if (this.browser === null) {
      const launching = GuardProxy.start(this.deps.resolve).then(async (proxy) => {
        this.proxy = proxy;
        return this.deps.launch(proxy.credentials);
      });
      this.browser = launching;
      const reset = (): void => {
        if (this.browser !== launching) return;
        this.browser = null;
        void this.stopProxy();
      };
      launching.then((browser) => browser.on('disconnected', reset), reset);
    }
    return this.browser;
  }

  private scheduleIdleClose(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = this.deps.setTimer(() => { if (this.running === 0) void this.close(); }, IDLE_CLOSE_MS);
    this.idleTimer.unref();
  }

  private async stopProxy(): Promise<void> {
    const proxy = this.proxy;
    this.proxy = null;
    await proxy?.stop().catch(() => undefined);
  }

  async render(url: string, signal: AbortSignal, options: RenderOptions = {}): Promise<RenderedPage> {
    if (!(await allowRequest(url, this.deps.resolve))) throw new BlockedUrlError(BLOCKED_MESSAGE);
    if (!(await this.status().then((s) => s === 'installed'))) throw new ToolError(BROWSER_MISSING_HINT);
    return this.gate.run(async () => {
      this.running++;
      try {
        return await this.renderPage(url, signal, options);
      } finally {
        this.running--;
        this.scheduleIdleClose();
      }
    });
  }

  private async renderPage(url: string, signal: AbortSignal, options: RenderOptions): Promise<RenderedPage> {
    const browser = await this.start().catch((error: unknown) => {
      throw new ToolError(`The browser could not start: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
    });
    // A new context per page: no cookies or storage are shared between pages.
    const context = await browser.newContext({ userAgent: USER_AGENT, serviceWorkers: 'block', acceptDownloads: false });
    const abort = (): void => void context.close().catch(() => undefined);
    try {
      // Checked before the listener: an abort that came earlier would never fire it.
      signal.throwIfAborted();
      signal.addEventListener('abort', abort, { once: true });
      // Pages get no WebSocket. It would open a connection the guard cannot see.
      await context.routeWebSocket('**', (ws) => void ws.close());
      // Only the proxy opens connections. It checks each address. Here, only the cheap types are dropped.
      await context.route('**/*', (route) => {
        const request = route.request();
        const scheme = new URL(request.url()).protocol;
        const drop = BLOCKED_RESOURCES.has(request.resourceType()) || (scheme !== 'http:' && scheme !== 'https:');
        return (drop ? route.abort() : route.continue()).catch(() => undefined);
      });
      const page = await context.newPage();
      const timeout = options.timeoutMs ?? PAGE_TIMEOUT_MS;
      page.setDefaultTimeout(timeout);
      try {
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
        if (response?.headers()[GUARD_HEADER] === 'blocked') throw new BlockedUrlError(BLOCKED_MESSAGE);
      } catch (error) {
        if (error instanceof Error && TUNNEL_REFUSED.test(error.message)) throw new BlockedUrlError(BLOCKED_MESSAGE);
        throw error;
      }
      if (options.waitForSelector !== undefined) await page.waitForSelector(options.waitForSelector, { timeout: SELECTOR_WAIT_MS }).catch(() => undefined);
      else await page.waitForLoadState('networkidle', { timeout: SETTLE_MS }).catch(() => undefined);
      const html = await page.content();
      return { html: html.length > MAX_HTML_CHARS ? html.slice(0, MAX_HTML_CHARS) : html, finalUrl: page.url() };
    } finally {
      signal.removeEventListener('abort', abort);
      await context.close().catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const pending = this.browser;
    this.browser = null;
    if (pending !== null) await pending.then((browser) => browser.close(), () => undefined);
    await this.stopProxy();
  }
}
