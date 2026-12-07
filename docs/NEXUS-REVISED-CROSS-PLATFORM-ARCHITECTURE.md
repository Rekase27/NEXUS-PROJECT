# NEXUS Revised Cross-Platform Architecture Plan

**Project:** NEXUS — Personal Automation Operating System  
**Status:** Phase 0 architecture proposal  
**Decision basis:** Product owner approved the cross-platform direction on 7 December 2026  
**Scope:** Architecture and development approach only; no application implementation.

> **Status note (added 7 December 2026).** This proposal predates ADR-0001 to ADR-0003, which take precedence (ADR-0001). Where this document disagrees with them, follow the ADRs. Known differences:
> - §2–§4 and §6.2 describe the desktop worker as part of the Tauri app. ADR-0002 replaces this with a headless Node worker, run as a Tauri sidecar on desktop and as-is on the optional VPS. The desktop app itself is deferred (D-018).
> - §8 Phase 1 says "after Phase 0 acceptance" and includes "a minimal PWA and Tauri shell". ADR-0003 §5 allows tooling-only Phase 1 work before full acceptance (D-020) and forbids creating PWA or desktop code in Phase 1.
> - §12 forbids changing the README and committing. D-021 and D-032 lift those two restrictions for documentation.
> - "Shared engine" (§4, §9) means one shared implementation (ADR-0002 §1, D-014).
>
> `NEXUS-ARCHITECTURE.md` will consolidate this document and the ADRs.

---

## 1. Product direction

NEXUS is a local-first Personal Automation Operating System for connecting applications, AI models, devices, and services through visual workflows.

The product aims to combine:
- Zapier-like ease of use.
- Make-like visual workflow composition.
- n8n-inspired extensibility and architecture.
- Apple-first user experience and integrations where public APIs and platform permissions allow.
- AI-provider independence.
- MCP interoperability.
- Useful local operation without requiring a VPS.

MCP is an interoperability capability. The initial direction is an MCP Client. An MCP Server is a possible future optional capability, likely hosted on a desktop runtime or VPS rather than relying on an iPad/iPhone to remain continuously reachable.

## 2. Approved platform delivery direction

| Platform | Initial delivery | Execution role | Important limits |
|---|---|---|---|
| iPad | Installable PWA | Local, user-initiated and best-effort workflows | Browser and iPadOS lifecycle can suspend execution; no 24/7 promise |
| iPhone | Installable PWA | Companion interface and supported local actions | Same background limitations; not a persistent worker |
| Desktop | Tauri application | Preferred local persistent worker and local integrations | Depends on OS, power, sleep settings, permissions, and application lifecycle |
| Optional VPS | Separate remote runtime service | Always-reachable execution, public webhooks, persistent remote scheduling | Optional; must not be required for core local workflows |

Native iOS/iPadOS applications are deferred until an appropriate Apple build environment is available. The initial mobile deliverable is a PWA, not a native app.

## 3. Proposed technology choices

These are approved technology directions at a high level, but remain subject to Phase 0 validation and proof-of-concept work.

| Concern | Proposed choice | Validation required |
|---|---|---|
| Shared UI | React + TypeScript | Responsive behavior, accessibility, PWA support |
| Shared application logic | TypeScript packages | Clear platform-neutral boundaries |
| Workflow canvas | React Flow | Node/edge editing, ports, large graph behavior, accessibility |
| Desktop shell | Tauri 2 | Target OS support, packaging, native permissions, update/signing path |
| Desktop persistence | SQLite | Migrations, transactions, backup/restore, crash recovery |
| Browser persistence | IndexedDB behind a storage adapter | Quota behavior, transaction model, versioning, browser support |
| Desktop-native components | Tauri/Rust commands only where necessary | Minimize duplicated business logic; define a narrow IPC contract |
| AI gateway | Provider adapters behind a stable contract | Structured outputs, tool calls, streaming, errors, cost and capability metadata |
| Connector framework | Capability-aware connector registry | Permission model, runtime compatibility, authentication and operation semantics |
| MCP | MCP client integration | Protocol version, transport, OAuth/authentication, tool schema change handling |

Do not treat these proposals as permission to install dependencies or create code before Phase 0 acceptance.

## 4. High-level system architecture

```text
                    NEXUS EXPERIENCE LAYER
       ┌─────────────────────┬─────────────────────┐
       │ iPad / iPhone PWA   │ Desktop Tauri App   │
       │ React + TypeScript  │ React + TypeScript  │
       └──────────┬──────────┴──────────┬──────────┘
                  │                    │
                  └──────────┬─────────┘
                             │
                 SHARED APPLICATION CONTRACTS
                             │
       ┌─────────────────────┼─────────────────────┐
       │                     │                     │
  Workflow Schema       UI / State           Permissions /
  & Validation          Contracts            Capability API
       │                     │                     │
       └─────────────────────┼─────────────────────┘
                             │
                    SHARED WORKFLOW ENGINE
       ┌─────────────┬──────────────┬───────────────┐
       │ Scheduler / │ Execution   │ Recovery /   │
       │ Trigger API │ State       │ Reconciliation│
       └─────────────┴──────────────┴───────────────┘
                             │
       ┌─────────────────────┼─────────────────────┐
       │                     │                     │
   Connector Runtime     NexusAI Gateway       MCP Client
   & Capability Checks   Provider Adapters     Interop
       │                     │                     │
       └─────────────────────┼─────────────────────┘
                             │
                    STORAGE ADAPTERS
                 ┌───────────┴───────────┐
                 │                       │
           Browser Storage          Desktop SQLite
             IndexedDB              + File Access
                 │                       │
                 └───────────┬───────────┘
                             │
                 OPTIONAL REMOTE SERVICES
                 Sync Protocol / VPS Worker
```

The diagram describes logical boundaries, not a required process topology. The PWA and desktop app may share packages, but they do not share a single live process or automatically share job ownership.

## 5. Architectural principles

### 5.1 Shared contracts, platform-specific adapters

Share:
- Workflow definition and validation.
- Node contracts and execution semantics.
- Data types and error model.
- AI provider interface.
- Connector metadata and capability vocabulary.
- Permission and approval contracts.
- Serialization and versioning rules.

Keep platform-specific:
- Browser storage adapter.
- Desktop SQLite adapter.
- Filesystem access.
- Secure credential storage.
- Background scheduling and lifecycle integration.
- Native Apple APIs.
- Desktop operating-system integrations.

A shared engine must not assume that every runtime offers the same capabilities.

### 5.2 Capability-based runtime selection

Do not identify runtimes only as `ipad`, `iphone`, or `vps`. A runtime should report the capabilities it currently has and is permitted to use.

Illustrative capabilities:
- `network.outbound`
- `network.inbound.public`
- `files.local.read`
- `files.local.write`
- `files.security_scoped`
- `eventkit.read`
- `eventkit.write`
- `process.spawn`
- `background.persistent`
- `mcp.remote.http`
- `mcp.local.stdio`

Connectors and operations declare required capabilities and permissions. The scheduler selects only a compatible available runtime. Capability declarations must be verified at runtime; device type alone is insufficient.

### 5.3 Local-first data ownership

Each runtime has its own local persistence and execution authority:
- PWA: browser-managed storage, subject to browser storage lifecycle and quota behavior.
- Desktop: SQLite database and local files.
- VPS: separate server-side database if/when remote execution is introduced.

Do not treat browser storage, SQLite, iCloud Drive, or CloudKit as interchangeable.

### 5.4 Job ownership and delivery semantics

For the initial local-first design:
- A job started locally belongs to the runtime that created it.
- Without a coordinating remote authority, it does not migrate to another device.
- A desktop worker may continue while the desktop app/runtime is available.
- A mobile PWA may execute while active, but must expect suspension and interruption.
- Use at-least-once delivery where retries are needed.
- Use idempotency keys where the external service supports them.
- Represent uncertain outcomes explicitly and reconcile before retrying non-idempotent side effects.
- Do not promise exactly-once execution for arbitrary external services.

The execution specification must define states, transitions, checkpoints, cancellation, retries, lease/fencing behavior, and user-assisted reconciliation.

### 5.5 Storage and synchronization are separate concerns

Local storage is authoritative for the runtime's local execution records.

Cross-device synchronization is a separate protocol. Its initial scope should be deliberately narrow:
- Workflow definitions and versions.
- User-selected settings that are safe to sync.
- Possibly templates and non-sensitive metadata.

Do not initially synchronize:
- Active execution ownership.
- In-progress worker leases.
- Raw credentials.
- Device-bound file references that cannot resolve on another device.

Conflict resolution, deletion markers, stable IDs, and schema evolution must be designed before sync is implemented. CloudKit or iCloud Drive must not be used as a transactional job queue.

## 6. Application boundaries

### 6.1 PWA application

Responsibilities:
- Responsive iPad/iPhone interface.
- Workflow creation and editing.
- Workflow list, execution history, and status display.
- Local browser persistence.
- User-initiated and foreground execution.
- Clear reporting when a workflow requires unavailable capabilities.
- Optional connection to a desktop runtime or VPS through an authenticated protocol, if later approved.

Non-goals:
- Guaranteed continuous background execution.
- Unrestricted local filesystem access.
- Running arbitrary local subprocesses.
- Acting as a permanently reachable server.

### 6.2 Desktop application

Responsibilities:
- Reuse the shared React UI and workflow contracts.
- Provide a controlled desktop runtime through Tauri.
- Own a local SQLite database.
- Run the local worker while the runtime is available.
- Provide approved filesystem and operating-system integrations.
- Support local processes and local MCP stdio only when explicitly permitted.
- Expose a narrow, authenticated local interface to the PWA only if that interaction is designed and secured.

Desktop is the preferred local persistent execution host, but it is not guaranteed to run when the computer sleeps, is powered off, or the application is terminated.

### 6.3 Optional VPS runtime

Responsibilities, if introduced:
- Public webhook reception.
- Persistent remote scheduling.
- Remote workflow execution.
- Remote MCP services where appropriate.
- Authenticated communication with user devices.
- Server-side persistence for jobs owned by the VPS.

The VPS is a separate runtime with explicit capabilities. It must not receive device-only operations or private credentials by default. Device-to-VPS workflow transfer, credential handling, authentication, and ownership are separate Phase 0 design topics.

## 7. Data and security boundaries

### Data storage
- Desktop: SQLite with migrations and transactional execution records.
- PWA: IndexedDB adapter with explicit handling of quota, eviction, and browser lifecycle.
- Files: platform-specific file adapters; never assume browser and desktop paths are interchangeable.
- Secrets: platform secure storage where available; never embed raw secrets in workflow JSON or logs.

### Security requirements
- Least-privilege connector permissions.
- Explicit user approval for sensitive actions.
- Credential references rather than inline secrets.
- Redaction of secrets and sensitive payloads in logs.
- SSRF protections for HTTP execution, especially on a VPS.
- Validation and size limits for workflow inputs and external responses.
- Treat HTTP and MCP content as untrusted, especially when passed to AI models.
- Separate AI tool permissions from the user's general application permissions.
- Define data classification before implementing provider fallback.

## 8. Development approach

Development should proceed from portable contracts and engine behavior toward platform experiences.

### Phase 0 — Specifications and validation
Deliver:
- Product requirements and explicit MVP boundary.
- Architecture and platform constraints.
- Workflow schema and node/connector contracts.
- Execution and recovery semantics.
- Database and synchronization design.
- Security and credential model.
- Testing standards.
- Revised implementation plan and decision log.
- Technical proofs for the highest-risk assumptions.

No application implementation is authorized in this phase.

### Phase 1 — Repository and development foundation
After Phase 0 acceptance:
- Establish the approved monorepo layout.
- Establish TypeScript tooling, package boundaries, linting, formatting, and tests.
- Add CI for portable packages.
- Establish a minimal PWA and Tauri shell only after the architecture is approved.
- Do not add optional infrastructure prematurely.

### Phase 2 — Workflow definition
- Versioned, machine-validated workflow schema.
- Stable node identifiers and per-node type versions.
- Explicit ports for branching.
- Safe expression/data-reference model.
- One authoritative trigger representation.
- Clear validation for unsupported nodes and capabilities.

### Phase 3 — Core engine
Initial MVP node boundary, subject to PRD approval:
1. Manual Trigger
2. HTTP Request
3. Condition
4. Transform/JSON
5. Save File

AI Generate remains deferred until the NexusAI gateway has a stable, tested contract.

Start automated unit and integration tests here.

### Phase 4 — Durable execution
- Minimum persistence required for execution records.
- Explicit execution state machine.
- Checkpoint and recovery behavior.
- Retry and idempotency policy.
- Uncertain outcome handling.
- Cancellation and resume semantics.
- Tests for interruption and restart.

### Phase 5 — Storage and security foundation
- Complete database schema and migrations.
- Backup and restore.
- Credential references and secure storage adapters.
- Audit records and redaction.
- Sync-ready identifiers and metadata, without prematurely implementing sync.

### Phase 6–7 — Connectors and AI gateway
- Capability-aware connector registry.
- Authentication, permissions, timeouts, rate limits, and error contracts.
- Provider-independent AI gateway.
- Data classification and scoped AI tool permissions.

### Phase 8–9 — Platform applications
- PWA for iPad and iPhone.
- Tauri desktop application.
- Platform-specific storage and capability adapters.
- Clear UX for local execution, unavailable runtimes, and interrupted jobs.

### Phase 10–12 — Advanced capabilities
- Advanced triggers and scheduling with honest runtime guarantees.
- MCP interoperability.
- Optional VPS worker and authenticated remote protocol.

### Phase 13–15 — Verification and release
- Cross-platform conformance and end-to-end tests.
- Security, performance, recovery, and upgrade hardening.
- Packaging, signing, updates, documentation, and release readiness.

Integration testing begins in Phase 3; Phase 13 is the full-system verification gate, not the first time integration tests run.

## 9. Phase 0 technical proofs to prioritize

Before committing to implementation details, validate:

1. Whether the chosen TypeScript workflow engine can run consistently in browser and desktop contexts without leaking platform-specific APIs into shared packages.
2. Whether the selected PWA storage model provides adequate durability for the intended mobile MVP, including browser eviction and app lifecycle behavior.
3. Whether Tauri can package the same interface and expose the minimum required desktop storage and worker APIs on the intended desktop targets.
4. Whether the desktop worker lifecycle and shutdown/restart recovery model meet the product's local execution expectations.
5. Whether the visual builder can represent branching, errors, ports, and versioned nodes without constraining the workflow schema.
6. Whether the same workflow fixtures pass conformance tests across browser-compatible and desktop engine environments.

These proofs should be small, isolated, and documented. Do not build the full application as a proof of concept.

## 10. Acceptance gates

### Architecture acceptance
- Every platform's execution and storage responsibilities are explicit.
- Shared contracts are separated from platform adapters.
- Runtime capability vocabulary is defined.
- Job ownership and interrupted execution behavior are documented.
- Mobile background limitations are reflected in product promises.
- VPS is optional and isolated behind explicit protocols.
- Security boundaries and credential handling are documented.

### MVP acceptance
- The five initial nodes are explicitly approved in the PRD.
- Workflows validate against a versioned schema.
- Unsupported nodes fail clearly.
- Execution records survive the supported runtime's restart scenarios.
- Uncertain external side effects are not blindly retried.
- The PWA and desktop app use the same workflow contract.
- Platform capability mismatches are visible to users.
- Automated tests cover core engine behavior and platform adapters.

## 11. Explicit non-goals for the initial MVP

- Guaranteed 24/7 execution on iPad or iPhone.
- Automatic handoff of active jobs between devices.
- Required VPS hosting.
- Native iOS/iPadOS application before an Apple build environment is available.
- Full Apple Notes CRUD without supported public APIs.
- Exactly-once execution for arbitrary external side effects.
- Microservices, Redis, Kafka, or Kubernetes without demonstrated need.
- Full MCP Server hosting on iPad/iPhone.
- Arbitrary JavaScript execution in workflow expressions.

## 12. Approval boundary

This document is a revised architecture proposal for Phase 0 review. It does not implement or authorize implementation.

The following remain prohibited until separately approved:
- Creating or modifying application source code.
- Installing dependencies.
- Creating PWA or Tauri application scaffolding.
- Creating cloud infrastructure or a VPS.
- Changing the README or existing roadmap.
- Committing or pushing repository changes.

The next step is to review and approve the Phase 0 specifications and technical proof plan. Only then should Phase 1 begin.
