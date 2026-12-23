# NEXUS documentation index

This is the list of NEXUS planning and specification documents and the status of each. Gate 0 (reconciled, coherent, testable specifications) is **in progress and not passed**. Gate 1 (feasibility evidence) is **not passed**. No phase is complete and no implementation has started.

## Document authority

Authority is by domain, not one global order ([D-042](NEXUS-PHASE-0-DECISION-LOG.md#decisions-recorded-at-gate-0-reconciliation), which supersedes the global precedence clause of ADR-0001 and D-013):

| # | Source | Authoritative for |
|---|---|---|
| 1 | The product owner's current explicit instruction and later approved decisions | The current task and product-owner intent |
| 2 | Notion **Master Project Handover** | Product direction and cross-agent project context |
| 3 | Notion **PRD** (currently v0.3, Approved 12 December 2026, D-048) | Product requirements and release scope |
| 4 | Notion **Execution Specification** (currently v0.2, Draft; its 11 December overlay records approved behaviour) | Approved execution behaviour and operational rules |
| 5 | GitHub architecture and technical specifications (this folder) | The reconciled technical design. It must satisfy 1–4. |
| 6 | GitHub ADRs in [`decisions/`](decisions/) | Only the explicit technical decisions within each ADR's stated scope |
| 7 | Source code | **Approved** v1.0, 12 December 2026 (D-048). Proposed and Open items inside keep their labels.

- An older ADR or entry never overrides a later approved product decision. History is kept: superseded entries carry a note and the [supersession register](NEXUS-PHASE-0-DECISION-LOG.md#supersession-register) gives the scope.
- Review documents and the [original roadmap](NEXUS-Development-and-Integration-Roadmap.md) are evidence and history, not decisions.
- A Draft document is a proposal, not an instruction. A specific decision in it binds when the product owner explicitly approved it and it is recorded in the canonical Notion sources. A decision approved in the Notion Master Handover is valid without waiting for a GitHub decision-log or ADR entry.
- **If sources conflict across domains, a technical design can't satisfy a product requirement, or a decision is ambiguous, stop and ask the product owner.**

The Notion pages live in the owner's private workspace and are not copied here. Where a GitHub document below disagrees with them, it carries a reconciliation note saying which parts are superseded.

## Status values

| Status | Meaning |
|---|---|
| Not started | The document doesn't exist yet. |
| Draft | Written, not yet reviewed by the product owner. Not a source of truth. |
| Approved | Reviewed and approved by the product owner, with date. Engineering source of truth for its scope, within the authority above. |
| Superseded in part | Approved, but later decisions replace the sections named in its reconciliation note. The rest still applies. |
| Historical baseline | An approved earlier version kept for history. Later decisions win wherever they conflict. |
| Superseded | Kept for history. Read the record named in its entry instead. |
| Reference | A review or historical source. Informs decisions but doesn't decide anything. |

## Decisions

| Document | Status | Purpose |
|---|---|---|
| [Decision log](NEXUS-PHASE-0-DECISION-LOG.md) | Active | Approved, delegated and open decisions; D-042 to D-045 and the supersession register |
| [ADR-0001](decisions/ADR-0001-cross-platform-pivot-supersession.md) | Accepted; precedence clause superseded by D-042 | Cross-platform pivot; which roadmap sections it supersedes |
| [ADR-0002](decisions/ADR-0002-headless-node-worker-and-build-order.md) | Accepted; superseded in part by D-044 | Shared engine in a headless Node worker; build order |
| [ADR-0003](decisions/ADR-0003-repository-layout-tooling-and-phase-1-gating.md) | Accepted; Phase 1 exception read with the Gate 0 / Gate 1 sequence (D-044) | Repository layout, tooling, PWA hosting, phase gates |
| [ADR-0004](decisions/ADR-0004-workflow-template-language.md) | Accepted | Workflow template language and structured conditions |

## Phase 0 specification set

The roadmap's eight required documents plus three added specifications (decision D-023). They should be written roughly in this order, because later ones depend on earlier ones.

| # | Document | Status | Purpose | Depends on | Gates |
|---|---|---|---|---|---|
| 1 | [`NEXUS-PRD.md`](NEXUS-PRD.md) | **Historical baseline**: v1.0 approved 2026-12-08 (D-035); superseded where D-042 to D-045 conflict. Current requirements: Notion PRD v0.3 (approved 12 Dec 2026, D-048). | Users, MVP scope, five MVP nodes, non-goals | — | Phase 1 (MVP node list; historical). This gate reference doesn't make v1.0 override current approved product requirements. |
| 2 | [`NEXUS-PLATFORM-CONSTRAINTS.md`](NEXUS-PLATFORM-CONSTRAINTS.md) *(added)* | Approved 2026-12-08; proofs P-1 to P-3 complete. Cost rows reinterpreted by D-043. | Verified limits of Safari PWAs, the Node worker, Codespaces and the optional VPS, with sources | PRD | Architecture, execution, security |
| 3 | [`NEXUS-ENGINEERING-RULES.md`](NEXUS-ENGINEERING-RULES.md) | Approved 2026-12-08; §1, §2, §3, §5, §6, §7 and §8 amended for D-042 to D-045 (11 December 2026) | Permanent rules from roadmap Part IV, plus document authority | — | All implementation |
| 4 | [`NEXUS-ARCHITECTURE.md`](NEXUS-ARCHITECTURE.md) | Approved 2026-12-08; **superseded in part** (see its reconciliation note) | Consolidates the revised architecture and ADR-0001 to ADR-0003 | PRD, platform constraints | Phase 1 |
| 5 | [`NEXUS-WORKFLOW-SPEC.md`](NEXUS-WORKFLOW-SPEC.md) | Approved 2026-12-08; **superseded in part** (Schedule trigger direction) | Workflow schema, ports, triggers, expressions, versioning | Architecture, connector spec | Phase 2 |
| 6 | [`NEXUS-CONNECTOR-SPEC.md`](NEXUS-CONNECTOR-SPEC.md) *(added)* | Approved 2026-12-08; **superseded in part** (minimal connector/action contract) | Node vs connector, capability vocabulary, manifest | Architecture | Phase 3 |
| 7 | [`NEXUS-EXECUTION-SPEC.md`](NEXUS-EXECUTION-SPEC.md) *(added)* | **Approved** v1.0, 12 December 2026 (D-048). Proposed and Open items inside keep their labels. | State machine, checkpoints, ownership, uncertain outcomes, recovery per runtime | Workflow spec, platform constraints | Phase 3 |
| 8 | [`NEXUS-DATABASE-SPEC.md`](NEXUS-DATABASE-SPEC.md) | **Approved** v1.0, 12 December 2026 (D-048). Proposed and Open items inside keep their labels. | Storage-adapter contract, persistence record classes, migrations, sync-ready identifiers | Execution spec | Phase 4 |
| 9 | [`NEXUS-SECURITY-SPEC.md`](NEXUS-SECURITY-SPEC.md) | **Approved** v1.0, 12 December 2026 (D-048). Proposed and Open items inside keep their labels. | Threat model, credentials (including the PWA policy), AI-provider authentication, SSRF, expression safety, audit | Workflow, connector, database specs | Phase 5 |
| 10 | [`NEXUS-TESTING-STANDARDS.md`](NEXUS-TESTING-STANDARDS.md) | **Approved** v1.0, 12 December 2026 (D-048). Proposed and Open items inside keep their labels. | Test strategy, evidence results, shared conformance fixtures, fault injection, device checks | All of the above | All implementation |
| 11 | [`NEXUS-IMPLEMENTATION-PLAN.md`](NEXUS-IMPLEMENTATION-PLAN.md) | **Approved** v1.0, 12 December 2026 (D-048). Proposed and Open items inside keep their labels. | The single plan: approved Gates 0 to 5 (T8), Gate 1 proofs, staged platforms; replaces roadmap Parts I–II and D-016 for sequencing | All of the above | All phases |
| — | [`NEXUS-THREAT-MODEL.md`](NEXUS-THREAT-MODEL.md) *(added)* | **Approved** v1.0, 12 December 2026 (D-048). Proposed and Open items inside keep their labels. | Assets, trust boundaries, attackers, threats TM-01 to TM-26, residual risks, release-blocking threats | Security spec | Gate 0; reviewed at each stage |
| — | [`NEXUS-DEVICE-TRUST-OPTIONS.md`](NEXUS-DEVICE-TRUST-OPTIONS.md) *(added)* | **Draft** options paper, 13 December 2026 (D-063). Its four choices were approved 14 December 2026 (D-064); its detailed rules stay Proposed. | Choices for device sign-in, pairing, recovery and revocation (G1-6, OQ-S2) | Security spec §7, threat model | Gate 1 (G1-6); Gate 4 |
| — | [`NEXUS-BACKUP-ENCRYPTION-OPTIONS.md`](NEXUS-BACKUP-ENCRYPTION-OPTIONS.md) *(added)* | **Draft** options paper, 14 December 2026 (D-067). Its three choices were approved 14 December 2026 (D-068); its detailed rules stay Proposed. | Choices for backup encryption and key recovery (OQ-D10, OQ-S8) | Database spec §11.2, security spec §11.1 | Gate 1 (G1-11, backup part) |
| — | [`NEXUS-GATE-0-REVIEW.md`](NEXUS-GATE-0-REVIEW.md) *(added)* | **Gate 0 passed** 12 December 2026 (D-048) | The T10 checklist, deferrals, owner decisions, platform support matrix | All of the above | Gate 0 |
| — | [`NEXUS-GATE-1-REPORT.md`](NEXUS-GATE-1-REPORT.md) *(added)* | **Gate 1 passed as a Conditional Pass**, 16 December 2026 (D-071); drafted 15 December 2026 (D-070) | The Gate 1 completion report: each proof's result, evidence, conditions and what passes to later gates | Implementation plan §4; testing standards §11.1 | Gate 1 |
| — | [`NEXUS-GATE-2-PLAN.md`](NEXUS-GATE-2-PLAN.md) *(added)* | **Approved** 17 December 2026 (D-073), with Phase 1; Phase 3 values approved (D-075); Phases 2 and 3 built (D-076, D-077); Phase 4 decisions (D-078, §4.5) and Phase 4 built (D-079); Phase 5 decisions (D-080, §4.6) and Phase 5 built (D-081) | Gate 2 phases 1 to 5 in detail: starting point, work, acceptance, the decisions each phase needs, the Phase 1 dependency list (OQ-P2), risks | Implementation plan §5; ADR-0003; execution, database and security specs | Gate 2 |
| — | [`NEXUS-GATE-2-PHASE-1-REPORT.md`](NEXUS-GATE-2-PHASE-1-REPORT.md) *(added)* | Built 17 December 2026 (D-074), for the owner's review | The Phase 1 completion report: repository foundation | Implementation plan §5; ADR-0003 | Gate 2, Phase 1 |
| — | [`NEXUS-GATE-2-PHASE-2-REPORT.md`](NEXUS-GATE-2-PHASE-2-REPORT.md) *(added)* | Built 17 December 2026 (D-076), for the owner's review | The Phase 2 completion report: workflow definition (`packages/schema`) | Workflow spec §9 to §15; ADR-0003; ADR-0004 | Gate 2, Phase 2 |
| — | [`NEXUS-GATE-2-PHASE-3-REPORT.md`](NEXUS-GATE-2-PHASE-3-REPORT.md) *(added)* | Built 17 December 2026 (D-077), for the owner's review | The Phase 3 completion report: core engine (`packages/engine`, `packages/nodes`, `packages/testing`) | Execution spec §5 to §12; connector spec §7 to §10; workflow spec §6 | Gate 2, Phase 3 |
| — | [`NEXUS-GATE-2-PHASE-4-REPORT.md`](NEXUS-GATE-2-PHASE-4-REPORT.md) *(added)* | Built 17 December 2026 (D-079), for the owner's review | The Phase 4 completion report: durable execution (`packages/storage`, recovery in `packages/engine`, the worker's ownership lock) | Execution spec §8 to §11; database spec §4, §6; testing standards §5 | Gate 2, Phase 4 |
| — | [`NEXUS-GATE-2-PHASE-5-REPORT.md`](NEXUS-GATE-2-PHASE-5-REPORT.md) *(added)* | Built 18 December 2026 (D-081), for the owner's review | The Phase 5 completion report: network protections, file limits, redaction, migrations, audit, retention and deletion, export and import with review | Security spec §8 to §15; database spec §8, §10, §11 | Gate 2, Phase 5 |
| — | [`NEXUS-GATE-2-COMPLETION-REPORT.md`](NEXUS-GATE-2-COMPLETION-REPORT.md) *(added)* | Reviewed 18 December 2026: Conditional Pass (D-082), for the owner's review | The Gate 2 completion report: exit criteria against evidence, coverage of the specs' test lists, gaps closed, platforms, conditions and risks | Implementation plan §5; execution spec §16; database spec §12; testing standards §7 | Gate 2 |
| — | [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) *(added)* | **Approved** 22 December 2026 (D-085) | The iPad and iPhone app in five phases: starting point, findings, acceptance, the decisions for the owner, risks | Implementation plan §6; PRD v0.3; security spec §10; testing standards §8.1 | Gate 3a |
| — | [`NEXUS-GATE-3A-PHASE-1-REPORT.md`](NEXUS-GATE-3A-PHASE-1-REPORT.md) *(added)* | Built 22 December 2026 (D-086); device check open | Gate 3a Phase 1, the app foundation: what was built, evidence, limits, and what publishing needs |
| — | [`NEXUS-GATE-3A-PHASE-2-REPORT.md`](NEXUS-GATE-3A-PHASE-2-REPORT.md) *(added)* | Built 22 December 2026 (D-087); two behaviours for the owner's review | Gate 3a Phase 2, the browser runtime: what was built, evidence, findings and limits | Gate 3a plan; execution spec §9; database spec §6.1 | Gate 3a |
| — | [`NEXUS-GATE-3A-PHASE-3-REPORT.md`](NEXUS-GATE-3A-PHASE-3-REPORT.md) *(added)* | Built 22 December 2026 (D-089); four behaviours for the owner's review; published as 0.3.0 (D-090) | Gate 3a Phase 3, building workflows: what was built, evidence, findings and limits | Gate 3a plan | Gate 3a |
| — | [`NEXUS-GATE-3A-PHASE-4-REPORT.md`](NEXUS-GATE-3A-PHASE-4-REPORT.md) *(added)* | Built 23 December 2026 (D-091); five behaviours for the owner's review; published as 0.4.0 (D-092) | Gate 3a Phase 4, running and history: what was built, evidence, findings and limits | Gate 3a plan | Gate 3a |
| — | [`NEXUS-GATE-3A-PHASE-5-REPORT.md`](NEXUS-GATE-3A-PHASE-5-REPORT.md) *(added)* | Built 23 December 2026 (D-093); seven behaviours for the owner's review; published as 0.5.0 (D-094) | Gate 3a Phase 5, data, settings and first use: what was built, evidence, findings and limits | Gate 3a plan | Gate 3a |
| — | [`NEXUS-GATE-3A-COMPLETION-REPORT.md`](NEXUS-GATE-3A-COMPLETION-REPORT.md) *(added)* | **Draft** 23 December 2026; device checks open | The Gate 3a review: every item of testing standards §8.1 with its evidence, and what is left | Gate 3a plan; testing standards §8.1 | Gate 3a |
| — | [`NEXUS-ROADMAP-TRACEABILITY.md`](NEXUS-ROADMAP-TRACEABILITY.md) *(added)* | **Approved** 12 December 2026 (D-048) | Maps every roadmap requirement to where it went | Updated with each spec | Gate 0 |

**Gate 0** passes only when the specifications above are reconciled with D-042 to D-045, coherent with each other and testable; every traceability row has a final status; and the product owner approves them. **Gate 1** needs feasibility evidence for the mechanisms they depend on (see the decision log's [open technical decisions](NEXUS-PHASE-0-DECISION-LOG.md#open-technical-decisions-gate-0-reconciliation)). **Gate 0 passed on 12 December 2026 (D-048).** Gate 1 has not passed; proof G1-1 (SQLite) is approved to start (D-051). The PWA storage proofs have run (platform constraints §6.1); architecture proofs 1, 5 and 6 are early acceptance tests (D-039). Preview (mock) screens never count as acceptance evidence (D-045).

## Sources and reviews

| Document | Status | Notes |
|---|---|---|
| [Original roadmap](NEXUS-Development-and-Integration-Roadmap.md) | Reference, partly superseded | Kept unchanged. See ADR-0001 for superseded sections and the traceability table for everything else. |
| Notion Master Project Handover, PRD v0.3, Execution Specification v0.2, Architecture Contracts & Validation Plan v0.1, Agent Operating Guide v0.0.7 | Owner's private workspace | Authority as above. PRD v0.3, Execution Spec v0.2 and Contracts v0.1 are Draft; only the decisions they record as owner-approved bind. |
| [Revised cross-platform architecture](NEXUS-REVISED-CROSS-PLATFORM-ARCHITECTURE.md) | Reference, superseded | Consolidated into the approved `NEXUS-ARCHITECTURE.md` (D-040). |
| [Workspace review](NEXUS-ROADMAP-WORKSPACE-REVIEW.md) | Reference | R1–R6 dispositions are in the decision log. R3 is superseded. |
| [Phase 0 readiness review](NEXUS-PHASE-0-READINESS-REVIEW.md) | Reference | Swift-specific recommendations are superseded (ADR-0001). |
| [Cross-platform consistency review](NEXUS-PHASE-0-CROSS-PLATFORM-CONSISTENCY-REVIEW.pdf) | Reference | Findings X-, M- and K- are to be resolved in the specifications. |
