# NEXUS Roadmap Traceability

**Status:** Draft; reconciled with the approved decisions D-042 to D-045 on 11 December 2026  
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

"Target" is the specification that must cover the requirement. Gate 0 can't pass while a row is still Open without an owner, or points to a target document that doesn't exist or doesn't cover it. EXECUTION-SPEC, DATABASE-SPEC, SECURITY-SPEC, TESTING-STANDARDS and IMPLEMENTATION-PLAN exist as Drafts (12 December 2026) and aren't approved. As of 12 December 2026 every row has a final status and every target document exists; coverage of the rows pointing to the new Drafts was checked, and gaps for T-200, T-230, T-233, T-250 and T-310 were filled (see the [Gate 0 review](NEXUS-GATE-0-REVIEW.md)).

**Reconciliation, 11 December 2026.** Rows T-002, T-004, T-006, T-007, T-013, T-015, T-016, T-102, T-113, T-131, T-150, T-152, T-160, T-163, T-170, T-191, T-194, T-201, T-221 and T-231 were updated for D-042 to D-045, as listed in the Notion Architecture Contracts & Validation Plan v0.1. "First-release direction" means approved product direction, not implemented or proven.

Abbreviations: **DL** decision log, **ARCH** revised cross-platform architecture, **CR** cross-platform consistency review, **RR** readiness review, **WR** workspace review, **BYOI** bring your own infrastructure (D-043), **EX-16** the AI-provider authentication item in the Notion Execution Specification v0.2.

## §1–§3 Vision, principles and process

| ID | RM requirement | Status | Reference | Target |
|---|---|---|---|---|
| T-001 | §1 Product vision: Zapier ease, Make visuals, n8n extensibility | Carried | DL D-001 | PRD |
| T-002 | §1 Apple-first, iPad primary, iPhone companion | Modified: Apple-first, not Apple-only; iOS/iPadOS PWA first, macOS and Windows first-class staged targets | D-028, ADR-0001, D-044 | PRD |
| T-003 | §1 Local-first with optional VPS | Carried | D-009 | PRD, ARCHITECTURE |
| T-004 | §1 Provider-independent AI gateway | Modified: the core AI Supervisor is first-release direction with a user-supplied provider (BYOI); AI workflow nodes stay staged | D-043, D-044 (supersede D-027 in part) | PRD, ARCHITECTURE §15.5 |
| T-005 | §1 Integrations through APIs, native Apple frameworks and MCP | Modified: native Apple frameworks deferred with the native app | D-028, ADR-0001 | PRD, CONNECTOR-SPEC |
| T-006 | §1 "NEXUS must remain useful without a VPS" | Carried, with a stated limit: persistent and scheduled execution need an eligible persistent runtime (macOS, Windows or a user-owned server) | D-009, D-044 | PRD |
| T-007 | §2.1 Apple-first | Modified: Apple-first, not Apple-only | D-028, D-044 | PRD |
| T-008 | §2.2 Local-first | Carried | — | ARCHITECTURE |
| T-009 | §2.3 VPS-optional | Carried | D-009 | ARCHITECTURE |
| T-010 | §2.4 Runtime-aware, by capability not device | Carried | ARCH §5.2 | CONNECTOR-SPEC |
| T-011 | §2.5 Durable execution | Carried | — | EXECUTION-SPEC, DATABASE-SPEC |
| T-012 | §2.6 Portable, versioned workflows | Carried | D-006 | WORKFLOW-SPEC |
| T-013 | §2.7 Sync independent of engine and queue | Carried. CloudKit as the technology superseded. Sync carrier open (CR M-15). Sync and backup never transfer ownership. | ADR-0001, D-044 | ARCHITECTURE §15.4, DATABASE-SPEC |
| T-014 | §2.8 Capability-aware connectors | Carried | — | CONNECTOR-SPEC |
| T-015 | §2.9 Provider-independent AI | Carried: BYOI, disclosed provider and model, no silent switching; the Supervisor is first-release direction | D-043, D-044 | ARCHITECTURE §15.5 |
| T-016 | §2.10 Engine-first | Carried. Release sequencing comes only from an approved implementation plan, not from D-016. | ADR-0002 §6, D-044 | IMPLEMENTATION-PLAN |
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
| T-102 | Phase 0 exit: specs are the source of truth before implementation | Modified: Gate 0 (reconciled, coherent, testable specs) then Gate 1 (feasibility evidence). The tooling-only Phase 1 exception is not authorization to implement. | D-020, D-031, D-044 | IMPLEMENTATION-PLAN |
| T-110 | Phase 1 objective and acceptance criteria | Carried, applied to the TypeScript monorepo | ADR-0003 | IMPLEMENTATION-PLAN |
| T-111 | Phase 1 "Create the NEXUS repository" | Modified: the repository exists | — | IMPLEMENTATION-PLAN |
| T-112 | Phase 1 Swift/SwiftUI app, Swift Packages, `NEXUS/` layout | Superseded | ADR-0001, ADR-0003 | — |
| T-113 | Phase 1 minimal application shell | Modified: Phase 1 is tooling only; the PWA comes in build step 2; nothing starts before the Gate 0 / Gate 1 sequence allows it | ADR-0003 §1, §5, D-044 | IMPLEMENTATION-PLAN |
| T-114 | Phase 1 logging and diagnostics without secrets | Carried | — | IMPLEMENTATION-PLAN, SECURITY-SPEC |
| T-115 | Phase 1 Apple build environment constraint | Superseded | ADR-0001, D-010 | — |
| T-120 | Phase 2 workflow definition tasks (format, nodes, connections, validation, variables, triggers, requirements, errors, versioning, import/export, compatibility) | Carried | — | WORKFLOW-SPEC |
| T-121 | Phase 2 schema example | Modified: illustrative only; schema gaps fixed in WORKFLOW-SPEC §2 | WR R5, D-041 | WORKFLOW-SPEC |
| T-122 | Phase 2 acceptance criteria | Carried | — | WORKFLOW-SPEC, TESTING-STANDARDS |
| T-130 | Phase 3 engine tasks | Carried | — | EXECUTION-SPEC |
| T-131 | Phase 3 five initial nodes | Modified: AI Generate replaced by Transform/JSON. No sixth initial node; the AI Supervisor is not a node. | D-025, D-044 | PRD |
| T-132 | Phase 3 acceptance criteria | Carried | — | TESTING-STANDARDS |
| T-140 | Phase 4 durable execution tasks | Carried; run states, retries, run identity, handled errors and Save File updated by the Handover's "Execution Specification v0.2 review — six decisions approved (11 December 2026)" | ESR-1 to ESR-6 | EXECUTION-SPEC |
| T-141 | Phase 4 needs persistence before Phase 5 | Modified: minimal persistence moves into Phase 4 | WR R2, ARCH §8 | DATABASE-SPEC, IMPLEMENTATION-PLAN |
| T-142 | Phase 4 recovery behaviour table | Carried; needs per-runtime definitions | CR M-10 | EXECUTION-SPEC |
| T-143 | Phase 4 critical reliability rules | Carried; retry rule reworded for R2 evidence and the R3 cap (Handover six decisions, decision 2) | ESR-2 | EXECUTION-SPEC, ENGINEERING-RULES |
| T-150 | Phase 5 SQLite with GRDB | Superseded: SQLite on persistent runtimes; `better-sqlite3` conditional on its proofs; library not selected | ADR-0001, D-008, D-044 | DATABASE-SPEC |
| T-151 | Phase 5 migrations, data domains, export, backup/restore, audit, retention | Carried | — | DATABASE-SPEC, SECURITY-SPEC |
| T-152 | Phase 5 Keychain credential storage | Superseded; replacement credential policy open. No general credential vault in the MVP; AI-provider authentication is a narrow separate scope (EX-16). | ADR-0001, CR M-13, D-044 | SECURITY-SPEC |
| T-153 | Phase 5 storage principles: SQLite authoritative, sync not a queue, server secrets server-side | Carried | — | DATABASE-SPEC |
| T-154 | Phase 5 "iCloud Drive stores user files" | Deferred with the native app | D-028 | — |
| T-160 | Phase 6 connector framework tasks | Modified: a shared, versioned connector/action contract is first-release direction, with a small tested official set; marketplace staged | D-027, D-044 | CONNECTOR-SPEC §16 |
| T-161 | Phase 6 manifest with device-named runtimes | Modified: capability vocabulary (CONNECTOR-SPEC §4) | ARCH §5.2, ADR-0002 §3, D-041 | CONNECTOR-SPEC |
| T-162 | Phase 6 integration categories: Apple | Deferred with the native app | D-028 | — |
| T-163 | Phase 6 integration categories: Core, AI, Developer, MCP | Modified: the approved direction is a small, tested official connector set; its exact categories and individual connectors are not yet selected. The core AI Supervisor (BYOI) is separate from AI workflow nodes, which stay staged. MCP stays staged/deferred. | D-027, D-044 | CONNECTOR-SPEC |
| T-170 | Phase 7 NexusAI (all tasks, requirements, acceptance) | Modified: the core AI Supervisor (diagnose and propose; policy authorizes) is first-release direction; AI nodes, agent builder and the broader NexusAI scope stay deferred | D-025, D-044 | ARCHITECTURE §15.5 |
| T-180 | Phase 8 dashboard, creation, builder, configuration, history, errors | Carried, delivered as a PWA | D-003 | PRD, IMPLEMENTATION-PLAN |
| T-181 | Phase 8 three UX modes on one workflow definition | Carried | — | PRD, WORKFLOW-SPEC |
| T-182 | Phase 8 iPad layouts and keyboard navigation | Carried, for the PWA | — | PRD |
| T-190 | Phase 9 native iPad and iPhone integration lists | Deferred with the native app | ADR-0001 | — |
| T-191 | Phase 9 CloudKit sync | Superseded as the technology; broad sync staged | ADR-0001, D-027, D-044 | ARCHITECTURE |
| T-192 | Phase 9 Apple integration scope table | Deferred with the native app; iCloud calendar and contacts a candidate | D-028, D-029 | — |
| T-193 | Phase 9 platform constraints (no 24/7 device execution, suspension, device-bound data) | Carried | DL constraints 1–2 | PLATFORM-CONSTRAINTS |
| T-194 | Phase 9 "iPad and iPhone register as separate runtimes" | Modified: basic runtime registration and new-run assignment are staged after the single-runtime foundation; no active-run transfer | D-017, D-044 | ARCHITECTURE §15.2 |
| T-200 | Phase 10 advanced workflow features and nodes | Deferred (post-MVP) | D-027 | IMPLEMENTATION-PLAN |
| T-201 | Phase 10 scheduled and webhook triggers | Modified: scheduled triggers are first-release direction on an eligible persistent runtime, never PWA background; webhook triggers stay deferred | D-027, D-044 | WORKFLOW-SPEC §13.1, IMPLEMENTATION-PLAN |
| T-202 | Phase 10 sandboxed code is a separate security project | Carried | — | SECURITY-SPEC |
| T-210 | Phase 11 MCP client and advanced integrations | Deferred (post-MVP); stdio transport only outside the browser | D-012, D-027 | CONNECTOR-SPEC |
| T-220 | Phase 12 VPS runtime coordination | Deferred; the VPS runs the same Node worker | ADR-0002 §2 | ARCHITECTURE |
| T-221 | Phase 12 MVP simplification (no automatic transfer of running jobs) | Carried: no active-run transfer and no automatic coordinator failover | D-017, D-044 | EXECUTION-SPEC, ARCHITECTURE §15.1 |
| T-230 | Phase 13 integration test matrix | Carried; integration tests start in Phase 3 | RR O7, ARCH §8 | TESTING-STANDARDS |
| T-231 | Phase 13 Scenario A (local AI workflow) | Deferred until AI workflow nodes; the Supervisor is not a node | D-025, D-044 | TESTING-STANDARDS |
| T-232 | Phase 13 Scenario B (Shortcuts) | Deferred with the native app | D-028 | — |
| T-233 | Phase 13 Scenarios C, D, E | D and E carried. C modified: public webhooks staged (Q1), replaced by a scheduled run on a user-owned server (testing standards §11.3) | D-044 | TESTING-STANDARDS |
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
| Carried | 47 |
| Modified | 18 |
| Superseded | 6 |
| Deferred | 9 |
| Open | 0 (open items sit inside rows, assigned to a target) |
| **Total** | **80** |

Counts are recomputed whenever rows change. A row may mention more than one status; it is counted by its first status.
