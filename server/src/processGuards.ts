const SAFE_CODES: ReadonlySet<string> = new Set(['EPIPE', 'ECONNRESET']);

/** A broken pipe or a reset connection only ends one request. The server can go on. */
export function isSafeNetworkError(error: unknown): boolean {
  return error instanceof Error && typeof (error as NodeJS.ErrnoException).code === 'string' && SAFE_CODES.has((error as NodeJS.ErrnoException).code ?? '');
}

/** Logs every uncaught error. Exits with code 1 unless the error is a known safe one. */
export function createFatalHandler(kind: string, exit: (code: number) => void = process.exit): (error: unknown) => void {
  return (error) => {
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    if (isSafeNetworkError(error)) {
      console.error(`${kind} (ignored, safe): ${text}`);
      return;
    }
    console.error(`${kind}: ${text}`);
    exit(1);
  };
}

export function installProcessGuards(): void {
  process.on('uncaughtException', createFatalHandler('Uncaught exception'));
  process.on('unhandledRejection', createFatalHandler('Unhandled rejection'));
}
