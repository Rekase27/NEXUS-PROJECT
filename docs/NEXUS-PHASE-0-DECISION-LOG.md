# NEXUS Phase 0 Decision Log

**Project:** NEXUS — Personal Automation Operating System  
**Decision status:** Approved direction, 7 December 2026  
**Scope:** Product identity and cross-platform architecture direction  
**Implementation status:** Documentation only. No application code or dependencies are authorized by this decision log.

## Decision-record conventions

- **Approved** means the product owner explicitly approved the direction in the 7 December 2026 conversation.
- **Proposed / requires specification** means the direction is approved at a high level, but detailed technical design and validation remain part of Phase 0.
- **Open** means the decision has not yet been made.
- **Approved (delegated)** means the lead engineer made the decision under the product owner's blanket approval ("do whatever you recommend and I will accept", 7 December 2026). The owner may reverse any such decision with a later entry; until then it binds like any other approved decision.

## Approved decisions

| ID | Decision | Status | Consequence |
|---|---|---|---|
| D-001 | NEXUS's primary identity is **Personal Automation Operating System**. | Approved | README, PRD, and product messaging must describe an automation platform, not only an Apple ecosystem MCP server. |
| D-002 | NEXUS targets iPad, iPhone, and desktop. | Approved | The product architecture must support mobile and desktop experiences. |
| D-003 | The initial iPad/iPhone delivery method is an installable Progressive Web App (PWA). | Approved | The initial mobile experience is browser-based and installable from Safari where supported; it is not a native iOS app. |
| D-004 | Tauri is the proposed desktop application shell. | Proposed / requires specification (corrected by D-030) | Desktop packaging is planned around Tauri, subject to a Phase 0 technical proof and platform review. |
| D-005 | React and TypeScript are the proposed shared application stack. | Proposed / requires specification for React (corrected by D-030). TypeScript for the engine is approved by D-014. | Shared interface and application logic are planned in TypeScript, subject to validation. |
| D-006 | NEXUS will use shared workflow definitions and shared engine contracts across supported platforms. | Approved | Platform-specific applications must not create incompatible workflow formats or independently redefine workflow semantics. |
| D-007 | Desktop is the preferred local persistent execution host. | Approved | Desktop can provide a more persistent local worker than a mobile PWA, subject to OS sleep, permissions, and runtime availability. |
| D-008 | SQLite is the proposed desktop persistence technology; browser-based mobile delivery uses a separate browser-storage adapter, initially evaluated around IndexedDB. | Proposed / requires specification (corrected by D-030) | Persistence must be abstracted behind interfaces; browser storage must not be treated as native SQLite. |
| D-009 | VPS/remote execution remains optional, not a prerequisite for core local functionality. | Approved | Local workflows must remain useful without a VPS; remote-only capabilities must be clearly identified. |
| D-010 | Early development must not require a paid Mac or paid remote Mac service. | Approved | Phase 0 and early portable development must be achievable from the existing iPad/Codespaces workflow. |
| D-011 | Native Apple application development is deferred until a suitable Apple build environment is available. | Approved | Native iOS/iPadOS application work is not an early-phase deliverable. |
| D-012 | MCP is an interoperability capability, not NEXUS's primary product identity. | Approved | MCP Client support is the initial direction; an MCP Server may be considered later as an optional capability. |

## Product definition

**NEXUS — Personal Automation Operating System**

A local-first automation platform that connects applications, AI models, devices, and services through visual workflows.

Product experience goals:
- Zapier-like ease of use.
- Make-like visual workflow experience.
- n8n-inspired extensibility and architecture.
- Apple-first user experience and integrations where platform APIs permit.
- AI-provider independence.
- MCP interoperability.
- Local-first operation with optional remote execution.

These are product goals, not claims that every capability is available on every platform.

## Constraints carried forward

1. An iPad or iPhone being powered on does not guarantee continuous background execution.
2. A PWA must not promise 24/7 execution. Mobile execution is best-effort and constrained by browser and operating-system lifecycle policies.
3. Desktop local execution depends on the computer being powered on, awake, and permitted to run the worker.
4. A VPS is an optional continuously reachable runtime for capabilities such as public webhooks and persistent remote scheduling.
5. Device-bound operations must run only on a runtime that has the required capabilities and permissions.
6. Without a coordinating remote authority, a locally created job remains owned by its originating device. Automatic transfer of in-progress jobs between devices is deferred.
7. Cloud synchronization is not a transactional job queue and does not itself execute workflows.
8. Do not promise exactly-once execution for arbitrary external actions. Prefer at-least-once delivery, idempotency where available, and explicit reconciliation of uncertain outcomes.
9. Credentials must not be stored as raw secrets in workflow definitions, exports, or logs.
10. Do not add microservices, Redis, Kafka, Kubernetes, or other infrastructure without a demonstrated requirement.

## Decisions still open

The following decisions are not settled by approval of the high-level cross-platform direction. They must be recorded and resolved in the relevant Phase 0 specifications.

### Before Phase 1

- Whether the initial repository remains a single monorepo.
- Final repository folder layout and document naming.
- Exact supported desktop operating systems and minimum versions.
- Exact supported mobile browsers and minimum iPadOS/iOS versions.
- Whether macOS is a supported NEXUS runtime, beyond being a possible future development/build host.
- Desktop packaging, signing, update, and distribution approach.
- Whether the first desktop target is Windows, macOS, Linux, or a staged subset.
- Whether the web/PWA application is hosted locally, remotely, or supports both modes.
- Exact boundary between browser UI, local desktop worker, and optional remote worker.
- Whether TypeScript is sufficient for all shared engine requirements, and which desktop-native components require Rust through Tauri.

### Before workflow and execution implementation

- Workflow schema, node type versioning, stable serialization, and schema validation.
- Edge ports and branching representation.
- Expression/data-reference language and its security boundaries.
- Authoritative trigger representation.
- Node versus connector responsibilities.
- Capability vocabulary and runtime capability negotiation.
- Execution state machine, checkpoint timing, lease semantics, fencing authority, and recovery.
- Handling of uncertain external side effects and manual reconciliation.
- Local job ownership when no VPS is configured.
- Sync scope, conflict policy, and sync technology.
- Credential storage and whether credentials are device-specific or can be shared securely.
- Data classification, AI tool permissions, and prompt-injection defenses.
- MCP specification version, transport, authentication, tool versioning, and workflow representation.
- VPS protocol, device authentication, and secret-handling model.

## Decisions recorded after the cross-platform consistency review

Approved by the product owner on 7 December 2026, on the lead engineer's recommendation. Details are in the linked ADRs.

| ID | Decision | Status | Record |
|---|---|---|---|
| D-013 | Where documents conflict, ADRs take precedence, then this log, then the architecture plan, then the roadmap. The roadmap's native-Swift sections and workspace review R3 are superseded. | Approved | [ADR-0001](decisions/ADR-0001-cross-platform-pivot-supersession.md) |
| D-014 | One shared TypeScript engine implementation, free of platform-specific APIs. | Approved | [ADR-0002](decisions/ADR-0002-headless-node-worker-and-build-order.md) |
| D-015 | Persistent execution runs in a headless Node worker. A future desktop app runs it as a Tauri sidecar, and the optional VPS runs the same worker. The PWA runs the engine in the foreground only. | Approved; the desktop sidecar needs a proof before desktop work | ADR-0002 |
| D-016 | Build order: engine and Node worker, then PWA, then the optional VPS and the desktop app in an order still to be decided. | Approved | ADR-0002 |
| D-017 | No cross-device control in the MVP. Each runtime runs only its own jobs. | Approved | ADR-0002 |
| D-018 | The product owner has no desktop or laptop. Desktop app work is deferred until one is available to test on, and the desktop OS target is undecided. For the owner, persistent execution requires the optional VPS. D-007 and D-009 are unchanged as product direction. | Approved | ADR-0002 |
| D-019 | One pnpm monorepo with the layout, tooling and dependency rules in ADR-0003. The PWA is hosted on GitHub Pages. | Approved | [ADR-0003](decisions/ADR-0003-repository-layout-tooling-and-phase-1-gating.md) |
| D-020 | Phase 1 (tooling only) may start before the full Phase 0 specification set is accepted. Each later phase is gated on its specification. This deviates from the roadmap's Phase 0 exit condition. | Approved | ADR-0003 |
| D-021 | The README may be updated to match D-001. This lifts that item from the approval boundary below. | Approved | — |

**Status of the "Before Phase 1" open items:**

| Open item | Status |
|---|---|
| Single monorepo | Resolved: D-019 |
| Repository folder layout and document naming | Resolved: D-019 |
| Desktop operating systems and minimum versions | Deferred: D-018 |
| Mobile browsers and minimum iPadOS/iOS versions | Initial target Safari on iPadOS/iOS 17+, to be re-checked in Phase 0 (ADR-0002) |
| macOS as a supported runtime | Deferred with desktop work: D-018 |
| Desktop packaging, signing, update and distribution | Deferred: D-018 |
| First desktop target | Deferred: D-018 |
| PWA hosted locally, remotely or both | Resolved: GitHub Pages (D-019) |
| Boundary between browser UI, local desktop worker and remote worker | Resolved for the MVP: D-015, D-017 |
| Whether TypeScript is sufficient, and which desktop parts need Rust | Resolved for the engine: D-014, D-015. Rust is limited to the Tauri shell. |

## Decisions recorded at the start of Phase 0 documentation

Recorded 7 December 2026. The product owner asked for a Phase 0 documentation foundation and then delegated the open choices to the lead engineer's recommendation. Each decision below is reversible by a later entry.

| ID | Decision | Status | Record |
|---|---|---|---|
| D-022 | The cross-platform direction in D-001 to D-021 and ADR-0001 to ADR-0003 is the Phase 0 baseline. The roadmap's native Swift/SwiftUI plan stays superseded and deferred (D-011). Reason: no Mac or paid Apple build service is available (D-010), and reversing ADR-0001 would invalidate the approved decisions without a new constraint to justify it. | Approved (delegated) | ADR-0001 |
| D-023 | The Phase 0 document set and layout are those listed in `docs/README.md`: the roadmap's eight specifications plus `NEXUS-PLATFORM-CONSTRAINTS.md`, `NEXUS-CONNECTOR-SPEC.md`, `NEXUS-EXECUTION-SPEC.md` and `NEXUS-ROADMAP-TRACEABILITY.md`. Existing documents keep their names and locations (ADR-0003 §4). | Approved (delegated) | `docs/README.md` |
| D-024 | Every requirement in the roadmap must be traceable to *carried*, *modified*, *superseded* (with a reference), *deferred* or *open*. `NEXUS-ROADMAP-TRACEABILITY.md` is the record. The roadmap itself stays unchanged. | Approved (delegated) | `NEXUS-ROADMAP-TRACEABILITY.md` |
| D-025 | The MVP node list is Manual Trigger, HTTP Request, Condition, Transform/JSON and Save File. AI Generate is deferred until the NexusAI contract (roadmap Phase 7) is implemented and tested. This settles workspace review R1 and the ADR-0003 Phase 1 gate "PRD MVP node list confirmed". | Approved (delegated) | `NEXUS-PRD.md` §5 |
| D-026 | MVP per-runtime behaviour follows ADR-0002 §4. The PWA's HTTP Request reaches only services that permit browser requests (CORS), and the MVP adds **no proxy**. The PWA's Save File offers a download. The Node worker writes only into a configured folder. | Approved (delegated) | `NEXUS-PRD.md` §5 |
| D-027 | The MVP excludes: NexusAI and AI nodes; the connector framework beyond the HTTP Request node; MCP; VPS deployment; the desktop app; sync between devices; scheduled and webhook triggers; native Apple integrations; iCloud calendar and contacts access. These are deferred, not rejected. | Approved (delegated) | `NEXUS-PRD.md` §7 |
| D-028 | "Apple-first" means an iPad- and iPhone-first experience delivered through Safari. Native Apple integrations (Shortcuts, App Intents, EventKit, Contacts, Keychain, CloudKit) are deferred with the native app. MCP remains an interoperability capability, client first (D-012). | Approved (delegated) | `NEXUS-PRD.md` §2 |
| D-029 | iCloud calendar and contacts are a **candidate** post-MVP integration through CalDAV/CardDAV with an app-specific password. Only a runtime outside the browser could do this, because of CORS. It is not committed scope and needs its own connector specification. | Approved (delegated) as a deferred candidate | `NEXUS-PRD.md` §8 |
| D-030 | Status corrections from consistency review X-10: D-004, D-005 (React) and D-008 are "Proposed / requires specification", not "Approved". | Approved (delegated) | This log |
| D-031 | D-020 stays in force: Phase 1 (tooling only) may begin before the full specification set is accepted, once the ADR-0003 gates are met. No Phase 1 work starts during this documentation task. | Approved (delegated) | ADR-0003 §5 |
| D-032 | Documentation changes may be committed and pushed to the session branch for review. Merging into `main` stays with the product owner. Application code, dependencies and scaffolding remain unauthorized. | Approved by the product owner | Approval boundary below |
| D-033 | The product owner considered replacing the browser app with a native app and chose to **keep the browser-based PWA** (D-003 unchanged). Options compared: React Native with Expo (keeps the single TypeScript engine; cloud builds without a Mac) and native Swift in Swift Playgrounds (most native; needs a second engine). Both can be tried free inside Expo Go or Swift Playgrounds, but a standalone installed app needs the Apple Developer Program (US$99/year), which conflicts with D-034. If a native app is revisited, Expo is the recommended starting point unless Shortcuts, widgets or App Intents become the main reason, in which case Swift. | Approved by the product owner | This log |
| D-034 | **The MVP must be buildable, hostable and usable at no cost**: GitHub Pages hosting (requires the repository to stay public), Safari installation, GitHub Actions CI, and Codespaces within its free monthly allowance. Paid items are optional and post-MVP: a VPS (needed for 24/7, scheduled and webhook execution), AI provider usage, paid third-party APIs and a custom domain. Adding any paid dependency to the MVP needs the product owner's approval. | Approved by the product owner | `NEXUS-PRD.md` §4 |
| D-035 | The product owner approved `NEXUS-PRD.md` and `NEXUS-PLATFORM-CONSTRAINTS.md` as written. The PRD's five-node MVP list now meets the ADR-0003 Phase 1 gate "PRD MVP node list confirmed". | Approved by the product owner, 8 December 2026 | Both documents' approval tables |
| D-036 | The product owner approved a small standalone test page for proofs P-1 to P-3 (platform constraints §6). It is a throwaway diagnostic, not application code: it is not part of the monorepo, ships no dependencies, and doesn't start Phase 1. Results count only when run from the installed home-screen app on the real hosting origin; a preview elsewhere is for trying it out. | Approved by the product owner, 8 December 2026 | Platform constraints §6 |
| D-037 | The product owner asked for the open pull requests to be merged into `main`: PR #1 is closed as superseded (PR #2 contains all its commits), PR #2 is merged, then the session branch is merged. | Approved by the product owner, 8 December 2026 | — |
| D-038 | Save File in the PWA keeps the **download** (D-026 unchanged). In the home-screen app the downloaded file opens, and the user taps to save it to Files; the product owner confirmed this works. The share sheet also saves the file (proof P-3) and may be offered as an alternative; the workflow specification decides. PRD §5.3 needs no change. | Approved by the product owner, 8 December 2026 | Platform constraints §6.1; `NEXUS-ARCHITECTURE.md` §10 |
| D-039 | Architecture proofs 1 (engine runs in browser and Node with no platform APIs in shared packages), 5 (the workflow format can express branching, errors, ports and versioned nodes) and 6 (shared fixtures give the same results in browser and Node) do **not** gate Phase 0. They become early acceptance tests: proof 1 and 6 in Phases 1–3 as the engine and `packages/testing` are built, proof 5 in Phase 2 for the workflow format, with the visual builder confirmed in increment 2. | Approved by the product owner, 8 December 2026 | `NEXUS-ARCHITECTURE.md` §12 |
| D-040 | The product owner approved `NEXUS-ENGINEERING-RULES.md` and `NEXUS-ARCHITECTURE.md`. The revised cross-platform architecture becomes a reference document, superseded where `NEXUS-ARCHITECTURE.md` differs. | Approved by the product owner, 8 December 2026 | Both documents' approval tables |
| D-041 | The product owner approved `NEXUS-WORKFLOW-SPEC.md` and `NEXUS-CONNECTOR-SPEC.md`, including the read-only `{{ }}` template language and structured Condition rules (recorded as ADR-0004). The capability `network.outbound.browser` proposed in the architecture is named `network.outbound.cors`; architecture §5 is updated to match. | Approved by the product owner, 8 December 2026 | ADR-0004; both specs' approval tables |

**Deliberately left open** (not decided under the delegation, because they need evidence or a proof):

| Item | Assigned to |
|---|---|
| SQLite library for the Node worker, and the storage-adapter transaction contract | `NEXUS-DATABASE-SPEC.md`, with a proof |
| ~~Expression and data-reference language~~ | Resolved: ADR-0004 (D-041) |
| Whether PWA foreground execution must survive a reload in the MVP, given browser storage eviction | `NEXUS-EXECUTION-SPEC.md`, after `NEXUS-PLATFORM-CONSTRAINTS.md` |
| Credential policy for the PWA | `NEXUS-SECURITY-SPEC.md` |
| One-runner-per-device locking | `NEXUS-EXECUTION-SPEC.md` |

### Workspace review reconciliation items

| Item | Disposition |
|---|---|
| R1 Node scope | Resolved by D-025. |
| R2 Persistence order | Direction accepted (revised architecture §8 Phase 4; ADR-0003 gates Phase 4 on the database spec). Details open in `NEXUS-DATABASE-SPEC.md`. |
| R3 Native build environment | Superseded by ADR-0001; confirmed by D-022. Codespaces still cannot build signed Apple apps. |
| R4 Phase numbering vs MVP release | To be resolved by `NEXUS-IMPLEMENTATION-PLAN.md`, which replaces roadmap Parts I–II for sequencing (ADR-0001). MVP contents fixed by D-025 to D-027. |
| R5 AI node in the schema example | Accepted: the example is illustrative; unsupported nodes must fail validation. Detailed in `NEXUS-WORKFLOW-SPEC.md`. |
| R6 Specifications not written | Open until the document set in D-023 is approved. |

## Required follow-up records

Create individual Architecture Decision Records (ADRs) when a decision is finalized, especially for:
- Shared engine language and portability.
- Mobile PWA storage and persistence guarantees.
- Desktop runtime and worker lifecycle.
- Desktop platform and distribution strategy.
- Synchronization model.
- Runtime capability model.
- Workflow expression language.
- Job ownership and recovery semantics.

## Approval boundary

This decision log authorizes **Phase 0 specification work only**. D-032 later authorized committing and pushing documentation to the session branch. It does not authorize:
- Creating application source code.
- Installing dependencies.
- Creating the PWA or desktop app.
- Implementing the workflow engine.
- Creating a VPS or cloud infrastructure.
- Changing the existing README or roadmap.
- Committing or pushing repository changes.

Those actions require a separate explicit approval after the relevant specifications and acceptance criteria have been reviewed.
