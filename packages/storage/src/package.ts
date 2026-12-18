/**
 * The export package (D-073; database spec §11.1; G1-11 candidate):
 * platform-neutral, so the PWA can read and write the same format later.
 *
 * One JSON document: a manifest and named parts. Each part is a canonical JSON
 * text with its SHA-256 in the manifest, so damage anywhere is found before
 * anything is imported. A checksum shows damage, not who made the package:
 * it is not a signature (G1-11 finding F2).
 *
 * Versions (D-073): a newer major version is refused; a newer minor version
 * is read, with a warning that some details may be dropped.
 */
import { canonicalize, isRedactedHeaderName, sha256Hex } from '@nexus/schema';

export const EXPORT_FORMAT = 'nexus-export';
export const EXPORT_FORMAT_VERSION = '1.0';
/** ASSUMPTION (G1-11): the largest package NEXUS reads, 50 MB. */
export const MAX_PACKAGE_BYTES = 50 * 1000 * 1000;

const REDACTED = '[redacted]';

export interface ExportWorkflow {
  readonly id: string;
  readonly version: number;
  readonly hash: string;
  readonly definition: unknown;
}

export interface ExportRun {
  readonly runId: string;
  /** The run's journal, as stored (already redacted, security spec §11.3). */
  readonly events: readonly unknown[];
}

export interface ExportContent {
  readonly workflows: readonly ExportWorkflow[];
  readonly runs: readonly ExportRun[];
}

export interface ExportPart {
  readonly name: string;
  readonly sha256: string;
  readonly bytes: number;
}

export interface ExportManifest {
  readonly format: typeof EXPORT_FORMAT;
  readonly formatVersion: string;
  readonly packageId: string;
  readonly createdAt: string;
  readonly parts: readonly ExportPart[];
  /**
   * What a package never holds (database spec §11.1): credentials, device
   * trust, ownership and permissions. Stated so a reader can see it.
   */
  readonly excludes: readonly string[];
}

export type PackageRefusal =
  'too-large' | 'not-an-export' | 'malformed' | 'damaged' | 'newer' | 'contains-secret';

export type ReadPackageResult =
  | {
      readonly ok: true;
      readonly manifest: ExportManifest;
      readonly content: ExportContent;
      readonly warnings: readonly string[];
    }
  | { readonly ok: false; readonly reason: PackageRefusal; readonly message: string };

export const EXCLUDED_FROM_EXPORT = [
  'credentials and secrets',
  'device trust and pairing material',
  'data-folder ownership',
  'permissions and settings',
  'the audit history',
] as const;

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

/** Builds a package. The same content gives the same parts and checksums. */
export async function buildPackage(
  content: ExportContent,
  meta: { packageId: string; createdAt: string },
): Promise<string> {
  const bodies: Record<string, string> = {
    workflows: canonicalize(content.workflows),
    runs: canonicalize(content.runs),
  };
  const found = findSecret(content);
  if (found) throw new Error(`Refusing to export: ${found}.`);
  const parts: ExportPart[] = [];
  for (const [name, text] of Object.entries(bodies))
    parts.push({ name, sha256: `sha256:${await sha256Hex(text)}`, bytes: utf8Length(text) });
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    packageId: meta.packageId,
    createdAt: meta.createdAt,
    parts,
    excludes: [...EXCLUDED_FROM_EXPORT],
  };
  return canonicalize({ manifest, parts: bodies });
}

/**
 * Where a secret shows through: a value under a redacted header name that
 * isn't `[redacted]`. Undefined when there is none.
 */
export function findSecret(value: unknown, path = ''): string | undefined {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findSecret(value[i], `${path}/${i}`);
      if (hit) return hit;
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isRedactedHeaderName(k) && v !== REDACTED) return `a ${k} value at ${path}/${k}`;
      const hit = findSecret(v, `${path}/${k}`);
      if (hit) return hit;
    }
  }
  return undefined;
}

const refuse = (reason: PackageRefusal, message: string): ReadPackageResult => ({
  ok: false,
  reason,
  message,
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** Reads and checks a package. Nothing is trusted until every check passes. */
export async function readPackage(
  text: string,
  options: { maxBytes?: number } = {},
): Promise<ReadPackageResult> {
  const max = options.maxBytes ?? MAX_PACKAGE_BYTES;
  if (text.length > max || utf8Length(text) > max)
    return refuse('too-large', `The package is bigger than ${max} bytes.`);
  let doc: unknown;
  try {
    doc = JSON.parse(text) as unknown;
  } catch {
    return refuse('not-an-export', 'This file isn’t a NEXUS export: it isn’t JSON.');
  }
  if (!isObject(doc) || !isObject(doc['manifest']) || doc['manifest']['format'] !== EXPORT_FORMAT)
    return refuse('not-an-export', 'This file isn’t a NEXUS export.');
  const m = doc['manifest'];
  const version = typeof m['formatVersion'] === 'string' ? m['formatVersion'] : '';
  const match = /^(\d+)\.(\d+)$/.exec(version);
  if (!match) return refuse('malformed', 'The package has no readable format version.');
  const [ourMajor, ourMinor] = EXPORT_FORMAT_VERSION.split('.').map(Number) as [number, number];
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (major > ourMajor)
    return refuse(
      'newer',
      `The package is format ${version}; this NEXUS reads up to ${EXPORT_FORMAT_VERSION}. Update NEXUS to import it.`,
    );
  const warnings: string[] = [];
  if (major === ourMajor && minor > ourMinor)
    warnings.push(
      `The package is format ${version}, newer than this NEXUS (${EXPORT_FORMAT_VERSION}): some details may be dropped.`,
    );
  if (
    typeof m['packageId'] !== 'string' ||
    typeof m['createdAt'] !== 'string' ||
    !Array.isArray(m['parts']) ||
    !isObject(doc['parts'])
  )
    return refuse('malformed', 'The package’s manifest is incomplete.');
  const bodies = doc['parts'];
  const declared = new Map<string, ExportPart>();
  for (const p of m['parts'] as unknown[]) {
    if (
      !isObject(p) ||
      typeof p['name'] !== 'string' ||
      typeof p['sha256'] !== 'string' ||
      typeof p['bytes'] !== 'number'
    )
      return refuse('malformed', 'A part in the manifest is incomplete.');
    declared.set(p['name'], p as unknown as ExportPart);
  }
  const parsed: Record<string, unknown> = {};
  for (const name of ['workflows', 'runs']) {
    const part = declared.get(name);
    const body = bodies[name];
    if (!part || typeof body !== 'string')
      return refuse('malformed', `The package has no ${name} part.`);
    if (utf8Length(body) !== part.bytes || `sha256:${await sha256Hex(body)}` !== part.sha256)
      return refuse(
        'damaged',
        `The ${name} part doesn’t match its checksum: the package is damaged.`,
      );
    try {
      parsed[name] = JSON.parse(body) as unknown;
    } catch {
      return refuse('damaged', `The ${name} part isn’t valid JSON.`);
    }
  }
  for (const name of Object.keys(bodies))
    if (!declared.has(name)) return refuse('malformed', `The part ${name} isn’t in the manifest.`);

  const workflows = parsed['workflows'];
  const runs = parsed['runs'];
  if (
    !Array.isArray(workflows) ||
    !workflows.every(
      (w) =>
        isObject(w) &&
        typeof w['id'] === 'string' &&
        Number.isInteger(w['version']) &&
        typeof w['hash'] === 'string' &&
        isObject(w['definition']),
    )
  )
    return refuse('malformed', 'The workflows part isn’t a list of workflows.');
  if (
    !Array.isArray(runs) ||
    !runs.every((r) => isObject(r) && typeof r['runId'] === 'string' && Array.isArray(r['events']))
  )
    return refuse('malformed', 'The runs part isn’t a list of runs.');
  const content: ExportContent = {
    workflows: workflows as unknown as ExportWorkflow[],
    runs: runs as unknown as ExportRun[],
  };
  const secret = findSecret(content);
  if (secret)
    return refuse(
      'contains-secret',
      `The package holds ${secret}; NEXUS never imports credentials.`,
    );
  return { ok: true, manifest: m as unknown as ExportManifest, content, warnings };
}
