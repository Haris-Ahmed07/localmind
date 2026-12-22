import { execFile, type ChildProcess } from 'node:child_process';

/** Ends a child and its own children. On Windows, taskkill /T does the tree. */
export function killTree(child: ChildProcess, force: boolean, platform: NodeJS.Platform = process.platform): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', ...(force ? ['/F'] : [])], { windowsHide: true }, () => undefined);
    if (force) child.kill();
  } else {
    child.kill(force ? 'SIGKILL' : 'SIGTERM');
  }
}
