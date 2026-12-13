# NEXUS Engineering Rules

**Status:** Approved v1.0 (product owner, 8 December 2026); §1, §2, §3, §5, §6, §7 and §8 amended for the approved decisions D-042 to D-045 (11 December 2026)  
**Date:** 8 December 2026; reconciled 11 December 2026  
**Scope:** Permanent rules for everyone who changes this repository, people and AI agents alike. They apply in every phase unless a later approved decision changes them.

**Sources:** roadmap Part IV "Permanent engineering rules" and "Standard phase implementation prompt" (carried, with Swift, GRDB, Keychain and CloudKit references superseded by ADR-0001), the decision log, ADR-0001 to ADR-0003, and the proven platform constraints. Each rule cites where it comes from.

---

## 1. Sources of truth

1. **Approved specifications decide.** Build only what an approved document describes. Draft documents are proposals, not instructions. The exception: a specific decision inside a Draft binds when the product owner explicitly approved it and it is recorded in the canonical Notion sources (for example the approved behaviour in the 11 December overlay of the Notion Execution Specification). The rest of that Draft stays a proposal. Statuses are listed in [`docs/README.md`](README.md).
2. **Authority is by domain** (D-042, superseding the global order in ADR-0001 and D-013). The full table is in [`docs/README.md`](README.md#document-authority):
   1. The product owner's current explicit instruction and later approved decisions
   2. Notion Master Project Handover: product direction and cross-agent context
   3. Notion PRD: product requirements and release scope
   4. Notion Execution Specification: approved execution behaviour
   5. GitHub architecture and technical specifications: the technical design, which must satisfy 1–4
   6. GitHub ADRs: only the explicit technical decisions within their stated scope
   7. Source code: implemented behaviour, never a silent change to a requirement

   An older ADR never overrides a later product decision. Review documents and the original roadmap are evidence, not decisions.
3. **If sources conflict across domains, a design can't meet a requirement, or a decision is ambiguous, stop and ask** the product owner. Never pick one silently (D-042; roadmap Part IV).
4. **The roadmap is never edited.** It is the historical source. Changes to its requirements are recorded in the traceability table (D-024).
5. **Nothing may be invented to fill a gap.** If a requirement is missing, report it and propose a decision; don't implement a guess (roadmap Phase 0 acceptance, Part IV).

## 2. Change control

1. **Architectural changes need a written reason, an impact assessment and the product owner's approval** before work starts (roadmap §2 principle 15). Record them as an ADR or a decision-log entry.
2. **Decisions are recorded, not remembered.** A decision made in conversation counts only once it is recorded. A decision approved by the product owner and recorded in the Notion Master Project Handover is valid from then; it doesn't wait for a decision-log or ADR entry (D-042). It is copied into the decision log at the next documentation reconciliation so GitHub stays traceable. Decisions made only in GitHub are recorded in the decision log or an ADR.
3. **When a decision changes a document,** update that document, its status in `docs/README.md`, and any affected traceability rows in the same change.
4. **Approved documents change only through change control:** decision first, then the document edit.

## 3. Approval boundaries

These need the product owner's explicit approval each time:

| Action | Source |
|---|---|
| Starting a phase | Roadmap §3; ADR-0003 §5 |
| Installing any dependency | Decision log approval boundary; roadmap Part IV ("avoid unnecessary dependencies") |
| Anything that costs money: a purchase, subscription, paid service, API spend or provider connection. Under BYOI, users pay their own third-party charges, but nothing may spend or commit money without the owner's approval. | D-043 (supersedes D-034) |
| Making the repository private (GitHub Pages on a free account needs a public repository) | Platform constraints C-501 |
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
4. **No fake functionality.** Nothing may look operational unless it works and is tested (roadmap §2 principle 14). Unsupported node types fail validation clearly (WR R5). The product preview (D-045) is the only exception, and only because every preview capability carries one of the five D-045 labels (Available, Simulated, Planned, Unavailable or Platform-limited), uses synthetic data and has no real side effects. Only a capability that genuinely works and is tested may be labelled Available.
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
7. Never claim exactly-once execution for arbitrary external systems. Retry only when R2 evidence shows a retry is safe, and within the R3 cap of 3 total attempts. Reconcile uncertain outcomes instead of retrying them (execution spec §10; Notion Master Project Handover, "Execution Specification v0.2 review — six decisions approved (11 December 2026)", decision 2).
8. A lease alone doesn't prove an old worker has stopped; stale owners must be rejected (roadmap Phase 4). The lease, fencing, election and quorum mechanisms are not selected (D-044 open technical decisions).

## 7. Runtime safety

Carried from roadmap Part IV, with ADR-0002 and the proofs:

1. Never assume an iPad or iPhone can run in the background. The PWA runs workflows only while it is open (C-101, C-103).
2. Never assume a powered-on device has an available runtime.
3. Never treat Codespaces as an always-on host. It stops after inactivity and lives at most 12 hours (C-401, C-402).
4. Validate required capabilities before running a node on a runtime. Device type alone is not enough (ARCH §5.2).
5. **Every run has exactly one owning runtime and one authoritative journal.** Never transfer an active run between runtimes. Losing the coordinator doesn't transfer ownership, and replication doesn't either. When coordinator authority is uncertain, stop new assignments; when a run's state is uncertain, pause it for inspection (D-044; D-017 as amended). Registration and assignment of *new* runs to other runtimes come only after the single-runtime foundation is reliable, and only through an approved specification.
6. Unsupported jobs must wait, fail clearly, or ask the user. They must never appear to succeed.

## 8. Data protection

Carried from roadmap Part IV, with the storage technology updated by ADR-0001 and D-008:

1. Each runtime's local store is authoritative for its own execution records: SQLite on persistent runtimes, IndexedDB in the PWA. The SQLite library is `better-sqlite3`, adopted after its proofs (D-057); the configuration is not selected (D-044).
2. Sync is never an execution queue. Never sync active job ownership, leases or raw credentials (ARCH §5.5).
3. Never silently overwrite conflicting workflow versions.
4. **Never store raw credentials** in workflow definitions, logs or exported files.
5. **Never store secrets in the PWA's browser storage.** The origin is shared with every GitHub Pages site of the account (C-116). The PWA credential policy is set by the security specification. How the PWA alone could authenticate to an AI provider is an open feasibility blocker, not permission to relax this rule (D-044; Execution Spec EX-16).
6. Protect sensitive actions with explicit permissions.
7. **The PWA is used from the home screen only.** It must request persistent storage on first launch and warn the user when opened in a Safari tab, whose storage is separate and not kept (C-112, C-114, proven).
8. **Raw secrets never enter AI context**, workflow definitions, logs, exports or AI memories. The AI Supervisor diagnoses and proposes; it can't grant permissions or approve its own actions (D-044).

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

**Reconciliation, 11 December 2026.** §1 (authority), §2.2 (where decisions are recorded), §3 (cost approval), §5.4 (preview), §6.8 (fencing left open), §7.5 (run ownership), §8.1 (storage) and §8.5 and §8.8 (secrets and AI) were updated to match D-042 to D-045. §1.1 and §2.2 were also aligned with D-042. The product owner confirmed D-042 to D-045 as approved decision records on 12 December 2026 (Notion Master Project Handover); the underlying decisions are dated 10–11 December 2026.
