/** A reply run is tied to the chat that it started in and to a run token. */
export interface RunBinding {
  token: number;
  chatId: string | null;
}

/** True while the run still owns the screen: no newer run started and the same chat is open. */
export const isRunCurrent = (run: RunBinding, latestToken: number, openChatId: string | null): boolean =>
  run.token === latestToken && run.chatId === openChatId;

/** Waits `ms`. It resolves early, and never rejects, when the signal aborts. */
export function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}
