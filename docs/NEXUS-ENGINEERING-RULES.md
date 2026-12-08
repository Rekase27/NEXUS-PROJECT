# NEXUS Engineering Rules

**Status:** Approved v1.0 (product owner, 8 December 2026)  
**Date:** 8 December 2026  
**Scope:** Permanent rules for everyone who changes this repository, people and AI agents alike. They apply in every phase unless a later ADR changes them.

**Sources:** roadmap Part IV "Permanent engineering rules" and "Standard phase implementation prompt" (carried, with Swift, GRDB, Keychain and CloudKit references superseded by ADR-0001), the decision log, ADR-0001 to ADR-0003, and the proven platform constraints. Each rule cites where it comes from.

---

## 1. Sources of truth

1. **Approved specifications decide.** Build only what an approved document describes. Draft documents are proposals, not instructions. Statuses are listed in [`docs/README.md`](README.md).
2. **Precedence when documents conflict** (ADR-0001):
   1. Architecture Decision Records in `docs/decisions/`, newest first
   2. The decision log
   3. Approved specifications
   4. The revised cross-platform architecture
   5. The original roadmap
   6. Review documents (findings, not decisions)
3. **If the order doesn't settle a conflict, stop and ask** the product owner. Never pick one silently (ADR-0001 "Consequences"; roadmap Part IV).
4. **The roadmap is never edited.** It is the historical source. Changes to its requirements are recorded in the traceability table (D-024).
5. **Nothing may be invented to fill a gap.** If a requirement is missing, report it and propose a decision; don't implement a guess (roadmap Phase 0 acceptance, Part IV).

## 2. Change control

1. **Architectural changes need a written reason, an impact assessment and the product owner's approval** before work starts (roadmap §2 principle 15). Record them as an ADR or a decision-log entry.
2. **Decisions are recorded, not remembered.** A decision made in conversation counts only once it is in the decision log or an ADR.
3. **When a decision changes a document,** update that document, its status in `docs/README.md`, and any affected traceability rows in the same change.
4. **Approved documents change only through change control:** decision first, then the document edit.

## 3. Approval boundaries

These need the product owner's explicit approval each time:

| Action | Source |
|---|---|
| Starting a phase | Roadmap §3; ADR-0003 §5 |
| Installing any dependency | Decision log approval boundary; roadmap Part IV ("avoid unnecessary dependencies") |
| Anything that costs money, or would make the MVP stop being free | D-034 |
| Making the repository private (it would stop GitHub Pages being free) | D-034; platform constraints C-501 |
| Merging into `main` | D-032 |
| Creating cloud infrastructure, including a VPS | DL approval boundary |
| Introducing microservices, Redis, Kafka, Kubernetes or similar | Roadmap Part IV |
| Changing the PWA's web address (it would lose stored data) | ADR-0003 §3; C-116 |

## 4. Architecture protection

Carried from roadmap Part IV, adjusted for ADR-0002 and ADR-0003:

1. Follow the approved architecture and specifications.
2. Prefer a modular monolith. Keep clear package boundaries without splitting into services.
3. Don't add infrastructure without a demonstrated requirement.
4. **One engine.** `packages/engine` is the only workflow engine implementation. Every runtime uses it (ADR-0002 §1, D-014).
5. **No platform APIs in shared packages.** `packages/engine` and `packages/schema` must not import Node-only, browser-only or Tauri APIs. Storage, files, network, timers and credentials reach them only through adapter interfaces (ADR-0002 §1, ADR-0003 §1).
6. **Packages never depend on apps.** `packages/*` may not import from `apps/*` (ADR-0003 §1).
7. Folders are created only when the phase that needs them begins (ADR-0003 §1).

## 5. Incremental development

Carried from roadmap Part IV:

1. Implement one milestone at a time.
2. Don't start the next milestone until the current one's acceptance criteria pass.
3. Don't implement speculative features.
4. **No fake functionality.** Nothing may look operational unless it works and is tested (roadmap §2 principle 14). Unsupported node types fail validation clearly (WR R5).
5. Don't silently expand scope.
6. Don't modify unrelated modules.

## 6. Execution reliability

Carried from roadmap Part IV, with what the platform proofs showed:

1. Every execution has a unique identifier.
2. **Persist execution state before any operation that may need recovery.** In the PWA this is mandatory before every step: execution stops within about a second of leaving the app, and the page can be reloaded (platform constraints C-103, proven).
3. **Resume from saved state; never assume a run continued.** After an interruption or restart, a run continues only from its last saved checkpoint (C-103, proven).
4. Use idempotency keys and operation tracking where the destination supports them.
5. **Never blindly retry an operation whose outcome is uncertain.** Record it as uncertain and reconcile it first.
6. Preserve the workflow version associated with each execution.
7. Never claim exactly-once execution for arbitrary external systems. Use at-least-once delivery with reconciliation.
8. A lease alone doesn't prove an old worker has stopped; use fencing tokens to reject stale owners (roadmap Phase 4).

## 7. Runtime safety

Carried from roadmap Part IV, with ADR-0002 and the proofs:

1. Never assume an iPad or iPhone can run in the background. The PWA runs workflows only while it is open (C-101, C-103).
2. Never assume a powered-on device has an available runtime.
3. Never treat Codespaces as an always-on host. It stops after inactivity and lives at most 12 hours (C-401, C-402).
4. Validate required capabilities before running a node on a runtime. Device type alone is not enough (ARCH §5.2).
5. A job belongs to the runtime that created it. Never transfer an active job between runtimes in the MVP (D-017).
6. Unsupported jobs must wait, fail clearly, or ask the user. They must never appear to succeed.

## 8. Data protection

Carried from roadmap Part IV, with the storage technology updated by ADR-0001 and D-008:

1. Each runtime's local store is authoritative for its own execution records: SQLite in the Node worker, IndexedDB in the PWA.
2. Sync is never an execution queue. Never sync active job ownership, leases or raw credentials (ARCH §5.5).
3. Never silently overwrite conflicting workflow versions.
4. **Never store raw credentials** in workflow definitions, logs or exported files.
5. **Never store secrets in the PWA's browser storage.** The origin is shared with every GitHub Pages site of the account (C-116). The PWA credential policy is set by the security specification.
6. Protect sensitive actions with explicit permissions.
7. **The PWA is used from the home screen only.** It must request persistent storage on first launch and warn the user when opened in a Safari tab, whose storage is separate and not kept (C-112, C-114, proven).

## 9. Testing

Carried from roadmap Part IV:

1. Add tests for every new execution behaviour.
2. Test failure and recovery, not only success.
3. Test runtime compatibility and workflow version compatibility.
4. Run the existing tests after every significant change.
5. **Never disable, weaken or remove a test to make a build pass.**
6. Integration tests start in Phase 3; Phase 13 is the final full-system gate, not the first run (ARCH §8; RR O7).
7. Shared workflow fixtures must produce the same results in every runtime that supports their capabilities (ADR-0002 §1).

## 10. Repository and workflow

1. **Layout, tooling and versions** follow ADR-0003: one pnpm monorepo, TypeScript strict mode, Vitest, ESLint and Prettier, Node.js 24 LTS, JSON Schema validated with Ajv, CI on every pull request.
2. **Work on a branch, change through a pull request.** Merging into `main` needs the product owner's approval (D-032).
3. **Commit messages say what changed and why.** Don't commit secrets, credentials or `.env` files.
4. **Documents** follow ADR-0003 §4 naming: specifications as `docs/NEXUS-<NAME>.md`, decisions as `docs/decisions/ADR-NNNN-short-title.md`.
5. **Diagnostic pages** such as `proofs/` are throwaway tools, not application code. They ship no dependencies and are never imported by `apps/` or `packages/` (D-036).

## 11. Phase protocol

Adapted from the roadmap's "Standard phase implementation prompt". For every phase:

**Before implementation**
1. Inspect the repository and read every relevant approved specification.
2. Identify dependencies and architectural risks.
3. Report conflicts between the requested work and the approved architecture.
4. Propose an implementation breakdown and get approval to start.

**During implementation**
1. Implement only the assigned phase, following these rules.
2. Add tests alongside the code.
3. Record important decisions as they are made (§2).

**Completion report**

Report all of the following. Don't declare a phase complete until its acceptance criteria are verified.

1. Implemented functionality.
2. Files created or modified.
3. Architecture changes, if any.
4. Tests run and their actual results.
5. Known limitations.
6. Remaining risks.
7. Acceptance criteria that passed.
8. Acceptance criteria that failed.
9. Any deviation from the approved architecture.
10. Recommended next step.

If the repository contradicts the approved architecture, stop and report before making any destructive or irreversible change.

## 12. The development strategy

**Specify → Build → Test → Recover → Integrate → Audit → Release** (roadmap Part VI).

## 13. Approval

| Field | Value |
|---|---|
| Reviewed by | Product owner |
| Approved on | 8 December 2026 |
| Changes requested | None |

Approved as written (D-040). Further changes follow change control (§2).
