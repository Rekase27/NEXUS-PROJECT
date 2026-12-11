# NEXUS documentation index

This is the list of NEXUS planning and specification documents and the status of each. Phase 0 (specification) is in progress. No phase is complete.

**Where documents conflict**, follow the precedence order in [ADR-0001](decisions/ADR-0001-cross-platform-pivot-supersession.md):

1. Architecture Decision Records in [`decisions/`](decisions/), newest first
2. [Decision log](NEXUS-PHASE-0-DECISION-LOG.md)
3. Approved specifications (below)
4. [Revised cross-platform architecture](NEXUS-REVISED-CROSS-PLATFORM-ARCHITECTURE.md)
5. [Original roadmap](NEXUS-Development-and-Integration-Roadmap.md)
6. Review documents, which are findings, not decisions

If the order doesn't settle a conflict, stop and ask the product owner.

## Status values

| Status | Meaning |
|---|---|
| Not started | The document doesn't exist yet. |
| Draft | Written, not yet reviewed by the product owner. Not a source of truth. |
| Approved | Reviewed and approved by the product owner, with date. Engineering source of truth for its scope. |
| Superseded | Kept for history. Read the record named in its entry instead. |
| Reference | A review or historical source. Informs decisions but doesn't decide anything. |

## Decisions

| Document | Status | Purpose |
|---|---|---|
| [Decision log](NEXUS-PHASE-0-DECISION-LOG.md) | Active | Approved, delegated and open decisions |
| [ADR-0001](decisions/ADR-0001-cross-platform-pivot-supersession.md) | Accepted | Cross-platform pivot; which roadmap sections it supersedes; precedence |
| [ADR-0002](decisions/ADR-0002-headless-node-worker-and-build-order.md) | Accepted | Shared engine in a headless Node worker; build order |
| [ADR-0003](decisions/ADR-0003-repository-layout-tooling-and-phase-1-gating.md) | Accepted | Repository layout, tooling, PWA hosting, phase gates |
| [ADR-0004](decisions/ADR-0004-workflow-template-language.md) | Accepted | Workflow template language and structured conditions |

## Phase 0 specification set

The roadmap's eight required documents plus three added specifications (decision D-023). They should be written roughly in this order, because later ones depend on earlier ones.

| # | Document | Status | Purpose | Depends on | Gates |
|---|---|---|---|---|---|
| 1 | [`NEXUS-PRD.md`](NEXUS-PRD.md) | Approved 2026-12-08 | Users, MVP scope, five MVP nodes, non-goals | — | Phase 1 (MVP node list) |
| 2 | [`NEXUS-PLATFORM-CONSTRAINTS.md`](NEXUS-PLATFORM-CONSTRAINTS.md) *(added)* | Approved 2026-12-08; proofs P-1 to P-3 complete | Verified limits of Safari PWAs, the Node worker, Codespaces and the optional VPS, with sources | PRD | Architecture, execution, security |
| 3 | [`NEXUS-ENGINEERING-RULES.md`](NEXUS-ENGINEERING-RULES.md) | Approved 2026-12-08 | Permanent rules from roadmap Part IV, plus document precedence | — | All implementation |
| 4 | [`NEXUS-ARCHITECTURE.md`](NEXUS-ARCHITECTURE.md) | Approved 2026-12-08 | Consolidates the revised architecture and ADR-0001 to ADR-0003 | PRD, platform constraints | Phase 1 |
| 5 | [`NEXUS-WORKFLOW-SPEC.md`](NEXUS-WORKFLOW-SPEC.md) | Approved 2026-12-08 | Workflow schema, ports, triggers, expressions, versioning | Architecture, connector spec | Phase 2 |
| 6 | [`NEXUS-CONNECTOR-SPEC.md`](NEXUS-CONNECTOR-SPEC.md) *(added)* | Approved 2026-12-08 | Node vs connector, capability vocabulary, manifest | Architecture | Phase 3 |
| 7 | [`NEXUS-EXECUTION-SPEC.md`](NEXUS-EXECUTION-SPEC.md) *(added)* | Draft | State machine, checkpoints, ownership, uncertain outcomes, recovery per runtime | Workflow spec, platform constraints | Phase 3 |
| 8 | [`NEXUS-DATABASE-SPEC.md`](NEXUS-DATABASE-SPEC.md) | Draft | Storage-adapter contract, SQLite schema, migrations, sync-ready identifiers | Execution spec | Phase 4 |
| 9 | [`NEXUS-SECURITY-SPEC.md`](NEXUS-SECURITY-SPEC.md) | Draft | Threat model, credentials (including the PWA policy), SSRF, expression safety, audit | Workflow, connector, database specs | Phase 5 |
| 10 | [`NEXUS-TESTING-STANDARDS.md`](NEXUS-TESTING-STANDARDS.md) | Draft | Test strategy, shared conformance fixtures, reliability tests | All of the above | All implementation |
| 11 | [`NEXUS-IMPLEMENTATION-PLAN.md`](NEXUS-IMPLEMENTATION-PLAN.md) | Draft | The single phase plan; replaces roadmap Parts I–II for sequencing | All of the above | All phases |
| — | [`NEXUS-ROADMAP-TRACEABILITY.md`](NEXUS-ROADMAP-TRACEABILITY.md) *(added)* | Draft | Maps every roadmap requirement to where it went | Updated with each spec | Phase 0 acceptance |

Phase 0 is accepted only when every document above is Approved, every traceability row has a final status, and the PWA storage proofs have run (done: platform constraints §6.1). Architecture proofs 1, 5 and 6 are early acceptance tests in Phases 1–3 instead (D-039).

## Sources and reviews

| Document | Status | Notes |
|---|---|---|
| [Phase 0 work summary](NEXUS-PHASE-0-WORK-SUMMARY.md) | Report | Everything written, changed and reviewed in Phase 0 so far. |
| [Original roadmap](NEXUS-Development-and-Integration-Roadmap.md) | Reference, partly superseded | Kept unchanged. See ADR-0001 for superseded sections and the traceability table for everything else. |
| [Revised cross-platform architecture](NEXUS-REVISED-CROSS-PLATFORM-ARCHITECTURE.md) | Reference, superseded | Consolidated into the approved `NEXUS-ARCHITECTURE.md` (D-040). |
| [Workspace review](NEXUS-ROADMAP-WORKSPACE-REVIEW.md) | Reference | R1–R6 dispositions are in the decision log. R3 is superseded. |
| [Phase 0 readiness review](NEXUS-PHASE-0-READINESS-REVIEW.md) | Reference | Swift-specific recommendations are superseded (ADR-0001). |
| [Cross-platform consistency review](NEXUS-PHASE-0-CROSS-PLATFORM-CONSISTENCY-REVIEW.pdf) | Reference | Findings X-, M- and K- are to be resolved in the specifications. |
