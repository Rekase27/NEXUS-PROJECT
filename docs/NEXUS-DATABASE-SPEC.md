# NEXUS Database Specification

**Status:** **Approved** v1.0 (12 December 2026, D-048). Items labelled Proposed or Open inside it keep that label until separately decided. Was Draft v0.1. Under D-042 this document must satisfy the persistence directions the product owner approved in Notion. Only the items marked **Approved** bind, and only because they were approved there. Everything marked **Proposed** or **Open** is a proposal or an unresolved question, not an instruction.  
**Date:** 12 December 2026  
**Scope:** The persistence contract every store must meet; the logical record classes; transactions, durability and failure behaviour; the stores on each runtime; artifacts; migrations; retention and deletion; export, import and backup. When each record is written is the execution spec's job. Credentials, encryption and key management belong to the security spec.

**Sources** (approved items are cited to these; no private links are kept in this repository):
- Notion Master Project Handover:
  - Group E "Persistence and database architecture decisions", E1–E6 (approved 11 December 2026);
  - Group F "Cross-platform persistence adapters", F1–F6 (approved 11 December 2026);
  - Architecture readiness Sections A–N, approved in full 11 December 2026: Section B (database and persistence), F (trigger occurrences), J (backup, sync and data ownership), K (resource limits and retention) and M (versioning and migrations);
  - EX-13 local-first retention (approved 11 December 2026); EX-15 resource limits (approved 10 December 2026);
  - Execution lifecycle T1–T5 and side effects R1–R4 (approved 10 December 2026);
- Notion Execution Specification v0.2: §6 (persistence contract), §18 (EX-05 conditional SQLite direction), §12 (EX-04 B);
- GitHub: decisions D-042, D-044, D-046; architecture §7 and §15.4; [execution spec](NEXUS-EXECUTION-SPEC.md) §5–§8, §10, §13–§14; workflow spec §11; connector spec §8–§9; platform constraints C-111 to C-116, C-302, C-403 and proof P-2; engineering rules §6 and §8.

**Related:** [`NEXUS-EXECUTION-SPEC.md`](NEXUS-EXECUTION-SPEC.md) (what is written when), [`NEXUS-ARCHITECTURE.md`](NEXUS-ARCHITECTURE.md) (runtimes and authority domains), [`NEXUS-PLATFORM-CONSTRAINTS.md`](NEXUS-PLATFORM-CONSTRAINTS.md) (browser storage facts).

**Replaces:** an earlier unreviewed GitHub draft of this file, written before D-042 to D-046. That draft proposed `node:sqlite` (conflicting with EX-05), fixed SQLite settings, retention numbers and a runner table with a lease, all of which are now open. It is not carried forward. Appendix A lists what changed.

---

## 1. How to read this document

| Label | Meaning |
|---|---|
| **Approved** | The product owner approved this direction in Notion. The source is named. Approving a direction isn't approving its implementation. |
| **Proposed** | A technical proposal in this draft. It needs review and approval before anyone builds it. |
| **Open** | Not decided. Listed in §14. Don't infer an answer. |

No library, schema, setting, number or mechanism is approved by this document.

## 2. Summary

- **One logical persistence contract, one adapter per platform** (**Approved**, F1, EX-04 B). IndexedDB in the iOS/iPadOS PWA (F2). SQLite on persistent runtimes: owned by the Node worker on macOS and Windows (F3), and by the server's NEXUS service on a user-owned server (F4). Each adapter documents its own guarantees; equal durability everywhere is never claimed.
- **Relational records plus append-only execution history** (**Approved**, E1). Current run state is a projection of the history. Full event sourcing isn't selected.
- **Artifacts live outside the database**, referenced by metadata (**Approved**, E2). A database commit and a file write are never one atomic step.
- **Short atomic transactions; durability first for critical records** (**Approved**, E3, E4). No transaction stays open across a network call, user interaction or node execution.
- **If persistence fails, stop** (**Approved**, E6). No new work and no new side effect; reconcile on the next start.
- **Versioned schemas and safe migrations** (**Approved**, E5, M).
- **Local-first, category-based retention, user-controlled** (**Approved**, EX-13). Records needed to reconcile an active or uncertain run are never deleted.
- **SQLite library: `better-sqlite3`** (**Approved**, D-057, 13 December 2026, after its EX-05 proofs passed; §6.2). It's installed without install scripts, and adding it to product code follows the normal implementation approval.

## 3. Boundaries

### 3.1 Approved

- **Each store is authoritative for its own runtime.** Every run has one owner and one authoritative journal; copying, syncing or backing up records never moves ownership (architecture §15.1, §15.4; D-044).
- **SQLite files stay on storage local to the process that opens them.** Other devices reach a server's data through the server's NEXUS service, never by opening the same database file over a network share (F4; Group F risk 4).
- **Private application storage by default**; user-selected folders only for artifacts and outputs the user explicitly chooses. Internal execution records are never written into user-visible folders (F5).
- **No credentials, tokens, private keys, pairing secrets or device-trust material** in ordinary records, history, logs, diagnostics, exports, backups of ordinary data, or AI memories (EX-13 point 8; EX-16; F6; engineering rules §8). How those are stored is the security spec's job.
- **The PWA's IndexedDB is not permanent.** Persistence is requested and its status reported; quota failures and eviction are handled; important records can be exported (F2; C-112).
- A future native iOS app doesn't inherit PWA data automatically. It needs a separately designed, versioned, user-controlled import path (F2).
- PostgreSQL or another client/server database is reconsidered only if later concurrency or multi-user needs justify it (F4).

### 3.2 Out of scope here

Encryption at rest, key management, backup encryption and key recovery (security spec); sync protocol and conflict handling (later, Section J); the coordinator's own records and protocols (architecture §15).

## 4. Logical record classes (Approved, Section B; E1)

These classes stay logically distinct, whatever physical layout each adapter uses:

| Class | Holds | Notes |
|---|---|---|
| Workspace and settings | Workspace identity, user settings, retention settings | Never holds secrets. |
| Workflows | Current definition and versions, with definition hash (workflow spec §11) | Exportable (EX-13). |
| Runtime registrations | Runtime identity, capabilities, availability, trust and permission status (Section C) | References only; no trust secrets. Staged with multi-runtime work. |
| Trigger occurrences | One record per schedule or trigger firing, with a stable identity | Persisted **before** the run request it creates (Section F). |
| Runs | Run ID, immutable workflow reference, trigger metadata, submission identity, state | State from the eleven-state model (D-046). |
| Execution Attempts | One per execution period, linked to the Run ID; earlier attempts immutable (T1) | |
| Node attempts | One per try at a node, linked to the run and attempt | |
| Operation records | Intent before dispatch; outcome after (R1); reconciliation evidence (R4) | Never overwritten to hide uncertainty. |
| Checkpoints and events | Append-only execution history and verified checkpoints (E1, T3) | Current state is a projection. |
| Artifact metadata | Identity, location reference, size, integrity data, status | Content stored separately (E2). |
| AI memories | Reusable failure knowledge and other memories, by category (Section I) | Separate retention controls. |
| Audit and security events | Security-relevant events, redacted | Retention set with the security spec. |

**Proposed:** a `meta` record per store holding the schema version, a store ID and creation time.

**Open:** the physical schema, fields, keys, indexes and ID format (OQ-D1). The earlier draft's prefixed ULIDs are a reasonable candidate but aren't selected.

## 5. The persistence contract

### 5.1 Logical operations (Proposed)

Every adapter offers equivalents of the operations the execution spec needs (execution spec §8.3), plus:
- open a store, checking and applying migrations (§8), and report its schema version and guarantees;
- read inside a consistent snapshot;
- write a group of changes as one atomic transaction (§5.2);
- conditional writes: check a value and abort the whole transaction if it doesn't match;
- append events in order, with each event's identity and sequence fixed;
- register, verify and mark artifacts (§7);
- report storage health: quota, persistence status, free space where measurable (§9).

This is a requirements list, not an API. The interface is written when implementation is approved.

### 5.2 Transaction rules

**Approved** (E3, E4, E6):
1. Related local state changes commit together or not at all, in **short** transactions.
2. A transaction is never held open across a network call, user interaction, long-running node execution or other asynchronous work.
3. Operation intent is durable **before** dispatch, and evidence or results durable **before** the run advances.
4. Critical records (run, checkpoint, ownership, operation intent, outcome, cancellation, recovery) are committed durably first, ahead of speed.
5. A local transaction can't make an external side effect atomic with the database. That gap is handled by operation records and reconciliation (execution spec §10).

**Proposed:**
6. A write is reported as successful only after the store has committed it. If it fails, nothing in it counts.
7. Inside a write, the code uses only the transaction's own operations. IndexedDB commits a transaction automatically once code waits on anything else, so this rule keeps both adapters' behaviour the same. Adapters detect a breach where they can and fail the write.
8. A read sees only committed data. One write runs at a time per store.
9. Every failure is reported with a reason the user can act on, such as "storage full", "storage was cleared by the system" or "database file is read-only".

**Open:** exact transaction boundaries, unique constraints, conditional-update rules and rollback behaviour per operation (OQ-D2).

### 5.3 Authority between current state and history (Open)

When the current-state records and the append-only history disagree, which wins and how the mismatch is repaired isn't decided (Group E risk 1). Until it is, a mismatch is treated as a persistence failure (§9): stop and report.

### 5.4 Conformance (Proposed)

One shared conformance suite. Every adapter must pass all of it: an in-memory adapter in unit tests, the SQLite adapter on each persistent-runtime target, and the IndexedDB adapter in Safari on iOS/iPadOS. Each adapter publishes the guarantees it actually measured, never a claim of equality (F1).

## 6. The stores

### 6.1 iOS/iPadOS PWA: IndexedDB (Approved direction, F2)

- One IndexedDB database on the PWA's origin. The origin is shared with every GitHub Pages site of the account, and changing the address loses data (C-116).
- The installed app and a Safari tab have separate storage (C-114). The PWA tells users to install it before creating workflows.
- Persistent storage is requested and its result shown; denial is visible and never presented as durable storage (C-112; P-2 showed it granted in the installed app and refused in a Safari tab).
- Quota: the installed app gets Safari's quota (C-111). A full store fails the write with "storage full" and points the user to cleanup or export.

**Proposed:** request strict durability on write transactions where the browser supports it, and resolve a write only on the transaction's completion event. **Never keep execution state, acknowledgements or anything needed for recovery in localStorage:** in the G1-2 Chromium run it lost its latest writes in all 10 process kills while IndexedDB kept every confirmed transaction ([`proofs/g1-pwa`](../proofs/g1-pwa/README.md)). **Proposed:** treat a failed write with `UnknownError` as possibly storage-full, not only `QuotaExceededError`. On the iPhone (iOS 18.7), Safari refused a write at 1,643 MB with `UnknownError` while still reporting a 39,322 MB quota. **Measured, iPhone, 13 December 2026:** confirmed writes survived 5 force-quits and 8 reloads with strict durability, and on the iPad 4 force-quits and 3 reloads ([`proofs/g1-pwa`](../proofs/g1-pwa/README.md)). **Open:** power loss and the iPad (proof DB-P2), and whether larger data should use the Origin Private File System (C-115) (OQ-D5).

### 6.2 macOS and Windows: SQLite owned by the Node worker (Approved direction, F3; EX-05)

- The Node worker owns the database; the Tauri interface talks to the worker, never to the file. The worker is packaged and supervised as a desktop process or sidecar.
- Only one worker may own a store at a time (execution spec §9; F3 risk 3).
- **Library: `better-sqlite3`, adopted (D-057, 13 December 2026).** It was adopted after these passed on Linux, macOS and Windows (EX-05; [`proofs/g1-1-sqlite`](../proofs/g1-1-sqlite/README.md)). Conditions: it is installed without install scripts, or bundled, and is never compiled on the user's machine; one worker writes to a store. Power loss and the owner's own hardware are still to be tested before macOS and Windows ship (OQ-T2). The checks were:
  - install and build compatibility with the selected Node.js version on macOS, Windows and Linux;
  - commit and rollback, including failed multi-write transactions;
  - crash and restart durability under the chosen settings and file systems;
  - concurrent access, with the runner guard;
  - storage-full and write-failure handling;
  - checkpoint and representative workload performance;
  - backup and restore.
- Its API is synchronous: keep database work bounded and transactions short (EX-05 cautions).
- `node:sqlite` isn't selected: its API was still Release Candidate when reviewed (C-302; EX-05).

**Open:** journal mode, synchronous level and other settings (E4 deliberately selects none); the data location on each platform (OQ-D3).

### 6.3 User-owned server: SQLite behind the NEXUS service (Approved direction, F4)

The server's NEXUS service is the only process that opens its database, on storage local to that server. Other devices use the service's controlled operations. A cloud account alone isn't a runtime (architecture §15).

### 6.4 Development hosts

A database used for development or testing in Codespaces is deleted with the codespace (C-403). **A database, backup or export containing user data must never be committed:** the repository is public.

## 7. Artifacts (Approved, E2, F5)

- Larger outputs and files are stored outside the database, in private application storage or a user-selected destination, with metadata and bounded references in the database.
- A database commit and a file write aren't one atomic transaction.

**Proposed** publication sequence:
1. Record the artifact's metadata with status "staging".
2. Write the content to a staging location.
3. Verify it (size and an integrity value).
4. Publish it (move it into place where the platform allows).
5. Mark the metadata "available" in one transaction.

On startup, staged or missing artifacts are found and reported; orphans are cleaned up only under the retention rules (§10).

**Open:** artifact identity, path handling, integrity method, orphan policy, quotas, and how deletion is coordinated with the database (OQ-D4). In the PWA, Save File hands a file to the user (D-038); what the PWA stores beyond that is part of OQ-D5.

## 8. Migrations (Approved, E5; Section M)

1. Every store has an explicit schema version.
2. Before migrating, check compatibility and preconditions, and make a safety copy where feasible.
3. Apply the migration; then verify integrity and the required records.
4. On failure, stop safely: the store stays usable at its old version or the runtime refuses to start with a clear message. Recoverable state is never discarded.
5. Migrations preserve the meaning of historical records. Database migrations never change a workflow's definition (workflow spec §11 handles workflow versions).
6. Interrupted migrations and their recovery are tested.

**Proposed:** migrations only go forward, one numbered step at a time; an app that finds a newer schema version than it knows refuses to write to the store.

**Open:** ordering, interrupted-migration recovery, compatibility windows, rollback or forward-repair strategy, and how the safety copy is protected (OQ-D6; backup protection is a security-spec item).

## 9. Storage failure and limits (Approved, E6; EX-15; Section K)

- If required persistence is unavailable, full, corrupt or otherwise unreliable: stop scheduling new work, start no new side effect, keep the last verified durable state, and report the problem.
- On the next successful start: inspect outstanding operation intents and reconcile uncertain outcomes before anything resumes (execution spec §11).
- A failure during an already-dispatched operation never proves the operation didn't happen. NEXUS doesn't invent a result or replay the operation.
- Capacity is reserved for essential execution records. Records needed to reconcile active or uncertain operations are protected when storage is nearly full.
- Limits are enforced per runtime; NEXUS says which limits it enforces and which it can only estimate.

**Proposed** startup check: SQLite runs an integrity check; the PWA checks that its `meta` record exists and that the store ID matches the last one seen. If the PWA finds no data but a marker says it had some, it tells the user the system removed it and offers to import their last export.

**Open:** reserve sizing, near-full behaviour, quotas and every other number (OQ-D7).

## 10. Retention and deletion (Approved, EX-13)

- **Local-first.** Data is stored on the user's chosen or active runtime by default, not on NEXUS-hosted storage.
- **Separate controls** per category: execution history (with operation records), diagnostic records, workflow definitions and configuration, outputs and artifacts, AI reusable memories.
- Users can export, set retention per category, delete, or keep eligible data indefinitely within storage and platform limits.
- **Never delete** records needed to understand or reconcile an active or uncertain run. Tell the user when something must be kept for now, and why.
- Diagnostics are minimized and redacted.
- Explain where data is stored, how much space it uses, its backup status and the risk of loss. Promise neither permanent retention nor complete deletion unless verified.
- Deletion from primary storage is distinguished from deletion in backups, replicas, caches and third-party services. No universal deletion guarantee is made without evidence (Section J).

**Open:** every default and period, including how many workflow versions are kept (workflow spec W-6), and the deletion mechanics (OQ-D8). The earlier draft's numbers (500 runs per workflow, 30-day deletion markers, one year of audit events) are not carried forward.

## 11. Export, import, backup and sync

### 11.1 Export and import (Approved, F6)

A portable, versioned format with version and compatibility checks, integrity verification, an import preview and safe failure. It never contains credentials, private keys, pairing secrets or device-trust material. Importing never transfers active run ownership or grants permissions.

**Proposed:** import into an empty store, or merge where records with the same ID and version are skipped and conflicts are reported, never overwritten. The PWA reminds the user to export when data has never been exported, because browser storage can be evicted.

### 11.2 Backup (Approved direction, Section J)

Backup is optional and separate from sync. It goes to user-owned destinations where supported, and restore shows a preview first. **Encryption and key recovery must be designed and approved before any backup is implemented.**

### 11.3 Sync (Approved direction, Section J; not in the first release)

One authoritative primary workspace. Users choose which data categories sync. Records carry version and ancestry information; conflicts are detected, never resolved by silently taking the latest write. Offline changes are validated before replay; revoked devices stop syncing. Credentials, trust secrets and active execution ownership never sync.

**Proposed:** design records to be sync-ready now: globally unique IDs, a version on every change, and deletion markers. Execution, operation and ownership records are kept apart from workflows so a later sync can exclude them.

## 12. Tests and proofs required before implementation (Proposed)

These map to Gate 1 (the Section N proof areas, approved; and the Gate 1 checklist in the Handover's 11 December gap audit, which is findings only). None has been run. Each proof is recorded as Pass, Conditional Pass or Fail, with reproducible evidence (Section N).

1. **Adapter conformance suite** for every adapter (§5.4).
2. **DB-P1, SQLite:** the EX-05 list in §6.2, including process termination during a stream of writes: every write reported committed must be there afterwards. *Linux evidence for both candidate libraries recorded 12 December 2026 in [`proofs/g1-1-sqlite`](../proofs/g1-1-sqlite/README.md). macOS and Windows evidence from GitHub-hosted virtual machines recorded 13 December 2026: `better-sqlite3` passed every check everywhere when installed without install scripts. `node:sqlite` failed a writer-fairness check on Windows and macOS, without losing any data. Power loss and the owner's own hardware are untested. The product owner adopted `better-sqlite3` on 13 December 2026 (D-057).*
3. **DB-P2, IndexedDB:** write, force-quit, reopen and check; reload; persistence denial; eviction; quota exhaustion; transaction abort. *Test page and Chromium evidence recorded 12 December 2026 in [`proofs/g1-pwa`](../proofs/g1-pwa/README.md); iPad and iPhone runs outstanding.*
4. **Rollback and conditional writes;** concurrent writers and duplicate submissions.
5. **Storage-full and busy errors** (SQLite full and busy; IndexedDB quota and abort) at each execution durability point; no unrecorded side effect follows.
6. **Artifacts:** interrupted writes, missing and orphaned artifacts, integrity failure.
7. **Migrations:** interrupted migration and recovery; restore from the safety copy; an older app refusing a newer store.
8. **Corrupted or incompatible checkpoints** don't resume silently.
9. **Export and import:** compatibility, interrupted import, malformed packages, unsupported versions, partial artifacts, preservation of the source data.
10. **Retention:** records for active or uncertain runs survive cleanup.

## 13. Approval boundary

This draft authorizes nothing to be built. It doesn't approve any schema, library, dependency, setting, number, encryption or key-management design, backup or sync activation, or code. `better-sqlite3` is adopted as the library (D-057), but installing it in product code still needs implementation approval. Approving this specification later would approve the documented design, not its implementation, which needs separate approval (engineering rules §3; D-032).

## 14. Open questions

| ID | Question | Owner |
|---|---|---|
| OQ-D1 | Physical schema, fields, keys, indexes and ID format for each record class | This spec, after the execution spec's guards (execution spec OQ-2) |
| OQ-D2 | Transaction boundaries, unique constraints and conditional-update rules per operation | This spec, execution spec |
| OQ-D3 | SQLite settings (journal mode, synchronous level, and so on) and the data location on each platform | This spec, after DB-P1 |
| OQ-D4 | Artifact identity, integrity method, publication, orphan handling and quotas | This spec, platform research |
| OQ-D5 | IndexedDB durability on Safari, and whether the Origin Private File System is used for larger data | DB-P2 |
| OQ-D6 | Migration ordering, interrupted-migration recovery, rollback or forward repair, and protection of safety copies | This spec, security spec |
| OQ-D7 | Storage reserve, near-full behaviour and quotas. *Behaviour decided (D-073):* stop consequential work safely, then prompt the user to move or back up data to local storage, their own cloud (iCloud Drive, Google) or their own server. Reserve size and thresholds stay Open. | This spec; Level 3 where cost, security or privacy is affected |
| OQ-D8 | Retention defaults and periods, including workflow versions kept (W-6), and deletion mechanics. *Decided in part (D-073):* periods are set by the user per category; the default deletes nothing automatically. Deletion mechanics stay Open. | Product owner and security/privacy review |
| OQ-D9 | Which record wins when current state and history disagree (§5.3) | This spec, execution spec |
| OQ-D10 | Backup encryption and key recovery; sync protocol. Options for the backup part drafted 14 Dec 2026 ([`NEXUS-BACKUP-ENCRYPTION-OPTIONS.md`](NEXUS-BACKUP-ENCRYPTION-OPTIONS.md), D-067); directions chosen 1A, 2A, 3A (D-068); algorithms, format and numbers Open | Product owner (choices), then security spec; sync in a later phase |

---

## Appendix A. Changes from the earlier unreviewed GitHub draft

| Earlier draft | This draft | Reason |
|---|---|---|
| `node:sqlite` proposed, `better-sqlite3` as fallback | `better-sqlite3` is the conditional direction; `node:sqlite` not selected | EX-05; F3 |
| Fixed settings (`journal_mode=WAL`, `synchronous=FULL`, `BEGIN IMMEDIATE`) | No setting selected; durability priority only | E4 |
| Two stores: worker and PWA | PWA, macOS and Windows worker, and user-owned server service; each documents its guarantees | F1–F4; D-044 |
| Tables named by the old execution draft (`executions`, `steps`, `runner` with fencing token and lease) | Logical record classes from Section B; runs, Execution Attempts, node attempts; ownership mechanism open | Section B; T1; D-046; execution spec §9 |
| Current-state tables only | Relational records plus append-only history; state as a projection | E1 |
| File content stored in a table | Artifacts outside the database with staged publication | E2; F5 |
| Retention numbers (500 runs, 30 days, one year) | Category-based, user-controlled; numbers open | EX-13 |
| Credential definitions table | No credentials in ordinary storage; security spec decides | EX-16; F6 |
| Backup via `VACUUM INTO`; JSON export | Versioned export/import with integrity and preview; backup needs encryption design first | F6; Section J |
| No storage-failure rule beyond error codes | Stop safely; reconcile on next start; reserve for essential records | E6; EX-15 |
