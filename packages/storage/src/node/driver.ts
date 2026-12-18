/**
 * The few parts of `better-sqlite3` used here, typed locally (no types
 * package is approved). Loaded with `createRequire`: it is a CommonJS module.
 * It must be installed without install scripts, so its prebuilt binary is
 * used and nothing is compiled (D-057).
 */
import { createRequire } from 'node:module';

export interface Statement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface Database {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  pragma(sql: string, options?: { simple?: boolean }): unknown;
  backup(destination: string): Promise<unknown>;
  close(): void;
  readonly inTransaction: boolean;
}

type DatabaseConstructor = new (
  file: string,
  options?: { timeout?: number; readonly?: boolean; fileMustExist?: boolean },
) => Database;

let ctor: DatabaseConstructor | undefined;

export function openDatabase(
  file: string,
  options?: { timeout?: number; readonly?: boolean; fileMustExist?: boolean },
): Database {
  ctor ??= createRequire(import.meta.url)('better-sqlite3') as DatabaseConstructor;
  return new ctor(file, options);
}

/** better-sqlite3 errors carry SQLite's code, such as `SQLITE_FULL`. */
export function sqliteCode(error: unknown): string {
  return typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : '';
}
