#!/usr/bin/env node
/**
 * @nexus/worker: the headless Node runtime (ADR-0002). Phase 1 has no engine,
 * so this entry point only reports what is installed.
 */
import { pathToFileURL } from 'node:url';
import { packageInfo as engine } from '@nexus/engine';
import { packageInfo as schema } from '@nexus/schema';
import { packageInfo as storage } from '@nexus/storage';

export function describe(): string {
  const parts = [schema, engine, storage].map((p) => `${p.name} (Phase ${p.phase})`);
  return `nexus-worker: foundation only; no workflow can run yet. Packages: ${parts.join(', ')}`;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  console.log(describe());
}
