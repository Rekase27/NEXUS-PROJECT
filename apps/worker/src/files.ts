/**
 * The worker's output folder (D-038): Save File writes here.
 *
 * Each write goes to a temporary file named by its operation, is flushed to
 * disk, and only then appears under its final name. A crash leaves either no
 * file or the whole file, never part of one; recovery tells which (execution
 * spec §10.5; OQ-7, D-078).
 */
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import type {
  AbortSignalLike,
  FileIntent,
  FileOutputAdapter,
  FileResult,
  FileVerification,
  FileWrite,
} from '@nexus/engine';
import { checkFilename } from '@nexus/nodes';

export const tempName = (opId: string): string => `.nexus-${opId}.part`;

/** Names a write could have ended under: the name, then `name (1).ext`, `name (2).ext`, … */
export function candidateNames(filename: string, limit = 1000): string[] {
  const dot = filename.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [filename.slice(0, dot), filename.slice(dot)] : [filename, ''];
  const out = [filename];
  for (let i = 1; i <= limit; i++) out.push(`${stem} (${i})${ext}`);
  return out;
}

/** Names Windows reserves in every folder, with any extension (ASSUMPTION: refused on every platform, so a workflow behaves the same everywhere). */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/**
 * Save File's name rules, checked again where the file is written (security
 * spec §8.3, Proposed), plus what Windows refuses: reserved names and a
 * trailing dot or space.
 */
export function checkSafeFilename(name: string): string | undefined {
  const bad = checkFilename(name);
  if (bad) return bad;
  if (RESERVED.test(name)) return `${name} is a name Windows reserves.`;
  if (/[. ]$/.test(name)) return 'The file name can’t end with a dot or a space.';
  if (/[<>:"|?*]/.test(name)) return 'The file name can’t contain < > : " | ? or *.';
  return undefined;
}

/** A regular file at this path, not a link or a folder. */
function regularFile(path: string): boolean {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
}

/** Something is at this name, a dangling link included. */
function taken(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function syncDir(dir: string): void {
  // Makes the rename itself durable. Not supported on every platform (Windows).
  try {
    const fd = openSync(dir, 'r');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // Best effort.
  }
}

export interface FolderOutputOptions {
  /** Test-only: called with the stage a write reached (G1-5 and the crash tests). */
  readonly onStage?: (stage: 'temp-written' | 'renamed', opId: string) => void | Promise<void>;
}

export function folderOutput(folder: string, options: FolderOutputOptions = {}): FileOutputAdapter {
  // Files go only into the folder's real path (security spec §8.3). It is
  // resolved on first use and must still resolve the same way at each write,
  // so a folder swapped for a link to somewhere else is refused.
  let real: string | undefined;
  const realDir = (): string => {
    const now = realpathSync(folder);
    real ??= now;
    if (now !== real) throw new Error('The output folder moved or became a link.');
    return real;
  };
  return {
    async save(file: FileWrite, signal: AbortSignalLike): Promise<FileResult> {
      if (signal.aborted)
        return {
          kind: 'failed',
          code: 'FILE_WRITE_FAILED',
          written: false,
          message: 'Stopped before writing.',
        };
      const unsafe = checkSafeFilename(file.filename);
      if (unsafe)
        return { kind: 'failed', code: 'FILE_WRITE_FAILED', written: false, message: unsafe };
      let dir: string;
      try {
        dir = realDir();
      } catch (error) {
        return {
          kind: 'failed',
          code: 'FILE_WRITE_FAILED',
          written: false,
          message: `The output folder can’t be used: ${(error as Error).message}`,
        };
      }
      const temp = join(dir, tempName(file.opId));
      try {
        // 'wx' refuses an existing name, a link included: nothing is written through a link.
        const fd = openSync(temp, 'wx');
        try {
          writeSync(fd, file.bytes);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
      } catch (error) {
        rmSync(temp, { force: true });
        return {
          kind: 'failed',
          code: 'FILE_WRITE_FAILED',
          written: false,
          message: `The file couldn’t be written: ${(error as Error).message}`,
        };
      }
      await options.onStage?.('temp-written', file.opId);
      try {
        let name = file.filename;
        if (file.ifExists === 'overwrite') {
          // rename() replaces a link at the name; it never writes through it.
          renameSync(temp, join(dir, name));
        } else {
          // link() refuses an existing name, so no other file is ever replaced.
          const names =
            file.ifExists === 'rename' ? candidateNames(file.filename) : [file.filename];
          let placed = false;
          for (const candidate of names) {
            try {
              linkSync(temp, join(dir, candidate));
              name = candidate;
              placed = true;
              break;
            } catch (error) {
              if ((error as { code?: string }).code !== 'EEXIST') throw error;
            }
          }
          rmSync(temp, { force: true });
          if (!placed) {
            return file.ifExists === 'fail'
              ? {
                  kind: 'failed',
                  code: 'FILE_EXISTS',
                  written: false,
                  message: `${file.filename} already exists.`,
                }
              : {
                  kind: 'failed',
                  code: 'FILE_WRITE_FAILED',
                  written: false,
                  message: 'No free file name.',
                };
          }
        }
        syncDir(dir);
        await options.onStage?.('renamed', file.opId);
        return { kind: 'saved', filename: name, delivery: 'folder' };
      } catch (error) {
        if ((error as Error).name === 'RuntimeStop') throw error;
        rmSync(temp, { force: true });
        return {
          kind: 'failed',
          code: 'FILE_WRITE_FAILED',
          written: 'maybe',
          message: `The file couldn’t be saved: ${(error as Error).message}`,
        };
      }
    },

    verify(intent: FileIntent): Promise<FileVerification> {
      const dir = realDir();
      const temp = join(dir, tempName(intent.opId));
      // ASSUMPTION (D-078): a file under one of the names this write could
      // have used, with the same size and SHA-256, is this write. An identical
      // file that was already there can't be told apart, and has the same effect.
      for (const name of candidateNames(intent.filename)) {
        const path = join(dir, name);
        if (!taken(path)) break; // names are taken in order
        if (!regularFile(path)) continue; // a link or a folder is never this write
        const bytes = readFileSync(path);
        if (bytes.length === intent.bytes && sha256(bytes) === intent.sha256) {
          rmSync(temp, { force: true });
          return Promise.resolve({
            outcome: 'applied',
            filename: name,
            delivery: 'folder',
            evidence: { check: 'name, size and sha256 match', sha256: intent.sha256 },
          });
        }
      }
      if (existsSync(temp)) {
        rmSync(temp, { force: true });
        return Promise.resolve({
          outcome: 'not_applied',
          evidence: { check: 'the temporary file was there and never got its name; removed' },
        });
      }
      return Promise.resolve({
        outcome: 'not_applied',
        evidence: { check: 'no temporary file and no file with this content' },
      });
    },
  };
}
