// Starts the server and starts it again when it exits with code 75 (a restore that needs a restart).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RESTART_EXIT_CODE = 75;
const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'dist', 'index.js');

let child = null;
// The server ignores a second stop signal, so Ctrl+C reaching both processes does no harm.
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child?.kill(signal));

function run() {
  child = spawn(process.execPath, [entry], { stdio: 'inherit' });
  child.on('error', (error) => {
    console.error(`Cannot start the server: ${error.message}`);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    if (code === RESTART_EXIT_CODE) {
      console.log('Restarting the server...');
      run();
      return;
    }
    process.exit(code ?? (signal ? 1 : 0));
  });
}

run();
