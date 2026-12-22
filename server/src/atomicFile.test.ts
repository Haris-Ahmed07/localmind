import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFileAtomic } from './atomicFile.js';

const tempDir = (): string => mkdtempSync(path.join(tmpdir(), 'atomic-'));

describe('writeFileAtomic', () => {
  it('writes the file and leaves no temp file', async () => {
    const dir = tempDir();
    await writeFileAtomic(path.join(dir, 'a.json'), '{"a":1}');
    expect(readFileSync(path.join(dir, 'a.json'), 'utf8')).toBe('{"a":1}');
    expect(readdirSync(dir)).toEqual(['a.json']);
  });

  it('keeps the last of many concurrent writes to one path', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'data.json');
    const writes = Array.from({ length: 50 }, (_, index) => writeFileAtomic(file, JSON.stringify({ index })));
    await expect(Promise.all(writes)).resolves.toHaveLength(50);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ index: 49 });
    expect(readdirSync(dir)).toEqual(['data.json']);
  });

  it('cleans up and rejects when the target folder does not exist', async () => {
    const dir = tempDir();
    await expect(writeFileAtomic(path.join(dir, 'missing', 'a.json'), '{}')).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('keeps writing after one write failed', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'a.json');
    await expect(writeFileAtomic(path.join(dir, 'x', 'a.json'), '{}')).rejects.toThrow();
    await writeFileAtomic(file, '{"ok":true}');
    expect(readFileSync(file, 'utf8')).toBe('{"ok":true}');
  });
});
