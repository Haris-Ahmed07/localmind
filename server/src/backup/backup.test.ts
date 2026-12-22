import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyPendingRestore, stageRestore } from './apply.js';
import { groupOfPath } from './groups.js';
import { extractValidated, readManifest } from './extract.js';
import { parseGroups } from './groups.js';
import { mergeMemory, mergeSettings, missingNames } from './merge.js';
import { parseManifest, validateEntryPath, type Manifest } from './manifest.js';
import { backupName, kindOfName, validateBackupName } from './names.js';
import { isAutoDue, nextAutoRun } from './scheduler.js';
import { createBackupFile, listBackups, pruneAutoBackups } from './store.js';

const MB = 1024 * 1024;
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const temp = (): string => mkdtempSync(path.join(tmpdir(), 'backup-'));
const logs: string[] = [];
const log = (message: string): void => void logs.push(message);

function write(root: string, rel: string, content: string): void {
  const file = path.join(root, ...rel.split('/'));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}
const read = (root: string, rel: string): string => readFileSync(path.join(root, ...rel.split('/')), 'utf8');

/** A zip built by hand, so tests can break single rules. */
function makeZip(files: Record<string, string>, tweak?: (manifest: Manifest) => void, extra: Zippable = {}): string {
  const manifest = parseManifest({
    app: 'ai-server', formatVersion: 1, createdAt: new Date().toISOString(), groups: ['chats', 'settings', 'knowledge', 'memory'],
    files: Object.entries(files).filter(([name]) => !name.includes('..')).map(([name, text]) => ({
      path: name, group: validateEntryPath(name), size: Buffer.byteLength(text), sha256: sha(text),
    })),
  });
  tweak?.(manifest);
  const entries: Zippable = { 'manifest.json': Buffer.from(JSON.stringify(manifest)), ...extra };
  for (const [name, text] of Object.entries(files)) entries[name] = Buffer.from(text);
  const file = path.join(temp(), 'in.zip');
  writeFileSync(file, zipSync(entries));
  return file;
}

const CHAT_A = randomUUID();
const CHAT_B = randomUUID();
let data: string;
beforeEach(() => {
  data = temp();
  logs.length = 0;
  write(data, `chats/${CHAT_A}.json`, '{"id":"a"}');
  write(data, 'presets.json', '{"m1":{"temperature":1}}');
  write(data, 'memory.json', JSON.stringify({ instructions: 'live', memories: [{ id: '1', text: 'one' }] }));
  write(data, 'knowledge/docs.json', '{"documents":[],"chunks":[]}');
  write(data, 'chats/skip.json.tmp', 'temp');
  write(data, 'cache/x.json', 'cache');
});

describe('backup file and manifest', () => {
  it('lists only the known files: no temp files, no cache', async () => {
    const dir = path.join(temp(), 'b');
    const info = await createBackupFile(data, dir, 'manual', ['chats', 'settings', 'knowledge', 'memory'], 10 * MB);
    const manifest = await readManifest(path.join(dir, info.name), 10 * MB);
    expect(info.kind).toBe('manual');
    expect(manifest.files.map((file) => file.path).sort()).toEqual([`chats/${CHAT_A}.json`, 'knowledge/docs.json', 'memory.json', 'presets.json']);
  });

  it('round trips: manifest checksums match the unpacked files', async () => {
    const dir = path.join(temp(), 'b');
    const info = await createBackupFile(data, dir, 'manual', ['chats', 'memory'], 10 * MB);
    const manifest = await readManifest(path.join(dir, info.name), 10 * MB);
    expect(manifest.formatVersion).toBe(1);
    expect(manifest.files.map((file) => file.path).sort()).toEqual([`chats/${CHAT_A}.json`, 'memory.json'].sort());
    const out = temp();
    await extractValidated(path.join(dir, info.name), out, 10 * MB);
    expect(read(out, `chats/${CHAT_A}.json`)).toBe('{"id":"a"}');
    expect(manifest.files.find((file) => file.path === 'memory.json')?.sha256).toBe(sha(read(data, 'memory.json')));
  });

  it('backs up and restores the usage group (merge keeps live days, adds missing ones)', async () => {
    write(data, 'usage/2026-12-03.json', '{"date":"2026-12-03","records":[]}');
    write(data, 'usage/devices.json', '{"10.0.0.2":"Phone"}');
    const dir = path.join(temp(), 'b');
    const info = await createBackupFile(data, dir, 'manual', ['usage'], 10 * MB);
    const manifest = await readManifest(path.join(dir, info.name), 10 * MB);
    expect(manifest.files.map((file) => file.path).sort()).toEqual(['usage/2026-12-03.json', 'usage/devices.json']);
    write(data, 'usage/2026-12-02.json', '{"date":"2026-12-02","records":[1]}');
    write(data, 'usage/devices.json', '{"10.0.0.2":"Live name"}');
    await stageRestore({ dataDir: data, zipPath: path.join(dir, info.name), mode: 'merge', groups: ['usage'], makePreRestore: async () => info.name, maxBytes: 10 * MB });
    expect(await applyPendingRestore({ dataDir: data, backupDir: dir, maxBytes: 10 * MB, log })).toBe('applied');
    expect(readdirSync(path.join(data, 'usage')).sort()).toEqual(['2026-12-02.json', '2026-12-03.json', 'devices.json']);
    expect(read(data, 'usage/devices.json')).toBe('{"10.0.0.2":"Live name"}');
  });

  it('rejects a backup bigger than the cap with a clear error', async () => {
    write(data, `chats/${CHAT_B}.json`, 'x'.repeat(2000));
    await expect(createBackupFile(data, path.join(temp(), 'b'), 'manual', ['chats'], 1000)).rejects.toThrow(/BACKUP_MAX_MB/);
  });
});

describe('validation', () => {
  it.each(['/etc/passwd', '../chats/x.json', 'chats/../presets.json', 'C:/x.json', 'chats\\a.json', 'chats//a.json', 'chats/a.json', 'other.json', '.env', 'knowledge/../../x.json'])(
    'rejects the path %s', (name) => {
      expect(() => validateEntryPath(name)).toThrow();
    },
  );

  it('accepts the known names', () => {
    expect(validateEntryPath(`chats/${CHAT_A}.json`)).toBe('chats');
    expect(validateEntryPath('turbo.json')).toBe('settings');
    expect(validateEntryPath('knowledge/my-docs.json')).toBe('knowledge');
    expect(validateEntryPath('memory.json')).toBe('memory');
    expect(validateEntryPath('usage/2026-12-04.json')).toBe('usage');
    expect(validateEntryPath('usage/devices.json')).toBe('usage');
    expect(() => validateEntryPath('usage/2026-13-04.x')).toThrow();
    expect(() => validateEntryPath('usage/other.json')).toThrow();
  });

  it('rejects a zip with a traversal entry', async () => {
    const zip = makeZip({ 'memory.json': '{}' }, undefined, { '../evil.json': Buffer.from('x') });
    await expect(extractValidated(zip, temp(), 10 * MB)).rejects.toThrow(/Unsafe path/);
  });

  it('rejects a symlink entry', async () => {
    const zip = makeZip({ 'memory.json': '{}' }, undefined, { [`chats/${CHAT_B}.json`]: [Buffer.from('/etc/passwd'), { os: 3, attrs: 0o120777 << 16 }] });
    await expect(extractValidated(zip, temp(), 10 * MB)).rejects.toThrow(/symlink/);
  });

  it('rejects a changed byte (sha256 mismatch)', async () => {
    const zip = makeZip({ 'memory.json': '{"memories":[]}' }, (manifest) => {
      const [file] = manifest.files;
      if (file) file.sha256 = sha('other');
    });
    await expect(extractValidated(zip, temp(), 10 * MB)).rejects.toThrow(/Checksum mismatch/);
  });

  it('accepts the current and the old app name, and rejects others', () => {
    const base = { formatVersion: 1, createdAt: new Date().toISOString(), groups: [], files: [] };
    expect(parseManifest({ app: 'localmind', ...base }).app).toBe('localmind');
    expect(parseManifest({ app: 'ai-server', ...base }).app).toBe('localmind');
    expect(() => parseManifest({ app: 'other', ...base })).toThrow(/not a LocalMind backup/);
  });

  it('rejects an unsupported format version and a missing manifest', async () => {
    expect(() => parseManifest({ app: 'ai-server', formatVersion: 2, createdAt: new Date().toISOString(), groups: [], files: [] })).toThrow(/Unsupported/);
    const file = path.join(temp(), 'n.zip');
    writeFileSync(file, zipSync({ 'memory.json': Buffer.from('{}') }));
    await expect(extractValidated(file, temp(), MB)).rejects.toThrow(/no manifest/);
  });

  it('rejects a file that is in the zip but not in the manifest', async () => {
    const zip = makeZip({ 'memory.json': '{}' }, undefined, { 'presets.json': Buffer.from('{}') });
    await expect(extractValidated(zip, temp(), MB)).rejects.toThrow(/not in the manifest/);
  });

  it('stops a zip bomb: total size and entry count', async () => {
    const big = makeZip({ 'memory.json': JSON.stringify({ pad: 'a'.repeat(300_000) }) });
    await expect(extractValidated(big, temp(), 100_000)).rejects.toThrow(/zip bomb/);
  });

  it('stops an entry that is bigger than the directory says', async () => {
    const text = JSON.stringify({ pad: 'a'.repeat(50_000) });
    const zip = makeZip({ 'memory.json': text }, (manifest) => {
      const [file] = manifest.files;
      if (file) file.size = 100;
    });
    const bytes = readFileSync(zip);
    const at = bytes.indexOf(Buffer.concat([Buffer.from([0x50, 0x4b, 0x01, 0x02])]));
    // Find the central entry of memory.json and set its declared size to 100.
    let start = at;
    while (start !== -1 && bytes.toString('utf8', start + 46, start + 46 + bytes.readUInt16LE(start + 28)) !== 'memory.json') start = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), start + 4);
    expect(start).toBeGreaterThan(-1);
    bytes.writeUInt32LE(100, start + 24);
    writeFileSync(zip, bytes);
    await expect(extractValidated(zip, temp(), 10 * MB)).rejects.toThrow(/zip bomb/);
  });

  it('parses groups', () => {
    expect(parseGroups(undefined)).toHaveLength(5);
    expect(parseGroups('usage')).toEqual(['usage']);
    expect(parseGroups('chats,memory')).toEqual(['chats', 'memory']);
    expect(() => parseGroups('chats,models')).toThrow();
  });
});

describe('backup names', () => {
  it('accepts only the exact shape', () => {
    const name = backupName('auto', new Date(2026, 0, 2, 3, 4, 5));
    expect(name).toBe('auto-20260102-030405.zip');
    expect(validateBackupName(name)).toBe(name);
    expect(kindOfName('pre-restore-20260102-030405-2.zip')).toBe('pre-restore');
    for (const bad of ['../auto-20260102-030405.zip', 'auto-20260102-030405.zip/', 'x.zip', 'auto-1.zip', 'auto-20260102-030405.zip.tmp', 'a/auto-20260102-030405.zip', '', 5]) {
      expect(() => validateBackupName(bad)).toThrow();
    }
  });
});

describe('merge rules', () => {
  it('settings: the backup overwrites only the keys it has', () => {
    expect(mergeSettings({ a: 1, n: { x: 1, y: 2 }, keep: true }, { a: 2, n: { y: 3 } })).toEqual({ a: 2, n: { x: 1, y: 3 }, keep: true });
  });

  it('memory: adds unknown ids, keeps live ones and live instructions', () => {
    const merged = mergeMemory(
      { instructions: 'live', memories: [{ id: '1', text: 'live' }] },
      { instructions: 'old', memories: [{ id: '1', text: 'backup' }, { id: '2', text: 'new' }] },
    );
    expect(merged).toEqual({ instructions: 'live', memories: [{ id: '1', text: 'live' }, { id: '2', text: 'new' }] });
    expect(mergeMemory({ instructions: '', memories: [] }, { instructions: 'old', memories: [] }).instructions).toBe('old');
  });

  it('names: only the missing ones, case blind', () => {
    expect(missingNames(['Docs.json'], ['docs.json', 'new.json'])).toEqual(['new.json']);
  });
});

describe('retention and listing', () => {
  it('prunes only the oldest auto backups', async () => {
    const dir = path.join(temp(), 'b');
    mkdirSync(dir, { recursive: true });
    const names = ['auto-20260101-030000.zip', 'auto-20260102-030000.zip', 'auto-20260103-030000.zip', 'manual-20260101-030000.zip', 'pre-restore-20260101-030000.zip'];
    names.forEach((name, index) => {
      writeFileSync(path.join(dir, name), 'x');
      const time = new Date(2026, 0, index < 3 ? index + 1 : 1);
      utimesSync(path.join(dir, name), time, time);
    });
    writeFileSync(path.join(dir, 'notes.txt'), 'keep');
    expect(await pruneAutoBackups(dir, 2)).toEqual(['auto-20260101-030000.zip']);
    expect(readdirSync(dir).sort()).toEqual(['auto-20260102-030000.zip', 'auto-20260103-030000.zip', 'manual-20260101-030000.zip', 'notes.txt', 'pre-restore-20260101-030000.zip']);
    const listed = await listBackups(dir, MB);
    expect(listed.map((item) => item.kind).sort()).toEqual(['auto', 'auto', 'manual', 'pre-restore']);
  });

  it('knows when an auto backup is due', () => {
    const at = (day: number, hour: number): Date => new Date(2026, 5, day, hour, 0);
    expect(isAutoDue(null, at(2, 12))).toBe(true);
    expect(isAutoDue(at(2, 3), at(2, 12))).toBe(false);
    expect(isAutoDue(at(1, 4), at(2, 3))).toBe(true);
    expect(isAutoDue(at(1, 4), at(2, 2))).toBe(false);
    expect(isAutoDue(at(1, 1), at(2, 2))).toBe(true);
    expect(nextAutoRun(at(2, 3), at(2, 12))).toEqual(at(3, 3));
    expect(nextAutoRun(at(1, 4), at(2, 2))).toEqual(at(2, 3));
  });
});

describe('staged restore', () => {
  async function stage(zip: string, mode: 'merge' | 'replace', groups: Array<'chats' | 'settings' | 'knowledge' | 'memory' | 'usage'> = []): Promise<string> {
    const backupDir = path.join(temp(), 'b');
    const pre = await createBackupFile(data, backupDir, 'pre-restore', ['chats', 'settings', 'knowledge', 'memory'], 10 * MB);
    await stageRestore({ dataDir: data, zipPath: zip, mode, groups, makePreRestore: async () => pre.name, maxBytes: 10 * MB });
    return backupDir;
  }
  const applyOptions = (backupDir: string) => ({ dataDir: data, backupDir, maxBytes: 10 * MB, log });

  it('does not touch live files while staging', async () => {
    await stage(makeZip({ 'presets.json': '{"m2":{}}' }), 'replace');
    expect(read(data, 'presets.json')).toBe('{"m1":{"temperature":1}}');
    expect(existsSync(path.join(data, '.restore-pending', 'plan.json'))).toBe(true);
  });

  it('replace swaps the chosen groups fully', async () => {
    const zip = makeZip({ [`chats/${CHAT_B}.json`]: '{"id":"b"}', 'presets.json': '{"m2":{}}', 'memory.json': '{"instructions":"","memories":[]}' });
    const backupDir = await stage(zip, 'replace', ['chats', 'settings']);
    expect(await applyPendingRestore(applyOptions(backupDir))).toBe('applied');
    expect(readdirSync(path.join(data, 'chats'))).toEqual([`${CHAT_B}.json`]);
    expect(read(data, 'presets.json')).toBe('{"m2":{}}');
    expect(read(data, 'memory.json')).toContain('"live"');
    expect(existsSync(path.join(data, '.restore-pending'))).toBe(false);
    expect(existsSync(path.join(data, '.restore-old'))).toBe(false);
  });

  it('merge adds what is missing and keeps what exists', async () => {
    const zip = makeZip({
      [`chats/${CHAT_A}.json`]: '{"id":"changed"}', [`chats/${CHAT_B}.json`]: '{"id":"b"}',
      'presets.json': '{"m2":{"think":true}}', 'memory.json': JSON.stringify({ instructions: 'x', memories: [{ id: '2', text: 'two' }] }),
      'knowledge/docs.json': '{"documents":[1],"chunks":[]}', 'knowledge/more.json': '{"documents":[],"chunks":[]}',
    });
    const backupDir = await stage(zip, 'merge');
    expect(await applyPendingRestore(applyOptions(backupDir))).toBe('applied');
    expect(read(data, `chats/${CHAT_A}.json`)).toBe('{"id":"a"}');
    expect(read(data, `chats/${CHAT_B}.json`)).toBe('{"id":"b"}');
    expect(JSON.parse(read(data, 'presets.json'))).toEqual({ m1: { temperature: 1 }, m2: { think: true } });
    expect(JSON.parse(read(data, 'memory.json'))).toEqual({ instructions: 'live', memories: [{ id: '1', text: 'one' }, { id: '2', text: 'two' }] });
    expect(read(data, 'knowledge/docs.json')).toBe('{"documents":[],"chunks":[]}');
    expect(existsSync(path.join(data, 'knowledge', 'more.json'))).toBe(true);
  });

  it('rolls back from the pre-restore backup when a swap fails halfway', async () => {
    const zip = makeZip({ [`chats/${CHAT_B}.json`]: '{"id":"b"}', 'memory.json': '{"instructions":"","memories":[]}' });
    const backupDir = await stage(zip, 'merge', ['chats', 'memory']);
    write(data, 'memory.json', '{ broken json');
    // The pre-restore backup holds the good memory.json. The chats merge runs first, then the memory merge fails.
    expect(await applyPendingRestore(applyOptions(backupDir))).toBe('rolled-back');
    expect(existsSync(path.join(data, 'chats', `${CHAT_B}.json`))).toBe(false);
    expect(JSON.parse(read(data, 'memory.json'))).toEqual({ instructions: 'live', memories: [{ id: '1', text: 'one' }] });
    expect(logs.join('\n')).toMatch(/Rolling back/);
    expect(existsSync(path.join(data, '.restore-pending'))).toBe(false);
  });

  it('rolls back when the last start died halfway', async () => {
    const backupDir = await stage(makeZip({ 'presets.json': '{"m2":{}}' }), 'replace', ['settings']);
    const planFile = path.join(data, '.restore-pending', 'plan.json');
    const plan = JSON.parse(readFileSync(planFile, 'utf8')) as Record<string, unknown>;
    writeFileSync(planFile, JSON.stringify({ ...plan, state: 'applying' }));
    write(data, 'presets.json', '{"half":true}');
    expect(await applyPendingRestore(applyOptions(backupDir))).toBe('rolled-back');
    expect(read(data, 'presets.json')).toBe('{"m1":{"temperature":1}}');
  });

  it('ignores a staging folder without a plan and refuses a bad zip', async () => {
    mkdirSync(path.join(data, '.restore-pending', 'files'), { recursive: true });
    expect(await applyPendingRestore({ dataDir: data, backupDir: temp(), maxBytes: MB, log })).toBe('none');
    expect(existsSync(path.join(data, '.restore-pending'))).toBe(false);
    const broken = makeZip({ 'presets.json': '{}' }, (manifest) => {
      const [file] = manifest.files;
      if (file) file.sha256 = sha('x');
    });
    await expect(stage(broken, 'replace')).rejects.toThrow(/Checksum/);
    expect(existsSync(path.join(data, '.restore-pending'))).toBe(false);
  });

  it('rejects a settings file that its store would refuse, with a 400 and no staging folder', async () => {
    const bad: Record<string, string> = {
      'harness.json': '{"queue":{"maxConcurrent":0}}',
      'presets.json': '{"m":{"think":"yes"}}',
      'turbo.json': '{"Bad Alias":{}}',
      'memory.json': '{"memories":"x"}',
    };
    for (const [file, content] of Object.entries(bad)) {
      await expect(stage(makeZip({ [file]: content }), 'replace'), file).rejects.toMatchObject({ status: 400 });
      expect(existsSync(path.join(data, '.restore-pending'))).toBe(false);
    }
  });

  it('accepts valid settings files', async () => {
    await stage(makeZip({ 'harness.json': '{"queue":{"maxConcurrent":2}}', 'turbo.json': '{}' }), 'replace');
    expect(existsSync(path.join(data, '.restore-pending', 'plan.json'))).toBe(true);
  });
});

describe('Windows reserved names', () => {
  it('keeps reserved and uppercase collection files out of a backup', () => {
    expect(groupOfPath('knowledge/notes.json')).toBe('knowledge');
    for (const name of ['con', 'NUL', 'com1', 'lpt9', 'aux']) expect(groupOfPath(`knowledge/${name}.json`), name).toBeNull();
    expect(groupOfPath('knowledge/Notes.json')).toBeNull();
  });
});

describe('knowledge files in the backup', () => {
  const DOC = randomUUID();
  const original = `knowledge/files/docs/${DOC}.pdf`;
  const extracted = `knowledge/files/docs/${DOC}.extracted.txt`;

  it('puts uploaded files and their text in the knowledge group, and nothing unsafe', () => {
    expect(groupOfPath(original)).toBe('knowledge');
    expect(groupOfPath(extracted)).toBe('knowledge');
    expect(groupOfPath(`knowledge/files/con/${DOC}.pdf`)).toBeNull();
    expect(groupOfPath(`knowledge/files/docs/${DOC}.pdf.exe.tmp`)).toBeNull();
    expect(groupOfPath('knowledge/files/docs/evil.pdf')).toBeNull();
    expect(groupOfPath(`knowledge/files/docs/sub/${DOC}.pdf`)).toBeNull();
  });

  it('backs up the files, respects the size cap and restores them (replace and merge)', async () => {
    write(data, original, 'PDFBYTES');
    write(data, extracted, 'text');
    const backupDir = path.join(temp(), 'b');
    await expect(createBackupFile(data, backupDir, 'manual', ['knowledge'], 20)).rejects.toThrow(/BACKUP_MAX_MB/);
    const info = await createBackupFile(data, backupDir, 'manual', ['knowledge'], 10 * MB);
    const staging = temp();
    const manifest = await extractValidated(path.join(backupDir, info.name), staging, 10 * MB);
    expect(manifest.files.map((f) => f.path)).toEqual(expect.arrayContaining([original, extracted, 'knowledge/docs.json']));
    expect(read(staging, original)).toBe('PDFBYTES');

    const other = randomUUID();
    const zip = makeZip({
      'knowledge/more.json': '{"documents":[],"chunks":[]}', [`knowledge/files/more/${other}.txt`]: 'more text',
      [`knowledge/files/docs/${other}.txt`]: 'must not land in a live collection',
    });
    const pre = await createBackupFile(data, backupDir, 'pre-restore', ['knowledge'], 10 * MB);
    await stageRestore({ dataDir: data, zipPath: zip, mode: 'merge', groups: [], makePreRestore: async () => pre.name, maxBytes: 10 * MB });
    expect(await applyPendingRestore({ dataDir: data, backupDir, maxBytes: 10 * MB, log })).toBe('applied');
    expect(read(data, original)).toBe('PDFBYTES');
    expect(read(data, `knowledge/files/more/${other}.txt`)).toBe('more text');
    expect(existsSync(path.join(data, 'knowledge', 'files', 'docs', `${other}.txt`))).toBe(false);
  });
});

describe('projects.json in a backup', () => {
  const PROJECT_ID = '44444444-4444-4444-8444-444444444444';
  const now = new Date().toISOString();
  const project = (name: string) => ({ id: PROJECT_ID, name, icon: 'Folder', description: '', systemPrompt: 'Role.', memoryScope: 'global', createdAt: now, updatedAt: now });
  const projectsFile = (name: string): string => JSON.stringify({ [PROJECT_ID]: project(name) });

  async function stageProjects(zip: string, mode: 'merge' | 'replace'): Promise<string> {
    const backupDir = path.join(temp(), 'b');
    const pre = await createBackupFile(data, backupDir, 'pre-restore', ['chats', 'settings'], 10 * MB);
    await stageRestore({ dataDir: data, zipPath: zip, mode, groups: ['settings'], makePreRestore: async () => pre.name, maxBytes: 10 * MB });
    return backupDir;
  }

  it('belongs to the settings group', () => {
    expect(groupOfPath('projects.json')).toBe('settings');
    expect(validateEntryPath('projects.json')).toBe('settings');
  });

  it('is saved in a settings backup', async () => {
    write(data, 'projects.json', projectsFile('Doctor'));
    const dir = path.join(temp(), 'b');
    const info = await createBackupFile(data, dir, 'manual', ['settings'], 10 * MB);
    const manifest = await readManifest(path.join(dir, info.name), 10 * MB);
    expect(manifest.files.map((file) => file.path)).toContain('projects.json');
  });

  it('is restored with the mode replace', async () => {
    write(data, 'projects.json', projectsFile('Live'));
    const backupDir = await stageProjects(makeZip({ 'projects.json': projectsFile('From backup') }), 'replace');
    expect(await applyPendingRestore({ dataDir: data, backupDir, maxBytes: 10 * MB, log })).toBe('applied');
    expect(JSON.parse(read(data, 'projects.json'))).toMatchObject({ [PROJECT_ID]: { name: 'From backup' } });
  });

  it('is merged by project id with the mode merge: the backup wins for the same id, live projects stay', async () => {
    const other = '55555555-5555-4555-8555-555555555555';
    write(data, 'projects.json', JSON.stringify({ [other]: { ...project('Live only'), id: other }, [PROJECT_ID]: project('Live') }));
    const backupDir = await stageProjects(makeZip({ 'projects.json': projectsFile('From backup') }), 'merge');
    expect(await applyPendingRestore({ dataDir: data, backupDir, maxBytes: 10 * MB, log })).toBe('applied');
    const merged = JSON.parse(read(data, 'projects.json')) as Record<string, { name: string }>;
    expect(merged[PROJECT_ID]?.name).toBe('From backup');
    expect(merged[other]?.name).toBe('Live only');
  });

  it('is checked before a restore: a bad file gives a 400 and no staging folder', async () => {
    const bad = [
      '[]', '{"not-a-uuid":{}}', JSON.stringify({ [PROJECT_ID]: { ...project('A'), memoryScope: 'bad' } }),
      JSON.stringify({ [PROJECT_ID]: { ...project('A'), id: '55555555-5555-4555-8555-555555555555' } }),
      JSON.stringify({ [PROJECT_ID]: { ...project('A'), systemPrompt: 'x'.repeat(20_001) } }),
    ];
    for (const content of bad) {
      await expect(stageProjects(makeZip({ 'projects.json': content }), 'replace'), content.slice(0, 60)).rejects.toMatchObject({ status: 400 });
      expect(existsSync(path.join(data, '.restore-pending'))).toBe(false);
    }
  });
});

describe('prompts.json in a backup', () => {
  const PROMPT_ID = '66666666-6666-4666-8666-666666666666';
  const now = new Date().toISOString();
  const prompt = (name: string) => ({ id: PROMPT_ID, name, command: '/mine', text: 'Hi {{input}}', tags: [], createdAt: now, updatedAt: now });
  const promptsFile = (name: string): string => JSON.stringify({ [PROMPT_ID]: prompt(name) });

  async function stagePrompts(zip: string, mode: 'merge' | 'replace'): Promise<string> {
    const backupDir = path.join(temp(), 'b');
    const pre = await createBackupFile(data, backupDir, 'pre-restore', ['chats', 'settings'], 10 * MB);
    await stageRestore({ dataDir: data, zipPath: zip, mode, groups: ['settings'], makePreRestore: async () => pre.name, maxBytes: 10 * MB });
    return backupDir;
  }

  it('belongs to the settings group and is saved in a backup', async () => {
    expect(groupOfPath('prompts.json')).toBe('settings');
    write(data, 'prompts.json', promptsFile('Mine'));
    const dir = path.join(temp(), 'b');
    const info = await createBackupFile(data, dir, 'manual', ['settings'], 10 * MB);
    const manifest = await readManifest(path.join(dir, info.name), 10 * MB);
    expect(manifest.files.map((file) => file.path)).toContain('prompts.json');
  });

  it('is restored with the mode replace', async () => {
    write(data, 'prompts.json', promptsFile('Live'));
    const backupDir = await stagePrompts(makeZip({ 'prompts.json': promptsFile('From backup') }), 'replace');
    expect(await applyPendingRestore({ dataDir: data, backupDir, maxBytes: 10 * MB, log })).toBe('applied');
    expect(JSON.parse(read(data, 'prompts.json'))).toMatchObject({ [PROMPT_ID]: { name: 'From backup' } });
  });

  it('is checked before a restore: a bad file gives a 400', async () => {
    const bad = ['[]', JSON.stringify({ [PROMPT_ID]: { ...prompt('A'), command: '/compact' } }), JSON.stringify({ [PROMPT_ID]: { ...prompt('A'), text: '' } })];
    for (const content of bad) {
      await expect(stagePrompts(makeZip({ 'prompts.json': content }), 'replace'), content.slice(0, 60)).rejects.toMatchObject({ status: 400 });
    }
  });
});
