# NEXUS Architecture

**Status:** Approved v1.0 (product owner, 8 December 2026); **superseded in part** by D-042 to D-045 (11 December 2026). See the reconciliation note and §15.  
**Date:** 8 December 2026; reconciled 11 December 2026  
**Scope:** The system's runtimes, packages, boundaries and responsibilities for the MVP, and how later capabilities attach. Detailed contracts belong to the workflow, connector, execution, database and security specifications.

**Consolidates:** the revised cross-platform architecture ("ARCH"), ADR-0001 to ADR-0003, decisions D-001 to D-037, the approved PRD and the proven platform constraints. When this document is approved, ARCH becomes a reference document; where they differ, this document and the ADRs apply.

> **Reconciliation note, 11 December 2026.** Later approved product decisions change parts of this document. Where §1–§14 conflict with [§15](#15-reconciled-architecture-direction-11-december-2026), §15 wins. In short:
>
> - Runtimes: iOS/iPadOS PWA first; macOS and Windows are first-class runtime targets delivered in stages; optional user-owned server or cloud; Android future-compatible (D-044). §2's "two MVP runtimes" describes the first build step, not the product boundary.
> - Run ownership: one owner and one journal per run; active runs never move. Basic registration and assignment of *new* runs are staged after the single-runtime foundation (D-044, amending D-017). §2 runtime rule 1 stays true for active runs.
> - AI: the core NEXUS AI Supervisor is a product service, not a node (D-044). §11's "NexusAI after the MVP" is superseded for the Supervisor only.
> - Cost: BYOI replaces "free to build, host and use" (D-043). §1 and §9 cost statements are historical.
> - Persistence: SQLite on persistent runtimes with the `better-sqlite3` direction adopted after its proofs passed (D-057, 13 December 2026); §7's `node:sqlite` candidate note is superseded.
> - Mechanisms (cryptography, pairing, coordinator lease and fencing, schema, scheduler, sandbox, limits) remain open (decision log, open technical decisions).

---

## 1. Summary

- **One TypeScript workflow engine** runs everywhere (ADR-0002 §1).
- **Two MVP runtimes host it:**
  - a **headless Node worker**, which keeps execution records in SQLite;
  - a **PWA** installed from Safari on iPad and iPhone, which runs workflows only in the foreground.
- **Each runtime owns its own jobs and data.** Nothing is shared between devices in the MVP (D-017). *Reconciled (D-044):* each run keeps one owner; basic registration and new-run assignment are staged (§15.1, §15.2).
- ~~**The MVP is free to build, host and use** (D-034).~~ Superseded by BYOI (D-043): no NEXUS-hosted execution by default; users' own third-party charges may apply and are disclosed.
- **Later additions run the same worker and engine:** a VPS, a desktop app and integrations.

## 2. Runtimes

| Runtime | Status | Hosts | Persistence | Runs workflows | Main limits |
|---|---|---|---|---|---|
| **Node worker** (`apps/worker`) | MVP, increment 1 | Engine, MVP nodes, command-line interface | SQLite | Yes, while its host runs | In Codespaces: stops after inactivity, 12-hour maximum, development only (C-401, C-402) |
| **PWA** (`apps/pwa`) | MVP, increment 2 | Engine, MVP nodes, editor, history | IndexedDB, persistent mode requested | Only while the app is open (C-103, proven) | CORS (C-131); no background (C-101); home-screen use only (C-112, C-114, proven) |
| Optional VPS | Deferred | The same Node worker | SQLite on the server | Yes, always on | Costs money (D-034; under BYOI the user's own cost, disclosed, D-043) |
| Desktop app (`apps/desktop`, Tauri) | Deferred until a computer is available (D-018). *Reconciled (D-044): macOS and Windows are first-class runtime targets, staged; the shell choice (D-004) is still unproven.* | The worker as a sidecar process | SQLite | Yes, while the computer is awake | Needs a proof first (ADR-0002 §2) |
| Native iPad/iPhone app | Deferred (D-011, D-033) | — | — | — | Needs the Apple Developer Program |

**Runtime rules:**
1. A job belongs to the runtime that created it and never moves in the MVP (D-017; DL constraint 6). *Reconciled (D-044):* an active run never moves; new runs may later be assigned to another eligible runtime (§15.2).
2. The PWA does not connect to or control a worker (ADR-0002 §5). A PWA on HTTPS can't call a plain-HTTP local worker anyway (C-132).
3. Always-on, scheduled and webhook execution need the VPS (ADR-0002 §6; C-101). *Reconciled (D-044):* they need an eligible persistent runtime, which may be a macOS or Windows runtime or an optional user-owned server once that runtime's capabilities have been researched and validated (not yet done; see platform constraints); never the PWA in the background.

## 3. Repository and packages

From ADR-0003 §1. Folders are created only when the phase that needs them starts.

```text
apps/
  worker/     Headless Node runtime + command-line interface        (increment 1)
  pwa/        React + TypeScript PWA                                (increment 2)
  desktop/    Tauri shell running the worker as a sidecar           (deferred)
packages/
  schema/     Workflow JSON Schema and validator (Ajv)
  engine/     Platform-neutral workflow engine
  nodes/      The five MVP node implementations
  storage/    Storage adapter interface, in-memory adapter, SQLite adapter, IndexedDB adapter
  testing/    Shared workflow fixtures and conformance tests
proofs/       Throwaway diagnostic pages (D-036); never imported
docs/         Specifications, decisions, reviews
```

```text
          apps/worker ──┐        ┌── apps/pwa
                        ▼        ▼
                  packages/nodes ─► packages/engine ─► packages/schema
                        │                 │
                        └──► packages/storage (interfaces)  ◄── adapters chosen by each app
          packages/testing ─► (all packages, test-only)
```

**Dependency rules** (ADR-0003 §1; engineering rules §4):
- `packages/*` never import `apps/*`.
- `packages/engine` and `packages/schema` use no Node-only, browser-only or Tauri APIs.
- Platform-specific code lives in `apps/*` or in adapter modules named for their platform.
- These rules are enforced by tooling from Phase 1.

## 4. Engine and adapters

The engine receives everything platform-specific through adapters supplied by the app that hosts it (ADR-0002 §1). The MVP needs these adapter roles:

| Adapter role | Node worker | PWA | Defined in |
|---|---|---|---|
| Execution store (workflows, executions, checkpoints, operations) | SQLite | IndexedDB | DATABASE-SPEC |
| HTTP | Node's HTTP client | Browser `fetch`, subject to CORS | CONNECTOR-SPEC |
| File output (Save File) | Write into a configured folder | Download, which the user saves to Files with a tap; share sheet as a possible alternative (D-038) | WORKFLOW-SPEC |
| Clock and timers | Node | Browser | EXECUTION-SPEC |
| Single-runner lock | Process-level lock | Web Locks API, available (C-121) | EXECUTION-SPEC |
| Credentials | Open | Open; no secrets in browser storage (C-116) | SECURITY-SPEC |

Adapter interfaces, their transaction rules and their error behaviour are defined in the specifications named. This document fixes only that they exist and which runtime supplies which.

## 5. Capabilities

Runtimes report what they can do; nodes declare what they need; the engine refuses to run a node whose needs aren't met and says why (ARCH §5.2; roadmap §2 principle 4).

Capabilities the MVP needs. The full vocabulary is in the connector specification §4:

| Capability | Node worker | PWA |
|---|---|---|
| `network.outbound` (any host) | Yes | No |
| `network.outbound.cors` (HTTPS to hosts that allow CORS) | — | Yes (ADR-0002 §3; name set by the connector spec, D-041) |
| `files.write.folder` | Yes | No |
| `files.offer.download` | No | Yes (C-141, P-3, D-038) |
| `execution.background` | Yes | No (C-101, C-103) |

## 6. Execution model

The execution specification defines states, checkpoints, retries and reconciliation. This architecture fixes these points:

1. **Save before every step.** Execution state is persisted before any operation that may need recovery. In the PWA, before every step (C-103, proven; engineering rules §6).
2. **Resume, never assume.** After an interruption, reload or restart, a run continues only from its last saved checkpoint (P-1, proven).
3. **Uncertain outcomes are recorded, not retried blindly** (roadmap Phase 4).
4. **One runner per store.** Only one engine instance may run jobs against a given store at a time. In the PWA, tabs and the installed app are separate stores (C-114), and Web Locks can guard one store (C-121). The mechanism is set by the execution specification.
5. **At-least-once with reconciliation;** never exactly-once claims.
6. Each execution records the workflow version it ran.

## 7. Data and storage

| Data | Node worker | PWA | Shared between runtimes? |
|---|---|---|---|
| Workflow definitions | SQLite | IndexedDB | No. Export and import of workflow JSON is the only path in the MVP. |
| Executions, checkpoints, operations, history | SQLite | IndexedDB | No |
| Credentials | Open (SECURITY-SPEC) | No secrets stored (C-116) | No |
| Settings | SQLite | IndexedDB | No |

**Storage rules:**
- Each store is authoritative for its own runtime (engineering rules §8).
- The PWA requests persistent storage on first launch, and warns when opened in a Safari tab (C-112, C-114, proven).
- The SQLite library for the worker is open. `node:sqlite` is a candidate but is a release candidate, not stable (C-302); the database specification decides. *Reconciled (D-044, Section B):* the approved direction keeps `better-sqlite3` as the conditional choice for Node-based persistent runtimes, adopted only if its compatibility, reliability and crash-recovery tests pass. No library is selected.
- Sync is not in the MVP. Identifiers and metadata are designed to be sync-ready (stable IDs, soft-delete markers, version metadata) without building sync (ARCH §8 Phase 5; RR O3).

## 8. Security boundaries

From ARCH §7, the engineering rules and the platform constraints. The security specification turns these into a threat model and controls.

1. **No raw secrets** in workflow definitions, exports or logs.
2. **No secrets in the PWA's browser storage:** the origin `rekase27.github.io` is shared with every GitHub Pages site of the account (C-116).
3. **Content from HTTP responses is untrusted,** including when it later feeds AI or MCP (post-MVP).
4. **No arbitrary code in expressions.** Transform/JSON and Condition use a restricted expression language (ARCH §11; WORKFLOW-SPEC).
5. **Validation and size limits** on workflow inputs and HTTP responses.
6. **SSRF protection** for the worker's HTTP node before it runs on a VPS (ARCH §7). *Reconciled (D-044):* also before it runs on any persistent runtime, including macOS, Windows and user-owned servers, where local-network probing is a risk too.

## 9. Hosting, build and cost

| Concern | MVP choice | Cost | Source |
|---|---|---|---|
| PWA hosting | GitHub Pages from `main`, repository public | Free | ADR-0003 §3; C-501 |
| PWA address | `rekase27.github.io/NEXUS-PROJECT/…`; changing it loses stored data | — | ADR-0003 §3; C-116 |
| Development and worker testing | GitHub Codespaces, 2-core, stopped after use | Free within the allowance | C-404 |
| CI | GitHub Actions on every pull request | Free for public repositories | ADR-0003 §2 |
| Toolchain | Node.js 24 LTS, pnpm, TypeScript strict, Vitest, ESLint, Prettier, Ajv | Free | ADR-0003 §2 |

GitHub Pages currently serves the repository root, including `proofs/`. When the PWA is built, the Pages source will need to change to the PWA's build output. That change needs approval, because the PWA's address must then stay fixed.

## 10. MVP node placement

From the PRD §5.3 and ADR-0002 §4, updated by proof P-3:

| Node | Node worker | PWA |
|---|---|---|
| Manual Trigger | Supported | Supported |
| HTTP Request | Any host | Only hosts that allow browser requests (CORS); no proxy (D-026) |
| Condition | Supported | Supported |
| Transform/JSON | Supported | Supported |
| Save File | Writes into a configured folder | Offers the file as a download; the user taps to save it to Files (D-038) |

## 11. Deferred architecture

| Capability | Attaches as | Comes back when |
|---|---|---|
| VPS worker | The same `apps/worker`, deployed to a server | The owner approves a server (D-034, superseded by D-043: the user's own server, with costs disclosed) |
| Desktop app | Tauri shell + worker sidecar | A computer is available, and the sidecar proof passes (D-018; ADR-0002 §2) |
| PWA ↔ worker connection | An authenticated protocol, to be designed | Staged after the single-runtime foundation (D-044; consistency review M-5). Protocol open. |
| Sync between devices | A separate protocol; carrier undecided | After the MVP (consistency review M-15) |
| Connectors beyond HTTP | Connector registry (roadmap Phase 6) | After the MVP (D-027). *Reconciled (D-044): the shared connector/action contract is first-release direction with a small official set (connector spec §16).* |
| NexusAI and AI nodes | Provider adapters behind one contract (roadmap Phase 7) | AI workflow nodes: staged (D-025). The core AI Supervisor is first-release direction, not deferred (D-044, §15.5). |
| MCP client | Remote MCP over HTTP; local stdio only outside the browser | Roadmap Phase 11 (D-012) |
| iCloud calendar and contacts | CalDAV/CardDAV connector, worker only | A connector spec is approved (D-029) |
| Native Apple app | Expo recommended if revisited | The owner approves the Apple membership (D-033) |

## 12. Phase 0 technical proofs

From ARCH §9:

| # | Proof | Status |
|---|---|---|
| 1 | The engine runs in both the browser and Node without platform APIs leaking into shared packages | **Moved** to Phases 1–3 as an acceptance test (D-039) |
| 2 | PWA storage durability | **Done:** platform proofs P-1 to P-3 (platform constraints §6.1) |
| 3 | Tauri packaging | Deferred with the desktop app |
| 4 | Desktop worker lifecycle | Deferred with the desktop app |
| 5 | The builder can represent branching, errors, ports and versioned nodes | **Moved:** the workflow format is checked in Phase 2; the visual builder in increment 2 (D-039) |
| 6 | Shared fixtures pass in browser and Node | **Moved** to Phases 1–3 as the conformance suite in `packages/testing` (D-039) |

Proofs 1, 5 and 6 need code, so they don't gate Phase 0. They become early acceptance tests in the phases that build the code they test (D-039).

## 13. Open items

| # | Item | Owner |
|---|---|---|
| A-1 | ~~Do proofs 1, 5 and 6 gate Phase 0?~~ Resolved by D-039: no, they move into Phases 1–3. | Resolved |
| A-2 | ~~Save File in the PWA~~ Resolved by D-038: download, saved to Files with a tap. | Resolved |
| A-3 | Worker SQLite library and adapter transaction rules | DATABASE-SPEC |
| A-4 | Credential handling in the worker and the PWA | SECURITY-SPEC |
| A-5 | ~~Final capability vocabulary~~ Resolved: connector spec §4 (D-041) | Resolved |
| A-6 | Single-runner mechanism per store | EXECUTION-SPEC |
| A-7 | GitHub Pages source once the PWA exists | Product owner, at increment 2 |

## 14. Approval

| Field | Value |
|---|---|
| Reviewed by | Product owner |
| Approved on | 8 December 2026 |
| Changes requested | Save File keeps the download (D-038); proofs 1, 5 and 6 move into Phases 1–3 (D-039) |

Approved with those changes (D-040). Further changes follow change control.

## 15. Reconciled architecture direction (11 December 2026)

Recorded from the product owner's approvals in Notion (Groups A–T, architecture readiness Sections A–N, the five technical contract directions; D-044). This section states **direction and target requirements only**. It selects no mechanism, protocol, algorithm, library, number or provider. Each open item is in the decision log's open technical decisions and needs evidence (Gate 1) and separate approval.

### 15.1 Three authority domains

| Domain | Holder | Responsible for | Not responsible for |
|---|---|---|---|
| **Workspace definition authority** | Logical; not one central database | Workspace settings, versioned workflow definitions, runtime enrollment and revocation, permissions | Running anything |
| **Coordinator authority** | One per workspace at a time | Issuing *new* run assignments to eligible runtimes | Owning or moving runs already assigned |
| **Run execution authority** | Exactly one runtime per run (per Execution Attempt) | Executing the run and keeping its authoritative local journal | Changing workspace definitions |

Rules:
1. Every run has **one owner and one authoritative journal**. Replication or sync of a journal doesn't transfer ownership.
2. **No silent transfer of an active run.** Losing the coordinator doesn't transfer ownership of running work.
3. When coordinator authority is uncertain, **stop issuing new assignments**. When a run's state or ownership is uncertain, **pause it** for inspection or reconciliation.
4. How coordinator authority is held, handed over or recovered (lease, fencing, election, quorum) is **open**.

### 15.2 Runtimes, registration and assignment

**Provenance.**
- *Approved direction:* Notion Master Project Handover, "Runtime capability and priority-based selection" (10 December 2026), and approved technical contract directions **#3** (runtime identity and capability envelope) and **#4** (runtime registration and communication lifecycle) (11 December 2026); recorded here through D-044.
- *Immediate documentary source:* Notion Architecture Contracts & Validation Plan v0.1 (Draft): §5 "Runtime identity, capability, and availability contract"; normative clarification §C "Runtime identity/capability envelope" and §D "Runtime lifecycle/message semantics"; §6.2 "Run ownership" (assignment binding); §7 "Runtime selection and BYOI contract".
- *Status of the detail:* the high-level directions are approved. The field lists, message list and ordering below are **draft technical elaborations** from the Contracts plan, not separately approved final schemas.

- **Staging.** Multi-runtime registration and assignment come only after the single-runtime foundation is reliable.
- **Identity and capability envelope (draft elaboration).** Versioned and platform-neutral. It accounts for: a stable runtime ID and a user-visible identity; platform family, runtime class, platform version, runtime software version and protocol version; declared and verified capabilities, kept separate; supported connector/action contract versions; accessible resource references and data locality; trust and permission references and status, without secrets; availability (Available, Busy, Limited, Unavailable, Unknown), the last successful status time and freshness; known platform limitations; and enrollment or revocation state. Declared capabilities are not trusted until verified, and the envelope never grants permission. Handling of unknown fields and versions is open.
- **Lifecycle messages.** Discovery (informational only), registration, authentication and authorization, status, assignment with acknowledgement or rejection, revocation, disconnect, re-enrollment. The wire protocol and the pairing and identity mechanisms are **open**.
- **Assignment binding.** Every assignment binds the workspace, Run ID, Execution Attempt ID, workflow version, runtime, coordinator authority context, required capabilities and authorization.
- **Selection.** **Eligibility always comes before preference** (approved): a runtime is first filtered on (1) workflow requirements, (2) capability and connector compatibility, (3) trust and permissions, (4) locality and (5) fresh availability; an ineligible runtime is skipped whatever its priority. Only then are preferences applied: workflow-specific preference, the workspace's BYOI preference and user-approved tie-breakers. **Workflow-specific preference overrides the workspace preference, which overrides the default fallback** (D-047; approved in Notion on 11 December 2026, architecture readiness Section E). An earlier version of this section called that order proposed, because only the Draft Contracts plan §7 had been cited. The BYOI preference is configurable by the user; there is no hard-coded ranking of platforms or providers. If no runtime qualifies, the run is queued under an expiry policy still to be defined, and the user is told.

### 15.3 Platforms

iOS/iPadOS through the PWA first, until a native App Store path is feasible; macOS and Windows as first-class desktop and runtime targets, delivered in stages; optional user-owned server or cloud runtimes; Android future-compatible. One product and workflow model; platform-specific UI, storage and runtime adapters. **No platform is promised identical behaviour**, and the PWA is never promised background execution. Release order and dates are open.

### 15.4 Persistence

- Local-first and relational: **IndexedDB** in the PWA; **SQLite** on persistent runtimes. `better-sqlite3` is the adopted SQLite library (D-057, proof G1-1). The schema and the final SQLite configuration are not selected.
- Logical record classes stay distinct: workspace and settings, versioned workflows, runtime registrations, runs, Execution Attempts, node attempts, operation records, checkpoints and events, artifact metadata, trigger occurrences, AI memories, audit and security events.
- **Append-only** execution history; current state is a projection of it. Intent is persisted before a side effect is dispatched. Critical records are durable before the step that depends on them; if required persistence fails, dispatch stops.
- **Artifacts** are stored separately from execution records, referenced by metadata.
- **Sync and backup are separate from ownership.** Copying records never moves authority. Backup encryption is open.

### 15.5 AI Supervisor and secrets

- The core **NEXUS AI Supervisor** is a product-level service, not a workflow node. It diagnoses and proposes; **deterministic policy authorizes; the engine executes.** It can't grant permissions or approve its own proposals.
- A supported AI provider is required for full activation (BYOI, D-043). The provider, model and usage are disclosed; no silent switching or fallback to an unapproved provider.
- **Raw secrets never enter** AI context, workflow definitions, logs, exports or AI memories.
- The browser-secret rule (§8.2) is unchanged. How the PWA alone could authenticate to an AI provider is an **open feasibility blocker** (Execution Spec EX-16). Investigation paths (for example OAuth with PKCE, short-lived in-memory tokens, a trusted user-owned runtime, native secure storage) were studied. **Decided (D-059):** the PWA uses OpenRouter's browser sign-in (OAuth with PKCE), with the key held only in memory; the real-provider test passed, and sign-out forgets the key (D-061).

### 15.6 Triggers and connectors

Manual and Schedule triggers are first-release direction; see [workflow spec §13.1](NEXUS-WORKFLOW-SPEC.md#131-reconciled-trigger-direction-11-december-2026). The minimal connector/action contract is in [connector spec §16](NEXUS-CONNECTOR-SPEC.md#16-reconciled-connectoraction-contract-direction-11-december-2026).

### 15.7 Preview

The full-featured mock/preview (D-045) runs on synthetic, isolated data, labels capabilities Available, Simulated, Planned, Unavailable or Platform-limited, never uses real credentials or causes side effects, and is not acceptance evidence. It must not share stores with real execution.
