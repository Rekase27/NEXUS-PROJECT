import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkSafeFilename, folderOutput, tempName } from '../src/files.js';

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

describe('the output folder’s limits (security spec §8.3, Proposed)', () => {
  it('checks the file name again, with what Windows refuses', async () => {
    const dir = fresh();
    const out = folderOutput(dir);
    for (const name of [
      '../escape.json',
      'sub/a.json',
      'a\\b.json',
      '.hidden',
      '..',
      'CON',
      'nul.txt',
      'Com1.json',
      'lpt9',
      'trailing.',
      'trailing ',
      'a:b.json',
      'what?.json',
      'x'.repeat(201),
      'tab\there',
    ]) {
      expect(checkSafeFilename(name), name).toBeTypeOf('string');
      expect(
        await out.save(write(`op_${name.length}`, 'rename', name), signal),
        name,
      ).toMatchObject({
        kind: 'failed',
        written: false,
      });
    }
    expect(readdirSync(dir)).toEqual([]);
    for (const name of ['report.json', 'console.log', 'CONTRACT.txt', 'a (1).json', 'naïve.txt'])
      expect(checkSafeFilename(name), name).toBeUndefined();
  });

  it('never writes through a link at the target name', async () => {
    const dir = fresh();
    const outside = fresh();
    const victim = join(outside, 'victim.txt');
    writeFileSync(victim, 'keep');
    symlinkSync(victim, join(dir, 'a.json'));
    const out = folderOutput(dir);
    // fail: the name is taken by the link; nothing is written.
    expect(await out.save(write('op_1', 'fail'), signal)).toMatchObject({ code: 'FILE_EXISTS' });
    // rename: another name is chosen.
    expect(await out.save(write('op_2', 'rename'), signal)).toMatchObject({
      filename: 'a (1).json',
    });
    // overwrite: the link itself is replaced by the file.
    expect(await out.save(write('op_3', 'overwrite'), signal)).toMatchObject({
      filename: 'a.json',
    });
    expect(readFileSync(victim, 'utf8')).toBe('keep');
    expect(lstatSync(join(dir, 'a.json')).isSymbolicLink()).toBe(false);
  });

  it('never writes through a link planted at the temporary name', async () => {
    const dir = fresh();
    const outside = fresh();
    const victim = join(outside, 'victim.txt');
    writeFileSync(victim, 'keep');
    symlinkSync(victim, join(dir, tempName('op_1')));
    const out = folderOutput(dir);
    expect(await out.save(write('op_1'), signal)).toMatchObject({ kind: 'failed', written: false });
    expect(readFileSync(victim, 'utf8')).toBe('keep');
  });

  it('refuses to write once the folder has been swapped for a link to somewhere else', async () => {
    const parent = fresh();
    const dir = join(parent, 'out');
    mkdirSync(dir);
    const out = folderOutput(dir);
    expect((await out.save(write('op_1'), signal)).kind).toBe('saved');
    const elsewhere = fresh();
    renameSync(dir, join(parent, 'moved'));
    symlinkSync(elsewhere, dir);
    expect(await out.save(write('op_2'), signal)).toMatchObject({ kind: 'failed', written: false });
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('a link with the same content is not taken as proof that the write happened', async () => {
    const dir = fresh();
    const outside = fresh();
    writeFileSync(join(outside, 'same.json'), bytes);
    symlinkSync(join(outside, 'same.json'), join(dir, 'a.json'));
    const out = folderOutput(dir);
    expect((await out.verify!(intent('op_1'))).outcome).toBe('not_applied');
  });
});
