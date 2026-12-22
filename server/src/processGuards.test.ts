import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFatalHandler, isSafeNetworkError } from './processGuards.js';

const withCode = (code: string): Error => Object.assign(new Error(code), { code });

afterEach(() => vi.restoreAllMocks());

describe('process guards', () => {
  it('knows EPIPE and ECONNRESET as safe', () => {
    expect(isSafeNetworkError(withCode('EPIPE'))).toBe(true);
    expect(isSafeNetworkError(withCode('ECONNRESET'))).toBe(true);
    expect(isSafeNetworkError(withCode('ENOENT'))).toBe(false);
    expect(isSafeNetworkError('EPIPE')).toBe(false);
  });

  it('logs and keeps running for a safe error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exit = vi.fn();
    createFatalHandler('Uncaught exception', exit)(withCode('EPIPE'));
    expect(console.error).toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });

  it('logs and exits with code 1 for any other error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exit = vi.fn();
    createFatalHandler('Unhandled rejection', exit)(new Error('boom'));
    expect(exit).toHaveBeenCalledWith(1);
  });
});
