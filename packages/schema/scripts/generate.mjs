// Generates src/generated/validators.ts from schemas/*.json and manifests/*.json.
//
// Why generated: Ajv normally compiles schemas at run time with `new Function`,
// which is a form of eval. The security spec forbids eval (§15 item 6), and a
// strict Content Security Policy in the PWA would block it. Ajv's standalone
// mode writes the same checks out as plain code at build time instead, so the
// engine never evaluates code at run time. Usage:
//   node scripts/generate.mjs          write the file
//   node scripts/generate.mjs --check  exit 1 if the file is out of date
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(root, 'src/generated/validators.ts');
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

// Stand-ins for Ajv's run-time helpers, for JSON values only.
const HELPERS = {
  // Deep equality of JSON values (what ajv/dist/runtime/equal does for JSON).
  'ajv/dist/runtime/equal': `function equal(a, b) {
  if (a === b) return true;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!equal(a[i], b[i])) return false;
      return true;
    }
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !equal(a[k], b[k])) return false;
    return true;
  }
  return a !== a && b !== b;
}`,
  // String length in code points, so a pair of surrogates counts once.
  'ajv/dist/runtime/ucs2length': `function ucs2length(text) {
  let n = 0;
  for (const _ of text) n++;
  return n;
}`,
};

export function generate() {
  const workflowSchema = readJson(path.join(root, 'schemas/workflow.schema.json'));
  const metaSchema = readJson(path.join(root, 'schemas/node-manifest.schema.json'));
  const files = readdirSync(path.join(root, 'manifests'))
    .filter((f) => f.endsWith('.json'))
    .sort();
  const manifests = files.map((f) => readJson(path.join(root, 'manifests', f)));

  const ajv = new Ajv2020.default({
    code: { source: true, esm: true, lines: false },
    allErrors: true,
    strict: true,
    strictTypes: false,
    strictTuples: false,
    strictRequired: false,
    validateFormats: false,
  });
  ajv.addKeyword({ keyword: 'x-nexus-template', schemaType: 'boolean' });
  // Condition's rule values: a reference that finds nothing becomes a "missing"
  // marker instead of an error (workflow spec §6.3). Read by the engine.
  ajv.addKeyword({ keyword: 'x-nexus-missing', schemaType: 'string' });
  ajv.addSchema(workflowSchema, 'workflow');
  ajv.addSchema(metaSchema, 'manifest');
  const checkManifest = ajv.compile(metaSchema);

  const exportsMap = { validateWorkflowStructure: 'workflow', validateManifestSchema: 'manifest' };
  const configNames = {};
  const outputNames = {};
  for (const [i, m] of manifests.entries()) {
    if (!checkManifest(m)) {
      throw new Error(
        `${files[i]} fails the manifest meta-schema: ${ajv.errorsText(checkManifest.errors)}`,
      );
    }
    const key = `${m.type}@${m.typeVersion}`;
    if (files[i] !== `${key}.json`) throw new Error(`${files[i]} must be named ${key}.json`);
    const { $schema: _ignored, ...configSchema } = m.configSchema;
    const id = `config:${key}`;
    ajv.addSchema({ ...configSchema, $id: id }, id);
    const name = `config_${key.replace(/[^a-z0-9]/g, '_')}`;
    exportsMap[name] = id;
    configNames[key] = name;
    outputNames[key] = {};
    for (const [port, schema] of Object.entries(m.outputSchema).sort()) {
      const outId = `output:${key}/${port}`;
      ajv.addSchema({ ...schema, $id: outId }, outId);
      const outName = `output_${key.replace(/[^a-z0-9]/g, '_')}_${port.replace(/[^a-z0-9]/g, '_')}`;
      exportsMap[outName] = outId;
      outputNames[key][port] = outName;
    }
  }

  let code = standaloneCode.default(ajv, exportsMap);
  // Ajv's output still loads two small run-time helpers with require(), from
  // CommonJS files a browser can't import. Write them in instead, so the
  // generated file depends on nothing and runs unchanged in Node and browsers.
  code = code.replace(/const (\w+) = require\("([^"]+)"\)\.default;/g, (_m, name, mod) => {
    const helper = HELPERS[mod];
    if (!helper) throw new Error(`No inline helper for ${mod}`);
    return `const ${name} = ${helper};`;
  });
  if (/require\(/.test(code)) throw new Error('Unexpected require() left in generated code');
  if (/\bnew Function\b|\beval\(/.test(code))
    throw new Error('Generated code must not evaluate code');

  const header = [
    '// @ts-nocheck',
    '// GENERATED by packages/schema/scripts/generate.mjs. Do not edit: change',
    '// schemas/*.json or manifests/*.json, then run `pnpm --filter @nexus/schema generate`.',
    '',
  ].join('\n');
  const data = [
    `export const workflowSchema = ${JSON.stringify(workflowSchema)};`,
    `export const manifestMetaSchema = ${JSON.stringify(metaSchema)};`,
    `export const builtInManifests = ${JSON.stringify(manifests)};`,
    `export const builtInConfigValidators = {${Object.entries(configNames)
      .map(([k, n]) => `${JSON.stringify(k)}: ${n}`)
      .join(', ')}};`,
    `export const builtInOutputValidators = {${Object.entries(outputNames)
      .map(
        ([k, ports]) =>
          `${JSON.stringify(k)}: {${Object.entries(ports)
            .map(([port, n]) => `${JSON.stringify(port)}: ${n}`)
            .join(', ')}}`,
      )
      .join(', ')}};`,
  ].join('\n');
  return `${header}${code.replace(/^"use strict";/, '')}\n${data}\n`;
}

const text = generate();
if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(out, 'utf8');
  } catch {
    // missing counts as out of date
  }
  if (current !== text) {
    console.error(
      'src/generated/validators.ts is out of date: run `pnpm --filter @nexus/schema generate`.',
    );
    process.exit(1);
  }
  console.log('src/generated/validators.ts is up to date.');
} else {
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log(`wrote ${path.relative(root, out)}`);
}
