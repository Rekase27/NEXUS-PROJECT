# NEXUS

**Personal Automation Operating System**: a local-first automation platform that connects apps, AI models, devices and services through visual workflows.

NEXUS aims to combine Zapier-like ease of use, Make-like visual workflows and n8n-inspired extensibility. It is Apple-first, not Apple-only: iPad and iPhone first through an installable web app, with macOS and Windows as first-class runtime targets delivered in stages. It is local-first and BYOI (bring your own infrastructure): you connect your own AI provider and services, any third-party charges are yours and are disclosed, and a server is optional.

## Status

**Gate 0: specification reconciliation, in progress.** No application code exists yet, and no mechanism has been proven. The repository holds planning documents only.

## Planned direction

- **Shared engine:** one platform-neutral TypeScript workflow engine.
- **iPad and iPhone:** an installable Progressive Web App for building workflows and running them while the app is open. No background execution is promised.
- **macOS and Windows:** first-class runtime targets, delivered in stages. Persistent and scheduled execution need one of these or an optional user-owned server.
- **AI Supervisor:** a core product service using the AI provider you choose. It diagnoses and proposes; deterministic policy authorizes.
- **Android:** future-compatible, not an initial priority. **Native Apple apps:** when an App Store path is feasible.
- **Preview:** a clearly labelled mock of the larger product, using sample data only.

Release order and dates are not decided. See the [documentation index](docs/README.md) and [decision log](docs/NEXUS-PHASE-0-DECISION-LOG.md) (D-042 to D-045).

## Documentation

| Document | Purpose |
|---|---|
| [Documentation index](docs/README.md) | Every document, its status and the document authority rules |
| [Product requirements v1.0 (historical baseline)](docs/NEXUS-PRD.md) | The 8 December MVP scope, with a note on what later decisions changed |
| [Roadmap traceability (draft)](docs/NEXUS-ROADMAP-TRACEABILITY.md) | Where every roadmap requirement went |
| [Decision log](docs/NEXUS-PHASE-0-DECISION-LOG.md) | Approved and open decisions |
| [Architecture Decision Records](docs/decisions/) | Individual finalized decisions |
| [Architecture](docs/NEXUS-ARCHITECTURE.md) | Approved architecture, superseded in part; see its §15 |
| [Revised cross-platform architecture](docs/NEXUS-REVISED-CROSS-PLATFORM-ARCHITECTURE.md) | Earlier proposal, now a reference |
| [Development roadmap](docs/NEXUS-Development-and-Integration-Roadmap.md) | Original master roadmap. Partly superseded; see [ADR-0001](docs/decisions/ADR-0001-cross-platform-pivot-supersession.md). |
| [Workspace review](docs/NEXUS-ROADMAP-WORKSPACE-REVIEW.md) | Roadmap reconciliation review |
| [Phase 0 readiness review](docs/NEXUS-PHASE-0-READINESS-REVIEW.md) | Engineering review of the original roadmap |
| [Cross-platform consistency review](docs/NEXUS-PHASE-0-CROSS-PLATFORM-CONSISTENCY-REVIEW.pdf) | Review of the cross-platform architecture |

Where documents conflict, authority is by domain ([decision D-042](docs/NEXUS-PHASE-0-DECISION-LOG.md#decisions-recorded-at-gate-0-reconciliation); details in the [documentation index](docs/README.md#document-authority)). If that doesn't settle it, ask the product owner.
