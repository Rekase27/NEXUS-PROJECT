#!/usr/bin/env node
/**
 * @nexus/worker: the headless Node runtime (ADR-0002).
 *
 * Phase 4 commands:
 *   nexus-worker                           what is installed
 *   nexus-worker status --data <dir>       take ownership of the data folder, recover, report
 *   nexus-worker copy --data <dir> --to <dir>   copy the data to another folder, checked
 */
import { pathToFileURL } from 'node:url';
import { packageInfo as engine } from '@nexus/engine';
import { packageInfo as schema } from '@nexus/schema';
import { packageInfo as storage, StorageError } from '@nexus/storage';
import { openRuntime } from './runtime.js';
import { copyToFolder, storagePrompt } from './storage.js';

export { checkSafeFilename, folderOutput, candidateNames, tempName } from './files.js';
export { addressAllowed, classifyAddress, nodeHttpAdapter } from './http.js';
export type { AddressClass, BlockedRequest, NodeHttpOptions } from './http.js';
export { openRuntime, randomIds, systemClock, WORKER_CAPABILITIES } from './runtime.js';
export type { Runtime, RuntimeOptions } from './runtime.js';
export { copyToFolder, DESTINATIONS, storagePrompt } from './storage.js';
export type { Destination, StoragePrompt } from './storage.js';

export function describe(): string {
  const parts = [schema, engine, storage].map((p) => `${p.name} (Phase ${p.phase})`);
  return `nexus-worker: durable runs and recovery; no command runs workflows yet. Packages: ${parts.join(', ')}`;
}

function arg(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export async function main(
  args: string[],
  out: (line: string) => void = console.log,
): Promise<number> {
  const [command] = args;
  if (!command) {
    out(describe());
    return 0;
  }
  const dataDir = arg(args, '--data');
  if (!dataDir || (command !== 'status' && command !== 'copy')) {
    out('Usage: nexus-worker status --data <dir> | copy --data <dir> --to <dir>');
    return 2;
  }
  let runtime;
  try {
    runtime = await openRuntime({ dataDir });
  } catch (error) {
    if (error instanceof StorageError) {
      out(`Can’t open ${dataDir}: ${error.message}`);
      return error.code === 'BUSY' ? 3 : 1;
    }
    throw error;
  }
  try {
    if (command === 'copy') {
      const to = arg(args, '--to');
      if (!to) {
        out('Usage: nexus-worker copy --data <dir> --to <dir>');
        return 2;
      }
      const copy = await copyToFolder(runtime.store, to);
      out(
        `Copied ${copy.runs} runs (${copy.events} records) to ${copy.file}; the copy was checked (${copy.digest}). Nothing was deleted.`,
      );
      return 0;
    }
    out(`Data folder ${dataDir}: owner generation ${runtime.generation}.`);
    for (const { runId, from } of runtime.found) {
      const view = await runtime.engine.load(runId);
      out(
        `  ${runId}: ${view.state}${from !== view.state ? ` (was ${from})` : ''}${view.reason ? `: ${view.reason}` : ''}`,
      );
    }
    if (runtime.found.length === 0) out('  No run needs you.');
    const prompt = storagePrompt(await runtime.store.health());
    if (prompt) {
      out(`${prompt.title}.\n${prompt.body}`);
      for (const d of prompt.destinations)
        out(`  - ${d.label}${d.available ? '' : ` (${d.note})`}`);
    }
    return 0;
  } finally {
    await runtime.close();
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
