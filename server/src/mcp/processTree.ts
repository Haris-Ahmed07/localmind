import { execFile, execFileSync } from 'node:child_process';

const IS_WINDOWS = process.platform === 'win32';

// On Windows the SDK starts `npx` through cmd.exe. Ending cmd.exe alone leaves node running. taskkill /T ends the whole tree.
const taskkillArgs = (pid: number): string[] => ['/pid', String(pid), '/T', '/F'];

function childrenOf(pid: number): number[] {
  try {
    const out = execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

function descendants(pid: number): number[] {
  return childrenOf(pid).flatMap((child) => [...descendants(child), child]);
}

function killPosixTree(pid: number): void {
  // Children first, so a parent cannot start a new one while we work.
  for (const target of [...descendants(pid), pid]) {
    try {
      process.kill(target, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

/** Ends a process and all its children. */
export function killProcessTree(pid: number): Promise<void> {
  if (!IS_WINDOWS) {
    killPosixTree(pid);
    return Promise.resolve();
  }
  return new Promise((resolve) => execFile('taskkill', taskkillArgs(pid), { windowsHide: true }, () => resolve()));
}

/** Same, but it blocks. Only for the process "exit" event, where nothing async can finish. */
export function killProcessTreeSync(pid: number): void {
  if (!IS_WINDOWS) {
    killPosixTree(pid);
    return;
  }
  try {
    execFileSync('taskkill', taskkillArgs(pid), { windowsHide: true, stdio: 'ignore' });
  } catch {
    // Already gone.
  }
}
