# NEXUS Product Requirements (PRD)

**Status:** **Historical baseline.** Approved v1.0 (product owner, 8 December 2026; D-035). Superseded wherever later approved decisions (D-042 to D-045) conflict.  
**Date:** 7 December 2026; reconciliation note added 11 December 2026  
**Owner:** Product owner  
**Scope:** What NEXUS was specified to be on 8 December 2026. Technical design belongs to the other specifications listed in [`docs/README.md`](README.md).

> **Reconciliation note, 11 December 2026.** Under D-042, product requirements and release scope are now governed by the Notion PRD (currently **v0.3, approved 12 December 2026, D-048**) and the decisions in the Notion Master Project Handover. This v1.0 text is kept unchanged as the approved historical baseline; it is not replaced by an unapproved draft. Read it with these changes:
>
> | Section | What changed | Decision |
> |---|---|---|
> | §1, §2 | Apple-first, **not Apple-only**. AI-provider access is part of the product, not post-MVP: a supported AI provider is required for full activation (BYOI). | D-043, D-044 |
> | §3, §4 | Platform priority is iOS/iPadOS (PWA first), then macOS and Windows as first-class runtime targets delivered in stages; optional user-owned server or cloud; Android future-compatible. No simultaneous launch or identical behaviour is promised. Basic registration and assignment of *new* runs to eligible runtimes is staged after the single-runtime foundation; active-run transfer stays excluded. | D-044 (supersedes D-017, D-018 in part) |
> | §4.1 | The zero-cost requirement is replaced by BYOI: no NEXUS-hosted execution or credits by default; users' own third-party charges may apply and are disclosed; no silent provider or model switching. NEXUS pricing is undecided. | D-043 (supersedes D-034) |
> | §5.3 | The five nodes stand; no sixth initial node. The AI Supervisor is a product service, not a node. | D-044 (clarifies D-025) |
> | §5, §6 | A broad mock/preview accompanies the functional core. It uses synthetic data, labels every capability, and never counts as acceptance evidence. | D-045 |
> | §7 | No longer out of scope: the core AI Supervisor, scheduled triggers (on an eligible persistent runtime), macOS and Windows targets, basic new-run assignment. Still staged or deferred: webhook triggers, broad connector framework, MCP, broad sync, active-run transfer, coordinator failover, advanced federation, marketplace, general credential vault, AI workflow nodes. | D-044 (supersedes D-027 in part) |
> | §10 | D-035 approves this v1.0 only. It doesn't approve Notion PRD v0.3. | D-044 |

Every requirement here cites the decision or roadmap section it comes from. Anything not yet decided is listed in §9 rather than assumed.

---

## 1. Product identity

**NEXUS — Personal Automation Operating System.** A local-first automation platform that connects applications, AI models, devices and services through visual workflows (D-001).

Product goals (DL "Product definition"; roadmap §1):
- Zapier-like ease of use.
- Make-like visual workflow building.
- n8n-inspired extensibility.
- An iPad- and iPhone-first experience (§2).
- AI-provider independence (post-MVP).
- MCP interoperability, client first (post-MVP; D-012).
- Useful local operation without a VPS (D-009).

These are goals for the full product. The MVP delivers only §5.

## 2. What "Apple-first" means

NEXUS is used mainly from an iPad, with the iPhone as a companion (roadmap §2.1). Until a native app exists, both are served by a Progressive Web App installed from Safari (D-003, D-028).

The PWA **cannot** use Shortcuts, App Intents, EventKit (Calendar, Reminders), Contacts, Keychain, CloudKit, native background tasks or native notifications (ADR-0001 impact assessment). These are deferred with the native app (D-011) and must not be promised in product copy until then.

## 3. Users

| User | Situation | Source |
|---|---|---|
| **Primary: the product owner** | Personal use. Works from an iPad and GitHub Codespaces. Has no desktop or laptop computer. | D-010, D-018 |
| Later: other individuals | Users with a computer, for whom a desktop app is the preferred persistent host | D-007 |

Multi-user, team and enterprise use are out of scope (roadmap Part III "Later").

## 4. Platforms and runtimes

| Runtime | MVP role | Limits the user must be told about | Source |
|---|---|---|---|
| **Node worker** (headless, command line) | Runs workflows with persistent execution records. During development it runs in Codespaces. | Codespaces stops idle machines, so it is not an always-on host. | ADR-0002 §2 |
| **PWA** on iPad and iPhone (Safari installed to the home screen, iPadOS/iOS 17+; platform constraints §7) | Build, view and run workflows while the app is open | No background execution; HTTP limited by CORS; browser storage can be evicted | ADR-0002 §3, §7 |
| Optional VPS | **Not in the MVP.** Later the only way for the owner to get always-on, scheduled or webhook execution | — | ADR-0002 §6, D-027 |
| Desktop app (Tauri) | **Not in the MVP.** Deferred until a computer is available | — | D-018 |

Each runtime runs only its own jobs. The PWA does not control the worker in the MVP (D-017).

### 4.1 Cost constraint (D-034) — superseded by D-043 (BYOI); see the reconciliation note

The MVP must cost nothing to build, host and use:

| Item | Cost | Condition |
|---|---|---|
| PWA hosting on GitHub Pages | Free | The repository stays public |
| Installing the PWA from Safari | Free | — |
| CI on GitHub Actions | Free | The repository stays public |
| Codespaces for development and the worker | Free | Within the monthly allowance |

Optional, post-MVP, and paid: a VPS (the only route to 24/7, scheduled or webhook execution for an owner without a computer), AI provider usage, paid third-party APIs, a custom domain. A native app would also need the Apple Developer Program (D-033). None may become an MVP dependency without the product owner's approval.

## 5. MVP scope

The MVP is delivered in the two build steps of ADR-0002 §6. Roadmap Part II's "Local MVP" (Phases 0–5 plus the minimum builder from Phase 8) maps onto them.

### 5.1 Increment 1: engine and Node worker

- **Define:** a workflow is a versioned JSON document validated against the workflow schema (roadmap Phase 2).
- **Validate:** invalid workflows are rejected with actionable errors. Unknown or unimplemented node types fail validation and never appear to work (WR R5).
- **Run:** the worker runs a workflow from its command-line interface, from the manual trigger to the end.
- **Record:** every execution has a unique ID, records the workflow version it ran, and keeps its history after a worker restart (roadmap Phase 4, Part IV).
- **Fail honestly:** external calls with an uncertain outcome are marked uncertain, not retried blindly (roadmap Phase 4).

### 5.2 Increment 2: PWA

- Create and edit workflows using the same workflow format.
- Run a workflow in the foreground and see its result.
- See execution history and understandable errors.
- See clearly when a workflow needs a capability the PWA doesn't have, such as an HTTP endpoint that blocks browser requests.
- iPad layouts and external keyboard navigation (roadmap Phase 8).

Only the Simple Builder level of the three UX modes is required for the MVP. All modes must edit the same workflow definition (roadmap Phase 8 design rule).

### 5.3 The five MVP nodes (D-025, D-026)

| Node | Purpose | Node worker | PWA |
|---|---|---|---|
| Manual Trigger | Starts an execution when the user asks | Supported | Supported |
| HTTP Request | Sends and receives HTTP requests | Supported | Only services that allow browser requests (CORS). No proxy in the MVP. |
| Condition | Routes execution down one branch | Supported | Supported |
| Transform/JSON | Reshapes data between nodes | Supported | Supported |
| Save File | Saves output | Writes only into a configured folder | Offers the file as a download |

The exact inputs, outputs, ports and the expression language used by Condition and Transform/JSON are defined in the workflow specification, not here.

## 6. MVP acceptance criteria

From ARCH §10 "MVP acceptance" and roadmap Phases 2–4. Each must pass with automated tests before the MVP is called complete:

1. The five nodes above are the only operational node types.
2. Workflows validate against a versioned schema; unsupported nodes fail clearly.
3. A workflow using all five nodes runs end to end on the Node worker.
4. Execution records survive a worker restart. What the PWA guarantees across a reload is defined in the execution specification (§9).
5. Uncertain external side effects are not blindly retried.
6. The PWA and the worker use the same workflow format and the same engine.
7. Capability mismatches, such as CORS-blocked requests in the PWA, are visible to the user.
8. No secret appears in a workflow definition, export or log.

## 7. Out of scope for the MVP (D-027) — superseded in part by D-044; see the reconciliation note

Deferred, not rejected:

| Item | Comes back with |
|---|---|
| AI Generate and every AI node; NexusAI | Roadmap Phase 7 |
| Connector framework beyond what HTTP Request needs | Roadmap Phase 6 |
| MCP client (and any MCP server) | Roadmap Phase 11 |
| Scheduled and webhook triggers | The optional VPS worker |
| VPS deployment | ADR-0002 build step 3 |
| Desktop app | A computer to test on (D-018) |
| Sync between devices; PWA controlling the worker | A later design (D-017; CR M-5, M-15) |
| Native Apple integrations | The native app (D-011) |
| iCloud calendar and contacts | A connector specification (D-029) |
| Visual Canvas and Advanced Editor modes | Roadmap Phase 8 beyond the MVP |
| Arbitrary code execution, including JavaScript in expressions | A separate security project (roadmap Phase 10; ARCH §11) |
| Exactly-once guarantees for external actions | Never promised (roadmap Phase 4) |

## 8. Long-term capabilities

The full-product targets in roadmap Phase 15 remain the direction, with the Apple-specific ones changed by D-028. The traceability table records the state of each.

**Candidate integration (D-029):** iCloud calendar and contacts through CalDAV/CardDAV. Only a runtime outside the browser can do this, because of CORS, and it needs its own connector specification and credential handling. It is not committed scope.

## 9. Open questions for this PRD

| # | Question | Decided in |
|---|---|---|
| Q1 | Minimum iPadOS/iOS and Safari versions. Proposed: iPadOS/iOS 17, Safari installed to the home screen ([platform constraints](NEXUS-PLATFORM-CONSTRAINTS.md) §7). | Platform constraints, on approval |
| Q2 | Does the PWA's foreground execution need to survive a reload in the MVP, given browser storage eviction? | EXECUTION-SPEC |
| Q3 | Can the PWA store any long-lived credential (for example an API key used by HTTP Request), and if so how? | SECURITY-SPEC |
| Q4 | Does the PWA ship with starter templates in the MVP? (roadmap Phase 8 lists template selection) | Product owner, before approval |
| Q5 | Should `rekase27.github.io` remain the PWA's permanent address? Browser data doesn't move if it changes (ADR-0003 §3). | Product owner, before Increment 2 |

## 10. Approval

| Field | Value |
|---|---|
| Reviewed by | Product owner |
| Approved on | 8 December 2026 |
| Changes requested | None |

Approved as written (decision log D-035). Changes now follow the change-control rule: a decision-log entry or ADR first, then an update to this document. The open questions in §9 stay open and are settled in the documents named there.

**Historical baseline since 11 December 2026.** The product owner approved the Notion PRD v0.3 on 12 December 2026 (D-048); it governs product requirements. This v1.0 text stays unchanged as the historical baseline, apart from the reconciliation note at the top.
