// Brings an updated copy up to date before start: removes stale source files,
// installs packages when the lock file changed, and builds when the release changed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_FILE = path.join(ROOT, 'release.json');
// Only these folders are cleaned. User data (data, models, backups, turbo, .env) is never touched.
const MANAGED_DIRS = ['server/src', 'web/src', 'web/public', 'scripts'];
// The release that this folder was last cleaned for. A stale release.json must not clean again.
const RELEASE_STAMP = path.join(ROOT, 'node_modules', '.ai-server-release');
const INSTALL_STAMP = path.join(ROOT, 'node_modules', '.ai-server-lock');
const BUILD_STAMPS = ['server/dist/.release', 'web/dist/.release'].map((p) => path.join(ROOT, p));
const BUILD_OUTPUTS = ['server/dist/index.js', 'web/dist/index.html'].map((p) => path.join(ROOT, p));

function readRelease() {
  if (!existsSync(RELEASE_FILE)) return null;
  const parsed = JSON.parse(readFileSync(RELEASE_FILE, 'utf8'));
  if (typeof parsed.version !== 'string' || !Array.isArray(parsed.files)) {
    throw new Error('release.json is not valid.');
  }
  return { version: parsed.version, files: new Set(parsed.files.filter((f) => typeof f === 'string')) };
}

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    // A link is never followed and never removed: it may point outside the managed folders.
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
}

function removeEmptyDirs(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(path.join(dir, entry.name));
  }
  if (readdirSync(dir).length === 0) rmdirSync(dir);
}

function removeStaleFiles(release) {
  let removed = 0;
  for (const rel of MANAGED_DIRS) {
    const dir = path.join(ROOT, rel);
    if (!existsSync(dir) || !lstatSync(dir).isDirectory()) continue;
    const files = [];
    walk(dir, files);
    for (const file of files) {
      const key = path.relative(ROOT, file).split(path.sep).join('/');
      if (release.files.has(key)) continue;
      rmSync(file, { force: true });
      removed += 1;
      console.log(`Removed old file: ${key}`);
    }
    removeEmptyDirs(dir);
  }
  return removed;
}

/** Cleans only for a release that is new to this folder, and only when the release lists files. */
function cleanForRelease(release) {
  if (release.files.size === 0 || readStamp(RELEASE_STAMP) === release.version) return 0;
  const removed = removeStaleFiles(release);
  mkdirSync(path.dirname(RELEASE_STAMP), { recursive: true });
  writeFileSync(RELEASE_STAMP, release.version);
  return removed;
}

function run(args) {
  // npm is a .cmd file on Windows, which needs a shell.
  const result = spawnSync('npm', args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed.`);
}

function readStamp(file) {
  return existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
}

function installIfNeeded() {
  const lock = path.join(ROOT, 'package-lock.json');
  const hash = existsSync(lock) ? createHash('sha256').update(readFileSync(lock)).digest('hex') : 'no-lock';
  if (existsSync(path.join(ROOT, 'node_modules')) && readStamp(INSTALL_STAMP) === hash) return false;
  console.log('Installing packages...');
  run(['install']);
  writeFileSync(INSTALL_STAMP, hash);
  return true;
}

function buildIfNeeded(release, force) {
  const missing = BUILD_OUTPUTS.some((file) => !existsSync(file));
  const stale = release !== null && BUILD_STAMPS.some((file) => readStamp(file) !== release.version);
  if (!force && !missing && !stale) return;
  console.log('Building the project...');
  run(['run', 'build']);
  if (release) for (const file of BUILD_STAMPS) writeFileSync(file, release.version);
}

try {
  const release = readRelease();
  const removed = release ? cleanForRelease(release) : 0;
  const installed = installIfNeeded();
  buildIfNeeded(release, removed > 0 || installed);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
