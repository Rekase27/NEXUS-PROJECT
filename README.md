# NEXUS

**Personal Automation Operating System**: a local-first automation platform that connects apps, AI models, devices and services through visual workflows.

NEXUS aims to combine Zapier-like ease of use, Make-like visual workflows and n8n-inspired extensibility, with an iPad- and iPhone-first experience, AI-provider independence and MCP interoperability. A VPS is optional, not required.

## Status

**Phase 0: specification.** No application code exists yet. The repository currently holds planning documents only.

## Planned architecture

- **Shared engine:** one platform-neutral TypeScript workflow engine.
- **Node worker:** a headless Node.js runtime that hosts the engine for persistent execution. The optional VPS and a future desktop app run the same worker.
- **iPad and iPhone:** an installable Progressive Web App (React + TypeScript) for building workflows and running them while the app is open.
- **Desktop:** a Tauri app, deferred.
- **Native Apple apps:** deferred until an Apple build environment is available.

See [ADR-0002](docs/decisions/ADR-0002-headless-node-worker-and-build-order.md) for the build order.

## Documentation

| Document | Purpose |
|---|---|
| [Documentation index](docs/README.md) | Every document, its status and the precedence order |
| [Product requirements (draft)](docs/NEXUS-PRD.md) | MVP scope and non-goals |
| [Roadmap traceability (draft)](docs/NEXUS-ROADMAP-TRACEABILITY.md) | Where every roadmap requirement went |
| [Decision log](docs/NEXUS-PHASE-0-DECISION-LOG.md) | Approved and open decisions |
| [Architecture Decision Records](docs/decisions/) | Individual finalized decisions |
| [Cross-platform architecture](docs/NEXUS-REVISED-CROSS-PLATFORM-ARCHITECTURE.md) | Current architecture proposal |
| [Development roadmap](docs/NEXUS-Development-and-Integration-Roadmap.md) | Original master roadmap. Partly superseded; see [ADR-0001](docs/decisions/ADR-0001-cross-platform-pivot-supersession.md). |
| [Workspace review](docs/NEXUS-ROADMAP-WORKSPACE-REVIEW.md) | Roadmap reconciliation review |
| [Phase 0 readiness review](docs/NEXUS-PHASE-0-READINESS-REVIEW.md) | Engineering review of the original roadmap |
| [Cross-platform consistency review](docs/NEXUS-PHASE-0-CROSS-PLATFORM-CONSISTENCY-REVIEW.pdf) | Review of the cross-platform architecture |

Where documents conflict, [ADR-0001](docs/decisions/ADR-0001-cross-platform-pivot-supersession.md) sets which one takes precedence.
