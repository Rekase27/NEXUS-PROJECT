#!/usr/bin/env node
/**
 * @nexus/worker: the headless Node runtime (ADR-0002).
 *
 * Commands (Phase 4 and 5):
 *   nexus-worker                           what is installed
 *   nexus-worker status --data <dir>       take ownership of the data folder, recover, report
 *   nexus-worker copy --data <dir> --to <dir>   copy the data to another folder, checked
 *   nexus-worker export | import | audit | retention | delete   the data lifecycle (see USAGE)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { packageInfo as engine } from '@nexus/engine';
import { packageInfo as schema } from '@nexus/schema';
import { packageInfo as storage, StorageError } from '@nexus/storage';
import { openRuntime } from './runtime.js';
import type { RetentionCategory } from './data.js';
import { copyToFolder, storagePrompt } from './storage.js';

export { checkSafeFilename, folderOutput, candidateNames, tempName } from './files.js';
export { addressAllowed, classifyAddress, nodeHttpAdapter } from './http.js';
export type { AddressClass, BlockedRequest, NodeHttpOptions } from './http.js';
export { openRuntime, randomIds, systemClock, WORKER_CAPABILITIES } from './runtime.js';
export type { Runtime, RuntimeOptions } from './runtime.js';
export { copyToFolder, DESTINATIONS, storagePrompt } from './storage.js';
export {
  createWorkspace,
  RETENTION_CATEGORIES,
  SETTABLE_RETENTION,
  WorkflowNotConfirmedError,
} from './data.js';
export type {
  DeleteResult,
  ImportPreview,
  ImportResult,
  Retention,
  RetentionCategory,
  RetentionResult,
  Workspace,
} from './data.js';
export type { Destination, StoragePrompt } from './storage.js';

const COMMANDS = ['status', 'copy', 'export', 'import', 'audit', 'retention', 'delete'];
const USAGE = [
  'Usage: nexus-worker <command> --data <dir>',
  '  status',
  '  copy --to <dir>',
  '  export --to <file>',
  '  import --from <file> [--apply]',
  '  audit',
  '  retention [--set history|diagnostics --days <n>|forever [--copy-made]]',
  '  delete --run <runId>',
].join('\n');

export function describe(): string {
  const parts = [schema, engine, storage].map((p) => `${p.name} (Phase ${p.phase})`);
  return `nexus-worker: durable runs and recovery, network protections and the data lifecycle; no command runs workflows yet. Packages: ${parts.join(', ')}`;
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
  if (!dataDir || !COMMANDS.includes(command)) {
    out(USAGE);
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
        out(USAGE);
        return 2;
      }
      const copy = await copyToFolder(runtime.store, to);
      runtime.data.audit('data.copied', {
        runs: copy.runs,
        events: copy.events,
        digest: copy.digest,
      });
      out(
        `Copied ${copy.runs} runs (${copy.events} records) to ${copy.file}; the copy was checked (${copy.digest}). Nothing was deleted.`,
      );
      return 0;
    }
    if (command === 'export') {
      const to = arg(args, '--to');
      if (!to) {
        out(USAGE);
        return 2;
      }
      const { text, manifest } = await runtime.data.exportData();
      writeFileSync(to, text, { flag: 'wx' });
      out(
        `Exported to ${to} (format ${manifest.formatVersion}, package ${manifest.packageId}). It never holds ${manifest.excludes.join(', ')}.`,
      );
      return 0;
    }
    if (command === 'import') {
      const from = arg(args, '--from');
      if (!from) {
        out(USAGE);
        return 2;
      }
      const text = readFileSync(from, 'utf8');
      const preview = await runtime.data.previewImport(text);
      if (!preview.ok) {
        runtime.data.audit('data.import-refused', { reason: preview.reason });
        out(`Not imported (${preview.reason}): ${preview.message}`);
        return 1;
      }
      for (const w of preview.warnings) out(`Warning: ${w}`);
      for (const w of preview.workflows) {
        out(`Workflow ${w.name} (${w.id} v${w.version}): ${w.status}`);
        out(
          `  hosts: ${w.review.hosts.join(', ') || 'none'}${w.review.hostsDecidedAtRunTime.length ? `; decided at run time in ${w.review.hostsDecidedAtRunTime.join(', ')}` : ''}`,
        );
        out(`  permissions: ${w.review.permissions.join(', ') || 'none'}; credentials: none`);
      }
      out(
        `Runs: ${preview.runs.length} (${preview.runs.filter((r) => r.status === 'new').length} new)`,
      );
      for (const n of preview.notes) out(n);
      if (!args.includes('--apply')) {
        out('Nothing was imported. Run again with --apply to import.');
        return 0;
      }
      const result = await runtime.data.applyImport(text);
      if (!result.ok) {
        out(`Not imported (${result.reason}): ${result.message}`);
        return 1;
      }
      out(
        `Imported ${result.workflowsAdded} workflows (switched off until you confirm) and ${result.runsAdded} runs of history; skipped ${result.skipped}.${result.conflicts.length ? ` Conflicts, not imported: ${result.conflicts.join('; ')}.` : ''}`,
      );
      return 0;
    }
    if (command === 'audit') {
      for (const e of runtime.data.auditLog())
        out(`${e.seq} ${e.at} ${e.type} ${JSON.stringify(e.detail)}`);
      return 0;
    }
    if (command === 'retention') {
      const category = arg(args, '--set') as RetentionCategory | undefined;
      if (category) {
        const raw = arg(args, '--days');
        const value = raw === undefined || raw === 'forever' ? 'forever' : { days: Number(raw) };
        const result = runtime.data.setRetention(category, value, {
          copyMade: args.includes('--copy-made'),
        });
        if (!result.ok) {
          out(result.message);
          return 1;
        }
      }
      for (const [c, v] of Object.entries(runtime.data.retention()))
        out(`${c}: ${v === 'forever' ? 'kept until you delete it' : `${v.days} days`}`);
      return 0;
    }
    if (command === 'delete') {
      const runId = arg(args, '--run');
      if (!runId) {
        out(USAGE);
        return 2;
      }
      const result = await runtime.data.deleteRun(runId);
      if (!result.deleted) {
        out(result.refused ?? 'Not deleted.');
        return 1;
      }
      out(`Deleted ${runId}. Not reached by this deletion:`);
      for (const n of result.notReached) out(`  - ${n}`);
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
