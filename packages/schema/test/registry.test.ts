import { describe, expect, it } from 'vitest';
import {
  defaultRegistry,
  NodeRegistry,
  RegistryError,
  type CompiledValidator,
} from '@nexus/schema';

const accept: CompiledValidator = () => true;

describe('node registry', () => {
  it('holds the five MVP node types (§6)', () => {
    expect(
      defaultRegistry()
        .list()
        .map((n) => `${n.manifest.type}@${n.manifest.typeVersion}`)
        .sort(),
    ).toEqual([
      'core.condition@1',
      'core.http-request@1',
      'core.manual-trigger@1',
      'core.save-file@1',
      'core.transform-json@1',
    ]);
  });

  it('refuses a duplicate registration', () => {
    const registry = defaultRegistry();
    const manifest = registry.get('core.condition', 1)!.manifest;
    expect(() => registry.register(manifest, accept)).toThrow(RegistryError);
  });

  it('refuses a manifest that fails the meta-schema', () => {
    const registry = new NodeRegistry();
    const good = defaultRegistry().get('core.transform-json', 1)!.manifest;
    expect(() => registry.register({ ...good, type: 'Bad Type' }, accept)).toThrow(
      /Manifest refused/,
    );
    expect(() =>
      registry.register({ ...good, typeVersion: 2, timeouts: undefined }, accept),
    ).toThrow(RegistryError);
    expect(() =>
      registry.register({ ...good, typeVersion: 2, permissions: ['everything'] }, accept),
    ).toThrow(RegistryError);
    const trigger = defaultRegistry().get('core.manual-trigger', 1)!.manifest;
    expect(() =>
      registry.register(
        { ...trigger, type: 'test.trigger', ports: { inputs: ['main'], outputs: ['main'] } },
        accept,
      ),
    ).toThrow(RegistryError);
  });

  it('accepts a further node type and version', () => {
    const registry = defaultRegistry();
    const m = registry.get('core.transform-json', 1)!.manifest;
    registry.register({ ...m, typeVersion: 2 }, accept);
    expect(registry.versionsOf('core.transform-json')).toEqual([1, 2]);
  });
});
