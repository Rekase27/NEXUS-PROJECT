/**
 * Save File, version 1 (workflow spec §6.5). Where the file goes is the host's
 * FileOutputAdapter: a folder in the worker, or offered as a download in the
 * PWA (D-038, ESR-6).
 */
import {
  MAX_VALUE_BYTES,
  nexusError,
  type AbortReason,
  type NodeImplementation,
} from '@nexus/engine';
import { fromBase64, sha256Bytes, utf8 } from './bytes.js';
import { typeOf } from './json.js';

const MIME: Record<string, string> = {
  json: 'application/json',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  html: 'text/html',
  xml: 'application/xml',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  zip: 'application/zip',
};

export function checkFilename(name: unknown): string | undefined {
  if (typeof name !== 'string') return `The file name must be text; it is ${typeOf(name)}.`;
  if (name.length < 1 || name.length > 200) return 'The file name must be 1 to 200 characters.';
  if (/[/\\]/.test(name)) return 'The file name can’t contain / or \\.';
  if ([...name].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f))
    return 'The file name can’t contain control characters.';
  if (name === '.' || name === '..' || name.startsWith('.'))
    return 'The file name can’t start with a dot.';
  return undefined;
}

export function mimeTypeFor(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return (dot > 0 && MIME[filename.slice(dot + 1).toLowerCase()]) || 'application/octet-stream';
}

export const saveFile: NodeImplementation = {
  type: 'core.save-file',
  typeVersion: 1,
  async execute(ctx, _input, config) {
    const filename = config['filename'];
    const bad = checkFilename(filename);
    if (bad)
      return {
        error: nexusError('TYPE_MISMATCH', bad, 'file', {
          hint: 'Give the file a plain name, such as report.json.',
        }),
        sent: false,
      };
    const name = filename as string;
    const content = config['content'];
    const format = typeof config['format'] === 'string' ? config['format'] : 'text';
    let bytes: Uint8Array | undefined;
    if (format === 'text') {
      if (typeof content !== 'string') {
        return {
          error: nexusError(
            'TYPE_MISMATCH',
            `The "text" format needs text; the content is ${typeOf(content)}.`,
            'file',
            { hint: 'Use the "json" format to save other values.' },
          ),
          sent: false,
        };
      }
      bytes = utf8(content);
    } else if (format === 'json') {
      bytes = utf8(JSON.stringify(content ?? null));
    } else {
      bytes = typeof content === 'string' ? fromBase64(content) : undefined;
      if (!bytes)
        return {
          error: nexusError(
            'TYPE_MISMATCH',
            'The "base64" format needs valid base64 text.',
            'file',
          ),
          sent: false,
        };
    }
    if (bytes.length > MAX_VALUE_BYTES) {
      return {
        error: nexusError(
          'VALUE_TOO_LARGE',
          `The file would be ${bytes.length} bytes; the limit is ${MAX_VALUE_BYTES}.`,
          'data',
        ),
        sent: false,
      };
    }
    const mimeType =
      typeof config['mimeType'] === 'string' ? config['mimeType'] : mimeTypeFor(name);
    const ifExists = (config['ifExists'] ?? 'rename') as 'rename' | 'overwrite' | 'fail';
    const files = ctx.adapters.files;
    if (!files)
      return {
        error: nexusError(
          'CAPABILITY_MISSING',
          'This runtime has no place to save files.',
          'capability',
        ),
        sent: false,
      };

    // The content hash lets recovery tell a finished write from a missing one
    // (execution spec §10.5; OQ-7, D-078).
    const sha256 = await sha256Bytes(bytes);
    const op = await ctx.recordOperation({
      kind: 'file',
      summary: { filename: name, bytes: bytes.length, sha256, mimeType, ifExists },
    });
    if (ctx.signal.aborted) {
      const code = (ctx.signal.reason as AbortReason | undefined)?.code ?? 'CANCELLED';
      return {
        error: nexusError(
          code,
          code === 'TIMEOUT'
            ? 'The step ran out of time before saving.'
            : 'Cancelled before saving.',
          code === 'TIMEOUT' ? 'timeout' : 'cancelled',
        ),
        sent: false,
      };
    }
    await op.dispatching();
    const result = await files.save(
      { opId: op.opId, filename: name, bytes, mimeType, ifExists },
      ctx.signal,
    );
    if (result.kind === 'failed') {
      const outcome = result.written === false ? 'none' : 'uncertain';
      const error = nexusError(result.code, result.message, 'file', {
        outcome,
        hint:
          result.code === 'FILE_EXISTS'
            ? 'Choose another name, or set ifExists to "rename" or "overwrite".'
            : 'Check the output folder and the free space.',
      });
      return result.written === false ? { error, sent: false } : { error };
    }
    return {
      port: 'main',
      value: {
        filename: result.filename,
        bytes: bytes.length,
        mimeType,
        delivery: result.delivery,
      },
    };
  },
  // OQ-7: the write was verified after an interruption; the result is what
  // execute() would have returned.
  recoverOutput(intent, verified) {
    if (typeof intent !== 'object' || intent === null || Array.isArray(intent)) return undefined;
    const { bytes, mimeType } = intent;
    if (typeof bytes !== 'number' || typeof mimeType !== 'string') return undefined;
    return {
      port: 'main',
      value: { filename: verified.filename, bytes, mimeType, delivery: verified.delivery },
    };
  },
};
