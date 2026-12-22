import type { Browser } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { BROWSER_MISSING_HINT, BrowserManager, type BrowserManagerDeps } from './browser.js';

const signal = new AbortController().signal;

function deps(installed: boolean, launch: BrowserManagerDeps['launch'] = () => Promise.reject(new Error('must not launch'))): BrowserManagerDeps {
  return { resolve: () => Promise.resolve(['93.184.216.34']), installed: () => Promise.resolve(installed), launch, setTimer: setTimeout };
}

describe('BrowserManager', () => {
  it('reports the install state', async () => {
    expect(await new BrowserManager(deps(true)).status()).toBe('installed');
    expect(await new BrowserManager(deps(false)).status()).toBe('missing');
  });

  it('says how to install Chromium when it is missing, and does not launch', async () => {
    const launch = vi.fn<BrowserManagerDeps['launch']>();
    await expect(new BrowserManager(deps(false, launch)).render('https://example.com/', signal)).rejects.toThrow(BROWSER_MISSING_HINT);
    expect(launch).not.toHaveBeenCalled();
  });

  it('blocks private addresses before it starts the browser', async () => {
    const launch = vi.fn<BrowserManagerDeps['launch']>();
    const manager = new BrowserManager(deps(true, launch));
    await expect(manager.render('http://169.254.169.254/', signal)).rejects.toThrow(/Blocked/);
    await expect(manager.render('file:///etc/passwd', signal)).rejects.toThrow(/Blocked/);
    expect(launch).not.toHaveBeenCalled();
  });

  it('reports a launch failure clearly and can close without a browser', async () => {
    const manager = new BrowserManager(deps(true, () => Promise.reject(new Error('missing libs'))));
    await expect(manager.render('https://example.com/', signal)).rejects.toThrow(/could not start: missing libs/);
    await expect(manager.close()).resolves.toBeUndefined();
  });

  it('closes the browser it started', async () => {
    const close = vi.fn(() => Promise.resolve());
    const browser = { on: vi.fn(), close, newContext: () => Promise.reject(new Error('stop here')) } as unknown as Browser;
    const manager = new BrowserManager(deps(true, () => Promise.resolve(browser)));
    await expect(manager.render('https://example.com/', signal)).rejects.toThrow('stop here');
    await manager.close();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
