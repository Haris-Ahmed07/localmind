// Makes the release folder for another PC: source files only, plus release.json
// (version + file list) that scripts/prepare.mjs uses to update an old copy in place.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
if (!target) {
  console.error('Usage: node scripts/package.mjs <output folder>');
  process.exit(1);
}
const OUT = path.resolve(target);

// rmSync(OUT) below must never reach the project, a parent of it, a drive root or the home folder.
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const inside = (child, parent) => child.length > parent.length && same(child.slice(0, parent.length + 1), parent + path.sep);
function unsafeReason() {
  if (same(OUT, ROOT)) return 'it is the project folder';
  if (inside(OUT, ROOT)) return 'it is inside the project folder';
  if (inside(ROOT, OUT)) return 'it contains the project folder';
  if (same(OUT, path.parse(OUT).root)) return 'it is a drive root';
  if (same(OUT, path.resolve(os.homedir()))) return 'it is the home folder';
  return null;
}
const reason = unsafeReason();
if (reason) {
  console.error(`Choose another output folder: ${reason}.`);
  process.exit(1);
}

// An old output folder is replaced only when it is empty or an earlier pack made it.
function assertReplaceable() {
  if (!lstatSync(OUT).isDirectory()) throw new Error(`${OUT} is not a folder.`);
  if (readdirSync(OUT).length > 0 && !existsSync(path.join(OUT, 'release.json'))) {
    throw new Error(`${OUT} is not empty and has no release.json from an earlier pack. Use an empty folder.`);
  }
}

const SKIP_NAMES = new Set(['node_modules', '.env', '.vite', 'release.json']);
// Build output is skipped only in the workspaces. A folder named dist inside src is source.
const SKIP_WORKSPACE = new Set(['dist', 'coverage']);
const WORKSPACES = new Set(['', 'server', 'web']);
const SKIP_TOP = new Set(['data', 'backups', 'models', 'turbo', 'voice']);
const SKIP_EXT = ['.log', '.tsbuildinfo'];

function include(rel, name) {
  const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
  if (SKIP_NAMES.has(name) || (SKIP_WORKSPACE.has(name) && WORKSPACES.has(parent)) || SKIP_EXT.some((ext) => name.endsWith(ext))) return false;
  return !(rel.split('/').length === 1 && SKIP_TOP.has(name));
}

const files = [];
function copyTree(rel) {
  const from = path.join(ROOT, rel);
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (!include(childRel, entry.name)) continue;
    if (entry.isDirectory()) {
      mkdirSync(path.join(OUT, childRel), { recursive: true });
      copyTree(childRel);
    } else {
      cpSync(path.join(ROOT, childRel), path.join(OUT, childRel));
      files.push(childRel);
    }
  }
}

try {
  if (existsSync(OUT)) {
    assertReplaceable();
    rmSync(OUT, { recursive: true });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
copyTree('');
const version = new Date().toISOString();
writeFileSync(path.join(OUT, 'release.json'), `${JSON.stringify({ version, files: files.sort() }, null, 2)}\n`);
console.log(`Packed ${files.length} files, release ${version}`);
