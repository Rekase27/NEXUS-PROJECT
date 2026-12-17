import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { folderOutput, tempName } from '../src/files.js';

const dirs: string[] = [];
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), 'nexus-out-'));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const signal = new AbortController().signal;
const bytes = new TextEncoder().encode('{"ok":true}');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const write = (
  opId: string,
  ifExists: 'rename' | 'overwrite' | 'fail' = 'rename',
  filename = 'a.json',
) => ({
  opId,
  filename,
  bytes,
  mimeType: 'application/json',
  ifExists,
});
const intent = (opId: string, filename = 'a.json') => ({
  opId,
  filename,
  bytes: bytes.length,
  sha256,
  mimeType: 'application/json',
  ifExists: 'rename' as const,
});

describe('the worker output folder', () => {
  it('writes the file whole, under its name, and leaves no temporary file', async () => {
    const dir = fresh();
    const out = folderOutput(dir);
    expect(await out.save(write('op_1'), signal)).toEqual({
      kind: 'saved',
      filename: 'a.json',
      delivery: 'folder',
    });
    expect(readFileSync(join(dir, 'a.json'), 'utf8')).toBe('{"ok":true}');
    expect(readdirSync(dir)).toEqual(['a.json']);
  });

  it('renames, refuses or overwrites as asked, and never replaces a file it wasn’t told to', async () => {
    const dir = fresh();
    writeFileSync(join(dir, 'a.json'), 'old');
    const out = folderOutput(dir);
    expect(await out.save(write('op_1'), signal)).toMatchObject({ filename: 'a (1).json' });
    expect(await out.save(write('op_2', 'fail'), signal)).toMatchObject({
      kind: 'failed',
      code: 'FILE_EXISTS',
      written: false,
    });
    expect(readFileSync(join(dir, 'a.json'), 'utf8')).toBe('old');
    expect(await out.save(write('op_3', 'overwrite'), signal)).toMatchObject({
      filename: 'a.json',
    });
    expect(readFileSync(join(dir, 'a.json'), 'utf8')).toBe('{"ok":true}');
    expect(readdirSync(dir).sort()).toEqual(['a (1).json', 'a.json']);
  });

  it('after a crash, tells a finished write from one that never got its name', async () => {
    const dir = fresh();
    const out = folderOutput(dir);
    // Never started.
    expect((await out.verify!(intent('op_0'))).outcome).toBe('not_applied');
    // Crashed between the temporary file and its name: the leftover is removed.
    writeFileSync(join(dir, tempName('op_1')), bytes);
    expect((await out.verify!(intent('op_1'))).outcome).toBe('not_applied');
    expect(existsSync(join(dir, tempName('op_1')))).toBe(false);
    // Finished.
    await out.save(write('op_2'), signal);
    expect(await out.verify!(intent('op_2'))).toMatchObject({
      outcome: 'applied',
      filename: 'a.json',
    });
    // A different file under the name doesn't count.
    writeFileSync(join(dir, 'b.json'), 'other');
    expect((await out.verify!(intent('op_3', 'b.json'))).outcome).toBe('not_applied');
  });
});
