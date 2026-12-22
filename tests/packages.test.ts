// Phase 1: the packages build, link through the workspace and describe
// themselves. No workflow, execution or storage logic exists yet.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageInfo as data } from '@nexus/data';
import { packageInfo as engine } from '@nexus/engine';
import { packageInfo as nodes } from '@nexus/nodes';
import { packageInfo as schema } from '@nexus/schema';
import { packageInfo as storage } from '@nexus/storage';
import { packageInfo as testing } from '@nexus/testing';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('workspace packages', () => {
  it('each package names itself and the phase that fills it', () => {
    expect([schema, engine, nodes, storage, data, testing].map((p) => [p.name, p.phase])).toEqual([
      ['@nexus/schema', 2],
      ['@nexus/engine', 5],
      ['@nexus/nodes', 3],
      ['@nexus/storage', 5],
      ['@nexus/data', 2],
      ['@nexus/testing', 4],
    ]);
  });
  it('the engine and schema are marked platform-neutral', () => {
    expect(schema.platformNeutral && engine.platformNeutral).toBe(true);
  });
  it('the worker runs and says no workflow can run yet', () => {
    const out = execFileSync(process.execPath, [path.join(root, 'apps/worker/dist/main.js')], {
      encoding: 'utf8',
    });
    expect(out).toMatch(
      /durable runs and recovery, network protections and the data lifecycle; no command runs workflows yet/,
    );
  });
});
