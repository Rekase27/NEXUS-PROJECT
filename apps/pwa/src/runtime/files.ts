/**
 * Save File in the app (D-038): the file is offered, and the user saves it
 * with a tap. Until then it is kept in the store, so closing the app doesn't
 * lose it, and recovery can check whether the step had finished.
 */
import type { FileIntent, FileOutputAdapter, FileResult, FileVerification } from '@nexus/engine';
import { StorageError } from '@nexus/storage';
import type { IndexedDbStore, OfferedFile } from '@nexus/storage/browser';

const hex = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

type FileStore = Pick<IndexedDbStore, 'putFile' | 'getFile'>;

export function offeredFiles(store: FileStore): FileOutputAdapter {
  return {
    async save(file, signal): Promise<FileResult> {
      if (signal.aborted)
        return {
          kind: 'failed',
          code: 'FILE_WRITE_FAILED',
          written: false,
          message: 'Stopped before saving.',
        };
      try {
        await store.putFile({
          opId: file.opId,
          filename: file.filename,
          mimeType: file.mimeType,
          bytes: file.bytes,
          sha256: await hex(file.bytes),
          offered: new Date().toISOString(),
        });
        return { kind: 'saved', filename: file.filename, delivery: 'offered' };
      } catch (error) {
        // A transaction is all or nothing, so nothing of the file was kept. A
        // window that lost ownership must stop, not report a failed step.
        if (error instanceof StorageError && error.code === 'STALE_OWNER') throw error;
        return {
          kind: 'failed',
          code: 'FILE_WRITE_FAILED',
          written: false,
          message: (error as Error).message,
        };
      }
    },
    async verify(intent: FileIntent): Promise<FileVerification> {
      const file = await store.getFile(intent.opId);
      if (!file) return { outcome: 'not_applied', evidence: { offered: false } };
      const sha256 = await hex(file.bytes);
      const same = sha256 === (/[0-9a-f]{64}$/.exec(intent.sha256)?.[0] ?? '');
      return same
        ? {
            outcome: 'applied',
            filename: file.filename,
            delivery: 'offered',
            evidence: { offered: true, sha256 },
          }
        : { outcome: 'unknown', evidence: { offered: true, sha256 } };
    },
  };
}

/** Hands a file to the browser's download. Call it from the user's tap. */
export function download(file: Pick<OfferedFile, 'filename' | 'mimeType' | 'bytes'>): void {
  const url = URL.createObjectURL(
    new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.mimeType }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.append(link);
  link.click();
  link.remove();
  // iOS shows the file from this address, so it stays valid for a while.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}
