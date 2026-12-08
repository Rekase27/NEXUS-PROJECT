# NEXUS Roadmap Traceability

**Status:** Draft  
**Source:** [`NEXUS-Development-and-Integration-Roadmap.md`](NEXUS-Development-and-Integration-Roadmap.md) ("RM"), which stays unchanged (decision D-024)  
**Purpose:** Show where every roadmap requirement went, so none is dropped silently.

## How to read this table

| Status | Meaning |
|---|---|
| **Carried** | Applies as written. The target document must include it. |
| **Modified** | Applies, with a change recorded in the reference given. |
| **Superseded** | Replaced. The reference says by what. |
| **Deferred** | Still intended, but outside the MVP. The reference says until when. |
| **Open** | Not yet decided. The target document must decide it. |

"Target" is the specification that must cover the requirement. Phase 0 can't be accepted while a row is still Open without an owner, or points to a target document that doesn't exist or doesn't cover it.

Abbreviations: **DL** decision log, **ARCH** revised cross-platform architecture, **CR** cross-platform consistency review, **RR** readiness review, **WR** workspace review.

## §1–§3 Vision, principles and process

| ID | RM requirement | Status | Reference | Target |
|---|---|---|---|---|
| T-001 | §1 Product vision: Zapier ease, Make visuals, n8n extensibility | Carried | DL D-001 | PRD |
| T-002 | §1 Apple-first, iPad primary, iPhone companion | Modified | D-028, ADR-0001 | PRD |
| T-003 | §1 Local-first with optional VPS | Carried | D-009 | PRD, ARCHITECTURE |
| T-004 | §1 Provider-independent AI gateway | Deferred (post-MVP) | D-027 | ARCHITECTURE, Phase 7 |
| T-005 | §1 Integrations through APIs, native Apple frameworks and MCP | Modified: native Apple frameworks deferred with the native app | D-028, ADR-0001 | PRD, CONNECTOR-SPEC |
| T-006 | §1 "NEXUS must remain useful without a VPS" | Carried, with a stated limit: for an owner without a computer, persistent execution needs the VPS | D-009, D-018 | PRD |
| T-007 | §2.1 Apple-first | Modified | D-028 | PRD |
| T-008 | §2.2 Local-first | Carried | — | ARCHITECTURE |
| T-009 | §2.3 VPS-optional | Carried | D-009 | ARCHITECTURE |
| T-010 | §2.4 Runtime-aware, by capability not device | Carried | ARCH §5.2 | CONNECTOR-SPEC |
| T-011 | §2.5 Durable execution | Carried | — | EXECUTION-SPEC, DATABASE-SPEC |
| T-012 | §2.6 Portable, versioned workflows | Carried | D-006 | WORKFLOW-SPEC |
| T-013 | §2.7 Sync independent of engine and queue | Carried. CloudKit as the technology superseded. Sync carrier open (CR M-15). | ADR-0001 | ARCHITECTURE, DATABASE-SPEC |
| T-014 | §2.8 Capability-aware connectors | Carried | — | CONNECTOR-SPEC |
| T-015 | §2.9 Provider-independent AI | Carried; deferred post-MVP | D-027 | ARCHITECTURE |
| T-016 | §2.10 Engine-first | Carried | ADR-0002 §6 | IMPLEMENTATION-PLAN |
| T-017 | §2.11 Secure by default | Carried | — | SECURITY-SPEC |
| T-018 | §2.12 Graceful degradation | Carried | — | EXECUTION-SPEC, PLATFORM-CONSTRAINTS |
| T-019 | §2.13 Modular monolith | Carried | ADR-0003 §1 | ARCHITECTURE |
| T-020 | §2.14 No fake functionality | Carried | — | ENGINEERING-RULES, TESTING-STANDARDS |
| T-021 | §2.15 Documented change control | Carried | ADR process | ENGINEERING-RULES |
| T-022 | §3 Six-step phase cycle and acceptance gates | Carried | — | IMPLEMENTATION-PLAN |

## Part I — Phases

| ID | RM requirement | Status | Reference | Target |
|---|---|---|---|---|
| T-100 | Phase 0 tasks (vision, MVP scope, architecture, runtimes, naming, standards, dependencies, acceptance criteria, open decisions) | Carried | D-023 | All Phase 0 documents |
| T-101 | Phase 0 eight required documents | Carried, plus three added | D-023 | `docs/README.md` |
| T-102 | Phase 0 exit: specs are the source of truth before implementation | Modified: tooling-only Phase 1 may start earlier | D-020, D-031 | IMPLEMENTATION-PLAN |
| T-110 | Phase 1 objective and acceptance criteria | Carried, applied to the TypeScript monorepo | ADR-0003 | IMPLEMENTATION-PLAN |
| T-111 | Phase 1 "Create the NEXUS repository" | Modified: the repository exists | — | IMPLEMENTATION-PLAN |
| T-112 | Phase 1 Swift/SwiftUI app, Swift Packages, `NEXUS/` layout | Superseded | ADR-0001, ADR-0003 | — |
| T-113 | Phase 1 minimal application shell | Modified: Phase 1 is tooling only; the PWA comes in build step 2 | ADR-0003 §1, §5 | IMPLEMENTATION-PLAN |
| T-114 | Phase 1 logging and diagnostics without secrets | Carried | — | IMPLEMENTATION-PLAN, SECURITY-SPEC |
| T-115 | Phase 1 Apple build environment constraint | Superseded | ADR-0001, D-010 | — |
| T-120 | Phase 2 workflow definition tasks (format, nodes, connections, validation, variables, triggers, requirements, errors, versioning, import/export, compatibility) | Carried | — | WORKFLOW-SPEC |
| T-121 | Phase 2 schema example | Modified: illustrative only; schema gaps fixed in WORKFLOW-SPEC §2 | WR R5, D-041 | WORKFLOW-SPEC |
| T-122 | Phase 2 acceptance criteria | Carried | — | WORKFLOW-SPEC, TESTING-STANDARDS |
| T-130 | Phase 3 engine tasks | Carried | — | EXECUTION-SPEC |
| T-131 | Phase 3 five initial nodes | Modified: AI Generate replaced by Transform/JSON | D-025 | PRD |
| T-132 | Phase 3 acceptance criteria | Carried | — | TESTING-STANDARDS |
| T-140 | Phase 4 durable execution tasks | Carried | — | EXECUTION-SPEC |
| T-141 | Phase 4 needs persistence before Phase 5 | Modified: minimal persistence moves into Phase 4 | WR R2, ARCH §8 | DATABASE-SPEC, IMPLEMENTATION-PLAN |
| T-142 | Phase 4 recovery behaviour table | Carried; needs per-runtime definitions | CR M-10 | EXECUTION-SPEC |
| T-143 | Phase 4 critical reliability rules | Carried | — | EXECUTION-SPEC, ENGINEERING-RULES |
| T-150 | Phase 5 SQLite with GRDB | Superseded: SQLite in the Node worker; library open | ADR-0001, D-008 | DATABASE-SPEC |
| T-151 | Phase 5 migrations, data domains, export, backup/restore, audit, retention | Carried | — | DATABASE-SPEC, SECURITY-SPEC |
| T-152 | Phase 5 Keychain credential storage | Superseded; replacement credential policy open | ADR-0001, CR M-13 | SECURITY-SPEC |
| T-153 | Phase 5 storage principles: SQLite authoritative, sync not a queue, server secrets server-side | Carried | — | DATABASE-SPEC |
| T-154 | Phase 5 "iCloud Drive stores user files" | Deferred with the native app | D-028 | — |
| T-160 | Phase 6 connector framework tasks | Carried; deferred post-MVP except what HTTP Request needs | D-027 | CONNECTOR-SPEC |
| T-161 | Phase 6 manifest with device-named runtimes | Modified: capability vocabulary (CONNECTOR-SPEC §4) | ARCH §5.2, ADR-0002 §3, D-041 | CONNECTOR-SPEC |
| T-162 | Phase 6 integration categories: Apple | Deferred with the native app | D-028 | — |
| T-163 | Phase 6 integration categories: Core, AI, Developer, MCP | Carried; deferred post-MVP except HTTP | D-027 | CONNECTOR-SPEC |
| T-170 | Phase 7 NexusAI (all tasks, requirements, acceptance) | Deferred (post-MVP) | D-025, D-027 | ARCHITECTURE |
| T-180 | Phase 8 dashboard, creation, builder, configuration, history, errors | Carried, delivered as a PWA | D-003 | PRD, IMPLEMENTATION-PLAN |
| T-181 | Phase 8 three UX modes on one workflow definition | Carried | — | PRD, WORKFLOW-SPEC |
| T-182 | Phase 8 iPad layouts and keyboard navigation | Carried, for the PWA | — | PRD |
| T-190 | Phase 9 native iPad and iPhone integration lists | Deferred with the native app | ADR-0001 | — |
| T-191 | Phase 9 CloudKit sync | Superseded as the technology; sync itself deferred | ADR-0001, D-027 | ARCHITECTURE |
| T-192 | Phase 9 Apple integration scope table | Deferred with the native app; iCloud calendar and contacts a candidate | D-028, D-029 | — |
| T-193 | Phase 9 platform constraints (no 24/7 device execution, suspension, device-bound data) | Carried | DL constraints 1–2 | PLATFORM-CONSTRAINTS |
| T-194 | Phase 9 "iPad and iPhone register as separate runtimes" | Deferred: no cross-device control in the MVP | D-017 | — |
| T-200 | Phase 10 advanced workflow features and nodes | Deferred (post-MVP) | D-027 | IMPLEMENTATION-PLAN |
| T-201 | Phase 10 scheduled and webhook triggers | Deferred; need the worker or VPS (RR O5, CR M-11) | D-027 | PLATFORM-CONSTRAINTS, IMPLEMENTATION-PLAN |
| T-202 | Phase 10 sandboxed code is a separate security project | Carried | — | SECURITY-SPEC |
| T-210 | Phase 11 MCP client and advanced integrations | Deferred (post-MVP); stdio transport only outside the browser | D-012, D-027 | CONNECTOR-SPEC |
| T-220 | Phase 12 VPS runtime coordination | Deferred; the VPS runs the same Node worker | ADR-0002 §2 | ARCHITECTURE |
| T-221 | Phase 12 MVP simplification (no automatic transfer of running jobs) | Carried | D-017 | EXECUTION-SPEC |
| T-230 | Phase 13 integration test matrix | Carried; integration tests start in Phase 3 | RR O7, ARCH §8 | TESTING-STANDARDS |
| T-231 | Phase 13 Scenario A (local AI workflow) | Deferred until NexusAI | D-025 | TESTING-STANDARDS |
| T-232 | Phase 13 Scenario B (Shortcuts) | Deferred with the native app | D-028 | — |
| T-233 | Phase 13 Scenarios C, D, E | Carried (C needs the VPS) | — | TESTING-STANDARDS |
| T-240 | Phase 14 security, performance and reliability hardening | Carried; core threat model pulled into Phase 0 | RR O6 | SECURITY-SPEC, TESTING-STANDARDS |
| T-250 | Phase 15 release tasks | Carried | — | IMPLEMENTATION-PLAN |
| T-251 | Phase 15 target "Apple ecosystem: Shortcuts, CloudKit" | Modified | D-028 | PRD |

## Parts II–VI

| ID | RM requirement | Status | Reference | Target |
|---|---|---|---|---|
| T-300 | Part II release names and phase groupings | Superseded | ADR-0001 | IMPLEMENTATION-PLAN |
| T-301 | Part II "a release is approved only when its acceptance criteria pass" | Carried | — | IMPLEMENTATION-PLAN |
| T-310 | Part III priorities and deliberately postponed features | Carried | — | PRD, IMPLEMENTATION-PLAN |
| T-320 | Part IV implementation protocol | Carried; Swift, GRDB, Keychain and CloudKit references superseded | ADR-0001 | ENGINEERING-RULES |
| T-321 | Part IV permanent engineering rules | Carried | — | ENGINEERING-RULES |
| T-330 | Part V progress tracker | Carried; renumbered by the implementation plan | ADR-0001 | IMPLEMENTATION-PLAN |
| T-340 | Part VI three starting deliverables | Modified: deliverable 2's "minimal app shell" follows ADR-0003 | ADR-0003 | IMPLEMENTATION-PLAN |
| T-341 | Part VI "Specify → Build → Test → Recover → Integrate → Audit → Release" | Carried | — | ENGINEERING-RULES |

## Counts

| Status | Rows |
|---|---|
| Carried | 49 |
| Modified | 12 |
| Superseded | 6 |
| Deferred | 13 |
| Open | 0 (open items sit inside rows, assigned to a target) |
| **Total** | **80** |

Counts are recomputed whenever rows change. A row may mention more than one status; it is counted by its first status.
