# NEXUS Architecture

**Status:** Approved v1.0 (product owner, 8 December 2026)  
**Date:** 8 December 2026  
**Scope:** The system's runtimes, packages, boundaries and responsibilities for the MVP, and how later capabilities attach. Detailed contracts belong to the workflow, connector, execution, database and security specifications.

**Consolidates:** the revised cross-platform architecture ("ARCH"), ADR-0001 to ADR-0003, decisions D-001 to D-037, the approved PRD and the proven platform constraints. When this document is approved, ARCH becomes a reference document; where they differ, this document and the ADRs apply.

---

## 1. Summary

- **One TypeScript workflow engine** runs everywhere (ADR-0002 §1).
- **Two MVP runtimes host it:**
  - a **headless Node worker**, which keeps execution records in SQLite;
  - a **PWA** installed from Safari on iPad and iPhone, which runs workflows only in the foreground.
- **Each runtime owns its own jobs and data.** Nothing is shared between devices in the MVP (D-017).
- **The MVP is free to build, host and use** (D-034).
- **Later additions run the same worker and engine:** a VPS, a desktop app and integrations.

## 2. Runtimes

| Runtime | Status | Hosts | Persistence | Runs workflows | Main limits |
|---|---|---|---|---|---|
| **Node worker** (`apps/worker`) | MVP, increment 1 | Engine, MVP nodes, command-line interface | SQLite | Yes, while its host runs | In Codespaces: stops after inactivity, 12-hour maximum, development only (C-401, C-402) |
| **PWA** (`apps/pwa`) | MVP, increment 2 | Engine, MVP nodes, editor, history | IndexedDB, persistent mode requested | Only while the app is open (C-103, proven) | CORS (C-131); no background (C-101); home-screen use only (C-112, C-114, proven) |
| Optional VPS | Deferred | The same Node worker | SQLite on the server | Yes, always on | Costs money (D-034) |
| Desktop app (`apps/desktop`, Tauri) | Deferred until a computer is available (D-018) | The worker as a sidecar process | SQLite | Yes, while the computer is awake | Needs a proof first (ADR-0002 §2) |
| Native iPad/iPhone app | Deferred (D-011, D-033) | — | — | — | Needs the Apple Developer Program |

**Runtime rules:**
1. A job belongs to the runtime that created it and never moves in the MVP (D-017; DL constraint 6).
2. The PWA does not connect to or control a worker (ADR-0002 §5). A PWA on HTTPS can't call a plain-HTTP local worker anyway (C-132).
3. Always-on, scheduled and webhook execution need the VPS (ADR-0002 §6; C-101).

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
- The SQLite library for the worker is open. `node:sqlite` is a candidate but is a release candidate, not stable (C-302); the database specification decides.
- Sync is not in the MVP. Identifiers and metadata are designed to be sync-ready (stable IDs, soft-delete markers, version metadata) without building sync (ARCH §8 Phase 5; RR O3).

## 8. Security boundaries

From ARCH §7, the engineering rules and the platform constraints. The security specification turns these into a threat model and controls.

1. **No raw secrets** in workflow definitions, exports or logs.
2. **No secrets in the PWA's browser storage:** the origin `rekase27.github.io` is shared with every GitHub Pages site of the account (C-116).
3. **Content from HTTP responses is untrusted,** including when it later feeds AI or MCP (post-MVP).
4. **No arbitrary code in expressions.** Transform/JSON and Condition use a restricted expression language (ARCH §11; WORKFLOW-SPEC).
5. **Validation and size limits** on workflow inputs and HTTP responses.
6. **SSRF protection** for the worker's HTTP node before it runs on a VPS (ARCH §7).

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
| VPS worker | The same `apps/worker`, deployed to a server | The owner approves a paid server (D-034) |
| Desktop app | Tauri shell + worker sidecar | A computer is available, and the sidecar proof passes (D-018; ADR-0002 §2) |
| PWA ↔ worker connection | An authenticated protocol, to be designed | After the MVP (D-017; consistency review M-5) |
| Sync between devices | A separate protocol; carrier undecided | After the MVP (consistency review M-15) |
| Connectors beyond HTTP | Connector registry (roadmap Phase 6) | After the MVP (D-027) |
| NexusAI and AI nodes | Provider adapters behind one contract (roadmap Phase 7) | After the MVP (D-025) |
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
