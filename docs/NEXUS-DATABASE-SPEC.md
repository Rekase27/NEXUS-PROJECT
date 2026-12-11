# NEXUS Database Specification

**Status:** Draft v0.1, not yet reviewed by the product owner  
**Date:** 11 December 2026  
**Scope:** The storage-adapter contract every store must meet, the records each store keeps, the SQLite store in the Node worker, the IndexedDB store in the PWA, migrations, retention, backup, export and restore. What gets written when is the execution spec's job; how secrets are kept is the security spec's.

**Sources:**
- roadmap Phase 4 and Phase 5 (tasks, data domains, storage principles, acceptance);
- engineering rules §6 and §8;
- the approved architecture §4 and §7, and the approved workflow and connector specs;
- the execution spec (draft);
- platform constraints C-111 to C-116, C-302, C-403 and proof P-2;
- decisions D-008 and D-017; consistency review M-7; workspace review R2; the decision log's "Deliberately left open" item on the SQLite library.

---

## 1. Summary

- **One storage contract, three adapters.** The engine talks only to a storage interface (§3). The worker supplies a SQLite adapter, the PWA an IndexedDB adapter, and tests an in-memory adapter. All three must pass the same conformance tests.
- **A write counts only once it is committed and durable.** This is what makes "save before acting" (execution spec §10) true on both platforms (consistency review M-7).
- **Each store is authoritative for its own runtime.** Nothing is shared or synced between the worker and the PWA in the MVP (D-017). Records are still designed to be sync-ready (§4.2).
- **SQLite library: Node's built-in `node:sqlite` is proposed,** behind the adapter, with a proof at the start of Phase 4 and `better-sqlite3` as the fallback (§5.1).
- **Users can keep a copy:** the worker backs up to a file; the PWA exports everything to a file the user saves to Files (§8). This matters because browser storage can still be evicted (C-112).

## 2. Data domains

From roadmap Phase 5 "Suggested data domains", adjusted for the MVP:

| Domain | Records | MVP |
|---|---|---|
| Workflows | Current definition, past versions | Yes |
| Executions | Executions, steps, attempts | Yes |
| Operations | Operation records (execution spec §6) | Yes |
| Files | Files the PWA has offered but not yet discarded (workflow spec §6.5) | PWA only |
| Runner | The runner record and fencing token (execution spec §8) | Yes |
| Settings | Worker output folder, user preferences | Yes |
| Credentials | Non-secret credential definitions only; secret values never (security spec §4) | Yes |
| Audit | Security-relevant events (security spec §8) | Yes |
| Connectors | Installed connector metadata | Post-MVP (roadmap Phase 6) |

## 3. Storage-adapter contract

### 3.1 Interface

This is the behaviour, written as a TypeScript-style signature. The code is written in Phase 4.

```ts
interface StorageAdapter {
  open(): Promise<StoreInfo>;            // runs migrations (§6) and returns the schema version
  read<T>(fn: (tx: ReadTx) => T): Promise<T>;
  write<T>(fn: (tx: WriteTx) => T): Promise<T>;   // one atomic, durable transaction
  close(): Promise<void>;
}
```

`ReadTx` and `WriteTx` offer typed operations per domain, such as `getExecution`, `putStep` and `listExecutions`. The full list is fixed in Phase 4 from the records in §4.

### 3.2 Rules every adapter must meet

1. **Atomic.** Everything inside one `write` is committed together or not at all.
2. **Durable on success.** `write` resolves only after the store has committed the transaction durably (§5.3, §5.4 say how). If `write` rejects, nothing in it was committed.
3. **No waiting on anything else inside a transaction.** The function given to `write` may use only the transaction's own operations. It must not wait on a network call, a timer or any other promise. IndexedDB commits a transaction automatically as soon as code waits on anything else, so this rule keeps the behaviour identical on both platforms (consistency review M-7). Adapters detect a breach where they can and fail the write with `STORAGE_FAILED`.
4. **Conditional writes.** A `WriteTx` can check a value and abort the whole transaction if it doesn't match. This is how the fencing token (execution spec §8) and optimistic workflow saves (§4.3) work.
5. **Isolation.** A read sees only committed data. Only one `write` runs at a time per store.
6. **Clear failures.** Every failure is reported as `STORAGE_FAILED` with a reason the user can act on, such as "storage full", "storage was cleared by the system" or "database file is read-only".

### 3.3 Conformance

`packages/storage` holds one conformance test suite. Every adapter must pass all of it: the in-memory adapter in unit tests, the SQLite adapter in the worker's tests, and the IndexedDB adapter in a browser (testing standards §5).

## 4. Records

### 4.1 Common fields

Every record has:

| Field | Meaning |
|---|---|
| `id` | A prefixed ULID, such as `wf_…`, `ex_…`, `st_…`, `op_…`. Created once, never reused. |
| `createdAt`, `updatedAt` | ISO 8601 UTC. |
| `rev` | An integer that increases on every change to the record. |
| `deletedAt` | Set when the user deletes the record; empty otherwise (§4.4). |

### 4.2 Sync-ready, not synced

The MVP has no sync (architecture §7). These choices keep a later sync design open without building it:
- IDs are globally unique ULIDs, never sequence numbers.
- Every change increases `rev`, so changes can be compared.
- Deletion leaves a marker for a while before the record is removed (§4.4).
- Execution, operation and runner records are local by nature and must **never** be synced (engineering rules §8 rule 2). They are kept in separate tables or object stores from workflows so a later sync can leave them out.

### 4.3 Tables

The worker uses these as SQLite tables. The PWA uses one IndexedDB object store per table, with the same fields and the listed indexes.

| Table | Key | Main fields | Indexes |
|---|---|---|---|
| `workflows` | `id` | `name`, `currentVersion`, `definition` (JSON), `definitionHash` | `name`, `updatedAt` |
| `workflow_versions` | `workflowId`, `version` | `definition` (JSON), `definitionHash`, `savedAt` | `workflowId` |
| `executions` | `id` | `workflowId`, `workflowVersion`, `definitionHash`, `state`, `input` (JSON), `handledErrors`, `runtime` (JSON capability report), `engineVersion`, `startedAt`, `endedAt`, `activeMs` | `workflowId` + `startedAt`, `state` |
| `steps` | `id` | `executionId`, `nodeId`, `state`, `port`, `output` (JSON), `error` (JSON), `attempts` (JSON list), `startedAt`, `endedAt` | `executionId` |
| `checkpoints` | `executionId` | `ready` (JSON list of node IDs), `stepCursor` | — |
| `operations` | `id` | `executionId`, `stepId`, `attempt`, `nodeType`, `typeVersion`, `sideEffects`, `idempotency`, `summary` (JSON), `state`, `outcome`, `resolution` (JSON), `startedAt`, `endedAt` | `executionId`, `state` |
| `offered_files` | `id` | `executionId`, `stepId`, `filename`, `mimeType`, `bytes`, `content` (binary), `offeredAt`, `downloadedAt` | `executionId` |
| `runner` | single row | `runnerId`, `fencingToken`, `leaseExpiresAt` | — |
| `settings` | `key` | `value` (JSON) | — |
| `credentials` | `name` | Non-secret definition (security spec §4.2) | — |
| `audit` | `id` | `at`, `event`, `subject`, `details` (JSON, redacted) | `at` |
| `meta` | `key` | `schemaVersion`, `storeId`, `createdAt` | — |

`offered_files` exists in the PWA only. The other tables exist in both stores.

**Saving a workflow** is an optimistic, conditional write: the caller gives the version it started from; if the stored `currentVersion` is different, the save fails with a conflict and nothing is overwritten (engineering rules §8 rule 3). The user chooses to reload, or to save their copy as a new workflow. The new version is written to `workflows` and `workflow_versions` in one transaction.

### 4.4 Deleting

- **Deleting a workflow** sets `deletedAt`. It disappears from lists at once. It is removed for good after 30 days, together with any versions no execution refers to.
- **Deleting an execution** removes it, its steps, checkpoint, operations and offered files, after setting `deletedAt` for the same 30 days.
- **Delete now:** the user can also remove a workflow or execution at once (roadmap Phase 14 "data export and deletion").

## 5. The two stores

### 5.1 Worker: the SQLite library

The decision log left this open, with a proof required. **Proposal: `node:sqlite`**, Node's built-in module.

| | `node:sqlite` (proposed) | `better-sqlite3` (fallback) |
|---|---|---|
| Extra dependency | None | One, with a native part that must be built or downloaded |
| Stability | Release candidate in Node 24.15+ (C-302). Experimental in older Node versions. | Stable and widely used |
| Fits ADR-0003's "avoid dependencies" | Yes | Needs dependency approval |
| Risk | Its API may still change in a minor Node release | Native builds can fail on a new Node version |

**Why `node:sqlite`:** it adds nothing to install, and the risk is contained. Only the SQLite adapter touches it, Node is pinned to 24 LTS (ADR-0003), and the adapter conformance suite catches any change.

**Proof DB-P1, at the start of Phase 4:** the SQLite adapter on `node:sqlite` must pass the conformance suite, plus a crash test: a child process is killed during a stream of writes, and every write reported as committed must be there afterwards. If it fails, the fallback is `better-sqlite3`, which needs the product owner's approval as a new dependency.

### 5.2 Worker: file and settings

- **Location:** one database file in the worker's data folder, set by the `NEXUS_DATA_DIR` setting, default `./.nexus-data/`. The folder is in `.gitignore`. **A database must never be committed:** the repository is public (D-034), and executions hold the user's data.
- **Mode:** write-ahead logging (`journal_mode=WAL`) with `synchronous=FULL`, so a committed transaction survives a crash or power loss.
- **Transactions:** `write` uses `BEGIN IMMEDIATE … COMMIT`. `node:sqlite`'s calls are synchronous, which fits rule 3 in §3.2 naturally.
- **Foreign keys** are switched on, so steps and operations can't point to missing executions.

### 5.3 PWA: IndexedDB

- **Database:** one IndexedDB database named `nexus` on the PWA's origin, with the object stores in §4.3.
- **Durability:** every `write` is a `readwrite` transaction opened with `durability: "strict"` where the browser supports that option. It resolves on the transaction's `complete` event. Whether Safari honours strict durability is proved in increment 2 (proof DB-P2: write, force-quit the app at once, reopen, check). If it doesn't, the PWA still checkpoints after every step, and the testing standards record the measured risk.
- **No wrapper library** in the MVP. A thin adapter over the browser API is enough, and avoids a dependency.
- **Persistent storage:** requested on first launch; the result is shown in Settings, and a warning is shown in a Safari tab (C-112, C-114, proven).
- **Quota:** a home-screen app gets the same quota as Safari (C-111). A full store fails the write with "storage full", and the user is shown how to delete old executions.

## 6. Migrations

1. Each store has a `schemaVersion` in `meta`. It starts at 1.
2. Each migration is a numbered function from version N to N+1. Migrations only go forward.
3. A migration runs inside one transaction (SQLite) or the IndexedDB upgrade transaction. If it fails, the store stays at the old version and the runtime doesn't start, with a clear message.
4. **The worker copies the database file before migrating** (§8.1), so a bad migration can be undone.
5. Every migration has a test that starts from a fixture at the old version and checks the result (roadmap Phase 5 "database migrations are tested").
6. An app opening a store with a newer `schemaVersion` than it knows refuses to write to it, so an older app can't damage newer data.

Workflow documents have their own versioning (workflow spec §11). Database migrations never change a workflow's definition.

## 7. Retention

This resolves workflow spec W-6.

| Records | Kept |
|---|---|
| Workflow versions | Every version an execution refers to, plus the 20 most recent |
| Executions, steps, operations | The 500 most recent per workflow, and every execution in `interrupted` or `needs_attention` until it ends |
| Offered files (PWA) | Until downloaded and 7 days have passed, or until the user discards them |
| Deleted records | 30 days, then removed (§4.4) |
| Audit events | 1 year, or 10,000 events, whichever is reached first (security spec §8) |

Clean-up runs when a runtime starts and after an execution ends, in small transactions so it never blocks a run. The limits are settings, so the user can keep more.

## 8. Backup, export and restore

### 8.1 Worker

- **Backup:** the `backup` command writes a consistent copy of the database to a file, using SQLite's `VACUUM INTO`, while the worker isn't running an execution.
- **Restore:** the `restore` command replaces the database with a backup, only when no runner holds the store. The replaced file is kept as a copy.
- **In Codespaces,** a stopped codespace is deleted after 30 days by default (C-403). The user must download backups they want to keep. **Backups must never be committed** to the public repository.

### 8.2 PWA

- **Export everything:** writes all workflows, executions, operations and settings to one JSON file, offered as a download that the user saves to Files (D-038). Offered files and audit events are optional in the export, because of size.
- **Import everything:** reads such a file back into an empty store, or merges it: records already present (same ID and `rev`) are skipped; conflicts are reported and never overwritten.
- **Reminder:** the PWA reminds the user to export when there is data that has never been exported, because browser storage can be evicted (§1).
- **Credentials are never exported,** in either runtime (security spec §4).

## 9. Failed and interrupted writes

- A failed write is never reported as success (execution spec §10). The adapter reports `STORAGE_FAILED` with its reason.
- An interrupted write leaves the store as it was before that transaction (§3.2 rules 1 and 2).
- On start, each runtime checks its store: SQLite runs `PRAGMA quick_check`; the PWA checks that `meta` exists and its `storeId` matches what it last saw. A failed check stops the runtime with a message pointing to restore or import (§8).
- **Browser data cleared by the system:** if the PWA finds no `meta` record but has a marker in `localStorage` saying it had data, it tells the user their data was removed by the system and offers to import their last export.

## 10. Tests that this spec requires

1. The adapter conformance suite (§3.3), for all three adapters.
2. Proof DB-P1 (§5.1) and proof DB-P2 (§5.3).
3. Migration tests (§6) and a test that an older app refuses a newer store.
4. Conflict tests for workflow saves (§4.3) and for import (§8.2).
5. Retention and deletion tests (§4.4, §7).
6. Backup and restore round trips, in the worker and the PWA (roadmap Phase 5 "backup and restore work").

## 11. Open items

| # | Item | Owner |
|---|---|---|
| D-1 | Proof DB-P1: `node:sqlite` passes, or the product owner approves `better-sqlite3` | Phase 4 |
| D-2 | Proof DB-P2: Safari's IndexedDB durability | Increment 2 |
| D-3 | Encryption at rest for the worker database | Post-MVP; not needed while the worker runs only in the owner's codespace (security spec §11) |

## 12. Approval

| Field | Value |
|---|---|
| Reviewed by | — |
| Approved on | — |
| Changes requested | — |

This document is a Draft until the product owner reviews it and fills in this table.
