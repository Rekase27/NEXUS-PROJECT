# NEXUS Roadmap — Workspace Reconciliation Review

**Review date:** 2026-12-07  
**Source:** `NEXUS-Development-and-Integration-Roadmap.md`  
**Repository:** `Rekase27/NEXUS-PROJECT`  
**Inspected branch:** `main`

## 1. Workspace baseline

The Codespaces inspection reported:

- The only project file is `README.md`.
- The Git working tree is clean; there are no local uncommitted or untracked project files.
- Local `HEAD`, `origin/main`, and GitHub `main` point to the same commit (`3f179b1`).
- No application source files, package manifest, TypeScript configuration, lockfile, test configuration, `.gitignore`, or project dependencies exist.
- No local copy of the NEXUS roadmap exists.
- No application architecture or implementation can be inferred from the current repository.

This is a clean repository baseline, not evidence that any planned NEXUS component has been implemented.

## 2. Source roadmap assessment

The source roadmap is a proposed master plan with 16 phases (0–15), four release milestones, risk priorities, a Claude Code implementation protocol, permanent engineering rules, and a progress tracker. Its central direction remains consistent with the current NEXUS product direction:

- Local-first and Apple-first, with iPad as the primary control center.
- iPhone as a companion and compatible secondary runtime.
- VPS optional, not required for core local functionality.
- Runtime selection based on availability, permissions, and capabilities—not device power state.
- SQLite as authoritative local application storage; CloudKit as synchronization, not a job queue.
- Durable execution with operation tracking, idempotency where supported, checkpoints, leases, and fencing tokens.
- Capability-aware connectors and provider-independent AI through NexusAI.
- Modular monolith first; defer microservices and unnecessary infrastructure.
- Engine and workflow contracts before advanced visual-builder work.

## 3. Reconciliation items to resolve before implementation

These are review findings, not claims that the repository already contains solutions.

### R1 — Initial node scope conflicts with the current MVP boundary

The roadmap's Phase 3 lists five initial nodes, including `AI Generate`. The current MVP boundary is narrower:

1. Manual Trigger
2. HTTP Request
3. Condition
4. Transform/JSON
5. Save File

**Resolution:** Use those five nodes for the initial engine MVP. Defer `AI Generate` until the NexusAI gateway (Phase 7) is implemented and its provider-neutral contract is tested. The roadmap's AI workflow JSON example remains illustrative only; it is not an implementation requirement for the early engine.

### R2 — Durable execution and storage phase dependency needs clarification

Phase 4 requires persistent execution records, checkpoints, recovery, and operation tracking. Phase 5 introduces SQLite/GRDB and migrations. Durable execution cannot be completed without a persistence layer, so the current ordering can be read as circular.

**Resolution:** Define the storage interfaces and the minimum SQLite persistence needed for execution records as a prerequisite to, or an explicitly early sub-deliverable of, Phase 4. Phase 5 should then complete the broader storage/security foundation (domain separation, migrations, credential references, audit, backup/restore, redaction). Do not claim durable recovery before persistence and recovery tests pass.

### R3 — Native Apple application build environment is not available in the inspected Codespace

The source roadmap specifies Swift/SwiftUI and Swift Packages. The inspected Codespace is a Linux-like browser workspace with Node/Python and other tools; it does not establish access to Xcode, Apple SDKs, signing, or a Mac build host.

**Resolution:** Preserve Swift/SwiftUI as the roadmap's native Apple-app direction unless the product owner explicitly changes it. Before Phase 1 implementation, decide and document how Apple builds will be performed (local Mac or compatible remote Mac build service). Do not substitute a Node web app for the native app merely because Node is available in Codespaces. Codespaces can still host documentation, source editing, portable tests, and compatible backend/tooling work, but it cannot by itself satisfy Xcode build/signing requirements.

### R4 — Roadmap phase numbering and MVP release description need a clear gate

The release table defines the Local MVP as Phases 0–5 plus minimum usable builder work from Phase 8, while Phases 6 and 7 (connectors and NexusAI) are placed before Phase 8 in the numbered sequence. This can make it appear that all connector and AI work is required for the first local MVP.

**Resolution:** Treat phase numbers as workstreams with dependencies, not a requirement to implement every later capability before a small local MVP UI. Define the MVP builder's exact supported nodes and connector surface. A minimal HTTP connector may be required for the HTTP Request node, but a broad connector framework and NexusAI are not prerequisites for the five-node non-AI engine MVP unless a later approved spec says otherwise.

### R5 — Workflow schema example includes a future AI node

The Phase 2 example contains `core.ai-generate`, even though NexusAI is a later phase.

**Resolution:** Keep the example explicitly illustrative. The Phase 2 schema may support versioned node identifiers and future extensibility, but the initial registry should only expose implemented and tested nodes. Unknown or unsupported node types must fail validation clearly; they must not appear operational.

### R6 — Product architecture and technology decisions are not fully frozen

The roadmap lists required documents but does not itself provide final, detailed decisions for every schema, module interface, database table, security threat, or build pipeline.

**Resolution:** Phase 0 must produce and approve the product and engineering specifications before implementation. Record unresolved choices rather than letting Claude Code invent them during coding.

## 4. Confirmed constraints to preserve

- An iPad/iPhone being powered on does not guarantee an available background runtime or 24/7 execution.
- iCloud subscription and CloudKit are not general-purpose compute or a transactional durable job queue.
- Device-bound operations must not be assigned to an incompatible VPS runtime.
- Automatic cross-device transfer of running jobs is deferred beyond the local MVP.
- Use at-least-once delivery with idempotency/reconciliation where supported; do not promise exactly-once execution for arbitrary external services.
- Do not add Redis, Kafka, Kubernetes, or microservices without a demonstrated requirement.
- Do not store raw credentials in workflow definitions, exports, or logs.
- Apple Notes CRUD and other integrations must only be promised where supported by public APIs and permissions.

## 5. Recommended next sequence

1. Add the source roadmap to the repository unchanged as `docs/DEVELOPMENT-ROADMAP.md`.
2. Add this review as `docs/ROADMAP-WORKSPACE-REVIEW.md`.
3. Update the README to identify NEXUS accurately and link to the roadmap and review.
4. Create the Phase 0 specification documents listed in the source roadmap, beginning with product requirements and system architecture.
5. Resolve the technology/build-host decision and the R1–R6 items in those specifications.
6. Only after Phase 0 acceptance, begin the repository/application foundation.

## 6. Repository status after this review

This review does not modify the GitHub repository. The files are prepared as local artifacts for the owner to add through Codespaces. No application code, dependencies, or infrastructure should be created as part of this documentation import.
