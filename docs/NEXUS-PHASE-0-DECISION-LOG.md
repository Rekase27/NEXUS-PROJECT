# NEXUS Phase 0 Decision Log

**Project:** NEXUS — Personal Automation Operating System  
**Decision status:** Approved direction, 7 December 2026; amended by later records through D-045 (11 December 2026)  
**Scope:** Product identity and cross-platform architecture direction  
**Implementation status:** Documentation only. No application code or dependencies are authorized by this decision log.

> **Gate 0 reconciliation, 11 December 2026.** Later product-owner decisions made in Notion (Groups A–T, architecture readiness Sections A–N, the five technical contract directions and the BYOI cost choice) change several entries below. They are recorded as [D-042 to D-045](#decisions-recorded-at-gate-0-reconciliation). Historical entries are kept unchanged in substance; where a later decision replaces one, the entry carries a supersession note and the [supersession register](#supersession-register) lists the scope. Read the register before relying on D-013, D-016, D-017, D-018, D-025, D-027, D-034 or D-035.

## Decision-record conventions

- **Approved** means the product owner explicitly approved the direction in the 7 December 2026 conversation.
- **Proposed / requires specification** means the direction is approved at a high level, but detailed technical design and validation remain part of Phase 0.
- **Open** means the decision has not yet been made.
- **Approved by the product owner in Notion** (D-042 onward) means the owner approved the decision in the Notion Master Project Handover on the date given. The decision is valid from that approval; the entry here records it in GitHub and doesn't create it. Under D-042, a later approved product decision governs over an earlier entry or ADR in the same domain.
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
| D-013 | Where documents conflict, ADRs take precedence, then this log, then the architecture plan, then the roadmap. The roadmap's native-Swift sections and workspace review R3 are superseded. | Approved. **Superseded in part by D-042 (11 Dec 2026):** only the global precedence order. The cross-platform pivot and the roadmap supersession stand. | [ADR-0001](decisions/ADR-0001-cross-platform-pivot-supersession.md) |
| D-014 | One shared TypeScript engine implementation, free of platform-specific APIs. | Approved | [ADR-0002](decisions/ADR-0002-headless-node-worker-and-build-order.md) |
| D-015 | Persistent execution runs in a headless Node worker. A future desktop app runs it as a Tauri sidecar, and the optional VPS runs the same worker. The PWA runs the engine in the foreground only. | Approved; the desktop sidecar needs a proof before desktop work | ADR-0002 |
| D-016 | Build order: engine and Node worker, then PWA, then the optional VPS and the desktop app in an order still to be decided. | Approved. **Note (D-044):** not current release sequencing. Factual constraints stand; sequencing is replaced only through an approved `NEXUS-IMPLEMENTATION-PLAN.md`. | ADR-0002 |
| D-017 | No cross-device control in the MVP. Each runtime runs only its own jobs. | Approved. **Superseded in part by D-044 (11 Dec 2026):** only for basic runtime registration and assignment of *new* runs, staged after the single-runtime foundation. Transfer of an active run between runtimes stays excluded. | ADR-0002 |
| D-018 | The product owner has no desktop or laptop. Desktop app work is deferred until one is available to test on, and the desktop OS target is undecided. For the owner, persistent execution requires the optional VPS. D-007 and D-009 are unchanged as product direction. | Approved. **Superseded in part by D-044 (11 Dec 2026)** as a product-priority statement: macOS and Windows are first-class runtime targets, delivered in stages. The fact that the owner has no desktop to test on is kept; it limits development scheduling, not product scope. | ADR-0002 |
| D-019 | One pnpm monorepo with the layout, tooling and dependency rules in ADR-0003. The PWA is hosted on GitHub Pages. | Approved | [ADR-0003](decisions/ADR-0003-repository-layout-tooling-and-phase-1-gating.md) |
| D-020 | Phase 1 (tooling only) may start before the full Phase 0 specification set is accepted. Each later phase is gated on its specification. This deviates from the roadmap's Phase 0 exit condition. | Approved | ADR-0003 |
| D-021 | The README may be updated to match D-001. This lifts that item from the approval boundary below. | Approved | — |

**Status of the "Before Phase 1" open items:**

| Open item | Status |
|---|---|
| Single monorepo | Resolved: D-019 |
| Repository folder layout and document naming | Resolved: D-019 |
| Desktop operating systems and minimum versions | Deferred: D-018. *Since D-044: macOS and Windows are the first-class desktop targets, delivered in stages. Minimum versions, runtime capabilities and their proofs are still open.* |
| Mobile browsers and minimum iPadOS/iOS versions | Initial target Safari on iPadOS/iOS 17+, to be re-checked in Phase 0 (ADR-0002) |
| macOS as a supported runtime | Deferred with desktop work: D-018. *Resolved as direction by D-044: macOS is a first-class runtime target, delivered in stages. That is not a release date or a proven runtime capability; macOS capability research and proofs are open.* |
| Desktop packaging, signing, update and distribution | Deferred: D-018 |
| First desktop target | Deferred: D-018. *Since D-044: macOS and Windows, staged; no simultaneous release is promised. Which comes first is open (implementation plan), and Windows capability research and proofs are open.* |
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
| D-025 | The MVP node list is Manual Trigger, HTTP Request, Condition, Transform/JSON and Save File. AI Generate is deferred until the NexusAI contract (roadmap Phase 7) is implemented and tested. This settles workspace review R1 and the ADR-0003 Phase 1 gate "PRD MVP node list confirmed". | Approved (delegated). **Clarified by D-044 (11 Dec 2026):** the five nodes remain, and no sixth initial node is added. The core NEXUS AI Supervisor is a product service, not a workflow node. AI Generate and other AI workflow nodes stay staged. | `NEXUS-PRD.md` §5 |
| D-026 | MVP per-runtime behaviour follows ADR-0002 §4. The PWA's HTTP Request reaches only services that permit browser requests (CORS), and the MVP adds **no proxy**. The PWA's Save File offers a download. The Node worker writes only into a configured folder. | Approved (delegated) | `NEXUS-PRD.md` §5 |
| D-027 | The MVP excludes: NexusAI and AI nodes; the connector framework beyond the HTTP Request node; MCP; VPS deployment; the desktop app; sync between devices; scheduled and webhook triggers; native Apple integrations; iCloud calendar and contacts access. These are deferred, not rejected. | Approved (delegated). **Superseded in part by D-044 (11 Dec 2026)** for: the core AI Supervisor, scheduled triggers, macOS and Windows as targets, and basic registration and new-run assignment. Webhook triggers, the broad connector framework, broad sync, MCP, active-run transfer, advanced federation, a marketplace and native-only integrations stay staged or deferred. | `NEXUS-PRD.md` §7 |
| D-028 | "Apple-first" means an iPad- and iPhone-first experience delivered through Safari. Native Apple integrations (Shortcuts, App Intents, EventKit, Contacts, Keychain, CloudKit) are deferred with the native app. MCP remains an interoperability capability, client first (D-012). | Approved (delegated) | `NEXUS-PRD.md` §2 |
| D-029 | iCloud calendar and contacts are a **candidate** post-MVP integration through CalDAV/CardDAV with an app-specific password. Only a runtime outside the browser could do this, because of CORS. It is not committed scope and needs its own connector specification. | Approved (delegated) as a deferred candidate | `NEXUS-PRD.md` §8 |
| D-030 | Status corrections from consistency review X-10: D-004, D-005 (React) and D-008 are "Proposed / requires specification", not "Approved". | Approved (delegated) | This log |
| D-031 | D-020 stays in force: Phase 1 (tooling only) may begin before the full specification set is accepted, once the ADR-0003 gates are met. No Phase 1 work starts during this documentation task. | Approved (delegated) | ADR-0003 §5 |
| D-032 | Documentation changes may be committed and pushed to the session branch for review. Merging into `main` stays with the product owner. Application code, dependencies and scaffolding remain unauthorized. | Approved by the product owner | Approval boundary below |
| D-033 | The product owner considered replacing the browser app with a native app and chose to **keep the browser-based PWA** (D-003 unchanged). Options compared: React Native with Expo (keeps the single TypeScript engine; cloud builds without a Mac) and native Swift in Swift Playgrounds (most native; needs a second engine). Both can be tried free inside Expo Go or Swift Playgrounds, but a standalone installed app needs the Apple Developer Program (US$99/year), which conflicts with D-034. If a native app is revisited, Expo is the recommended starting point unless Shortcuts, widgets or App Intents become the main reason, in which case Swift. | Approved by the product owner | This log |
| D-034 | **The MVP must be buildable, hostable and usable at no cost**: GitHub Pages hosting (requires the repository to stay public), Safari installation, GitHub Actions CI, and Codespaces within its free monthly allowance. Paid items are optional and post-MVP: a VPS (needed for 24/7, scheduled and webhook execution), AI provider usage, paid third-party APIs and a custom domain. Adding any paid dependency to the MVP needs the product owner's approval. | Approved by the product owner. **Superseded by D-043 (11 Dec 2026):** the BYOI cost model replaces the zero-cost requirement. The facts it recorded (GitHub Pages needs a public repository; Codespaces allowance) are kept in the platform constraints. | `NEXUS-PRD.md` §4 |
| D-035 | The product owner approved `NEXUS-PRD.md` and `NEXUS-PLATFORM-CONSTRAINTS.md` as written. The PRD's five-node MVP list now meets the ADR-0003 Phase 1 gate "PRD MVP node list confirmed". | Approved by the product owner, 8 December 2026. **Historical (D-044):** approves the 8 December PRD v1.0 only. It doesn't approve any later PRD; Notion PRD v0.3 is Draft. | Both documents' approval tables |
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
| Whether PWA foreground execution must survive a reload in the MVP, given browser storage eviction. *Answered from approved sources (12 December 2026): a run is recoverable after a reload from its last checkpoint, with the user's approval; it doesn't keep running. See execution spec OQ-11; the proof is Gate 1.* | `NEXUS-EXECUTION-SPEC.md`, after `NEXUS-PLATFORM-CONSTRAINTS.md` |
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

## Decisions recorded at Gate 0 reconciliation

The product owner made these decisions in Notion on 10–11 December 2026 (Master Project Handover: Group T, the BYOI cost decision, Groups A–T and architecture readiness Sections A–N). The Handover's reconciliation map proposed recording them here as D-042 to D-045, and on 12 December 2026 the product owner explicitly confirmed D-042 to D-045 as **approved decision records** (recorded in the Notion Master Project Handover). Each keeps its original source and date below.

**Approving a decision is not approving its implementation.** None of these records approves implementation, dependencies, purchases, providers, security mechanisms, numeric limits, commits, merges or releases; each of those needs its own approval.

| ID | Decision | Status | Source |
|---|---|---|---|
| D-042 | **Domain-based document authority.** Each source is authoritative for its own domain: (1) the product owner's current explicit instruction and later approved decisions; (2) the Notion Master Project Handover for product direction and cross-agent context; (3) the Notion PRD for product requirements and release scope; (4) the Notion Execution Specification for approved execution behaviour; (5) GitHub architecture and technical specifications for the reconciled technical design, which must satisfy (1)–(4); (6) GitHub ADRs, only for the explicit technical decisions within their stated scope; (7) source code, which records implemented behaviour and never silently changes a requirement. An older ADR never overrides a later product decision. Review documents are evidence, not decisions. If sources conflict across domains, a technical design can't meet a product requirement, or a decision is ambiguous, stop and ask the product owner. Supersedes only the global precedence order of D-013 and ADR-0001. | Approved by the product owner in Notion, 11 December 2026 (Group T, T7 A). Record confirmed by the product owner, 12 December 2026. | Handover Group T; reconciliation map §1 |
| D-043 | **BYOI (bring your own infrastructure) cost model.** NEXUS-hosted execution or credits are not required by default. Users supply their own AI provider access, APIs, services and optional infrastructure, and third-party charges may apply. A supported AI provider is required for full NEXUS activation; consumer AI chat subscriptions don't necessarily include API access. NEXUS discloses the provider, model and usage it will use, never switches provider or model silently, never falls back to a provider the user hasn't approved, never causes unexpected charges, and enforces user limits where the provider offers reliable controls. NEXUS pricing is undecided. Supersedes D-034. Authorizes no purchase, subscription, API spend, account, provider connection or pricing decision. | Approved by the product owner in Notion, 11 December 2026 (user choice B). Record confirmed by the product owner, 12 December 2026. | Handover, Gate 0 BYOI cost resolution |
| D-044 | **Reconciled product and first-release direction.** NEXUS is a Personal Automation Operating System: Apple-first, not Apple-only, local-first, with BYOI (D-043). Platform priority is iOS/iPadOS (PWA first, until a native App Store path is feasible), macOS and Windows as first-class runtime targets delivered in stages, optional user-owned server or cloud runtimes, and Android future-compatible; no simultaneous launch and no identical behaviour across platforms are promised. The five initial workflow nodes remain (D-025). The core NEXUS AI Supervisor is a product service, not a workflow node: it diagnoses and proposes, deterministic policy authorizes, the engine executes. Manual and scheduled triggers are in the first-release direction; scheduled execution needs an eligible persistent runtime and is never promised from the PWA in the background. Basic runtime registration and assignment of new runs to explicitly enabled, eligible runtimes come after the single-runtime foundation is reliable. Stays staged or deferred: active-run transfer, automatic coordinator failover, advanced federation, broad sync, webhook triggers, a community marketplace, a general credential vault, and a broad AI-node and agent ecosystem. Proposes no release dates or platform order. | Approved by the product owner in Notion, 10–11 December 2026 (Groups A–T; Sections A–N; five technical contract directions). Record confirmed by the product owner, 12 December 2026. | Handover Groups A–T, Sections A–N; Notion PRD v0.3 (Draft) |
| D-045 | **Full-featured mock/preview boundary.** A smaller, genuinely functional core ships with a broader preview of the intended product. The preview uses synthetic, isolated data and labels every capability Available, Simulated, Planned, Unavailable or Platform-limited. It never collects real credentials, causes external side effects or implies that inactive capabilities (integrations, execution, AI actions, sync, notifications, security guarantees, background behaviour) work. It is a demonstration and planning surface, not functional, reliability or security acceptance evidence. | Approved by the product owner in Notion, 11 December 2026 (Group T, T1 A as amended). Record confirmed by the product owner, 12 December 2026. | Handover Group T |

### Supersession register

Historical entries stay in this log. This register says how far each later decision reaches.

| Earlier record | Superseded by | Scope of supersession | What stays in force |
|---|---|---|---|
| D-013 / ADR-0001 precedence clause | D-042 | The global "ADRs first" precedence order only | The cross-platform pivot; supersession of the roadmap's native-Swift sections and of review R3 |
| D-016 | D-044 | Not to be read as current release sequencing | Engine-first build direction as history; sequencing changes only through an approved implementation plan |
| D-017 / ADR-0002 §3 | D-044 | Basic runtime registration and assignment of new runs, staged after the single-runtime foundation | No transfer of an active run between runtimes; one owner and one journal per run |
| D-018 / ADR-0002 | D-044 | Desktop as a product priority: macOS and Windows are first-class, staged targets | The owner has no desktop to test on; this constrains development scheduling |
| D-025 | D-044 (clarification) | None: the five-node list stands | Five initial nodes; no sixth node; the AI Supervisor is not a node; AI Generate stays staged |
| D-027 | D-044 | Exclusions of the core AI Supervisor, scheduled triggers, macOS/Windows targets, and basic registration/new-run assignment | Webhook triggers, broad connector framework, MCP, broad sync, active-run transfer, advanced federation, marketplace, native-only integrations stay staged or deferred |
| D-034 | D-043 | Fully: the zero-cost MVP requirement | Factual platform constraints (GitHub Pages needs a public repository; Codespaces allowance) |
| D-035 | D-044 | None: it is the historical approval of PRD v1.0 (8 December) | PRD v1.0 is the historical baseline; it doesn't approve Notion PRD v0.3, which is Draft |
| ADR-0003 §5 Phase 1 exception (D-020, D-031) | D-044 with the Gate 0 / Gate 1 sequence | Must not be read as authorization to implement | Repository layout and tooling decisions |

### Gate status

| Gate | Meaning | Status, 11 December 2026 |
|---|---|---|
| Gate 0 | The specifications are reconciled, coherent and testable | **In progress, not passed** |
| Gate 1 | Feasibility evidence for the mechanisms the specifications depend on | **Not passed** |

Implementation is 0%. No mechanism listed under [open technical decisions](#open-technical-decisions-gate-0-reconciliation) is selected or proven.

### Open technical decisions (Gate 0 reconciliation)

These stay unresolved, unselected and unimplemented. Each needs engineering evidence and a separate product-owner approval.

- macOS and Windows runtime capability research and proofs. The platform constraints don't cover them yet, and the connector spec's runtime list (§5) and the architecture's capability table (§5) still describe only the Node worker and the PWA.
- Runtime identity and capability schema implementation.
- Cryptographic algorithms; pairing, authentication and runtime identity protocols; key storage, rotation, recovery and lifecycle.
- Coordinator lease, fencing, election, quorum and split-brain prevention.
- Database schema, SQLite library selection and final configuration (whether `better-sqlite3` passes its compatibility and crash-recovery tests), and crash-durability proofs for SQLite and IndexedDB.
- How AI-provider authentication can work securely from the iOS/iPadOS PWA alone (an open feasibility blocker, Execution Spec EX-16).
- Connector sandbox and OS-level network and filesystem enforcement.
- Scheduler implementation, schedule representation (dedicated node, trigger configuration or durable registration) and its numeric thresholds.
- Numeric quotas and limits, including missed-occurrence catch-up bounds, queue expiry and the retry-setting range.
- Backup encryption, key recovery and synchronization implementation.
- Deployment topology.
- Any new dependency, provider or paid infrastructure.
- Release order and dates per platform.

## Decisions recorded on 12 December 2026

| ID | Decision | Status | Source |
|---|---|---|---|
| D-046 | **Run-state model: eleven states.** The EX-02 states `on_hold`, `recovering` and `awaiting_approval` (approved in Notion on 8 December 2026) are kept alongside `queued`, `starting`, `running`, `succeeded`, `failed`, `cancelled`, `interrupted` and `needs_attention` (T2, 10 December 2026). `waiting` is not part of the first release (Notion Master Project Handover, "Execution Specification v0.2 review — six decisions approved (11 December 2026)", decision 1, which also adopts the eleven-state model). The EX-02 transition direction applies. This resolves the gap between EX-02 and T2, which the Handover recorded without reconciling. It doesn't approve guards, schemas or implementation. | Approved by the product owner, 12 December 2026 (in the Claude Code session; to be mirrored in the Notion Handover) | Execution spec §6 (OQ-1) |
| D-047 | **Preference order between eligible runtimes.** Eligibility is checked first; then workflow-specific preference overrides the workspace preference, and the workspace preference overrides the default fallback. Fallback for a new run never moves or restarts an active run. | Approved by the product owner in Notion, 11 December 2026 (architecture readiness Section E, approved in full); recorded here 12 December 2026 | Architecture §15.2 |
| D-048 | **Gate 0 passed.** The product owner approved the execution, database and security specs, the threat model, the testing standards, the implementation plan and the traceability table; the deferrals in Gate 0 review §4; and PRD v0.3. Inside each approved document, items labelled Proposed or Open keep that label until separately decided. Gate 0 approval authorizes Gate 1 proofs only as each is approved; it doesn't authorize product implementation (T8; T10). | Approved by the product owner, 12 December 2026 | [Gate 0 review](NEXUS-GATE-0-REVIEW.md) |
| D-049 | **OQ-S1: no workflow credentials in the first release.** No workflow node accepts or uses credentials (API keys, tokens or passwords for services a workflow calls). HTTP Request calls only services that need none. AI-provider authentication stays the separate, narrow EX-16 scope. | Approved by the product owner, 12 December 2026 | Security spec §6.3 |
| D-050 | **OQ-S7: the PWA gets its own origin through a free GitHub organization** dedicated to NEXUS, served at `<organization>.github.io`, before any real data is stored in the PWA. The product owner creates the organization. **Name chosen by the owner, 14 December 2026: "NEXUS CONDUCTOR".** **Created by the owner, 14 December 2026, as `nexus-conductor`** (owner's report; this session can't read organization pages). The PWA's future origin is `nexus-conductor.github.io`. Moving the PWA there waits until it stores real data. Supersedes the `rekase27.github.io` address in ADR-0003 §3 for the PWA. | Approved by the product owner, 12 December 2026; organization `nexus-conductor` created 14 December 2026 | Security spec §10.1; ADR-0003 §3 |
| D-051 | **Gate 1 proof G1-1 (SQLite) may start,** testing Node's built-in `node:sqlite` first, with no new dependency. `better-sqlite3` may be added as a development dependency inside `proofs/` only if a comparison is needed. Proof code lives in `proofs/`, is not shipped and is not product code. | Approved by the product owner, 12 December 2026 | Implementation plan §4; database spec DB-P1 |
| D-052 | **Gate 1 proofs G1-2 (IndexedDB, DB-P2) and G1-8 (iOS/PWA lifecycle) may run:** a standalone test page in `proofs/g1-pwa/` with synthetic data only, published on GitHub Pages like the earlier proof page (D-036), and an automated subset in a browser engine. Results count only from the home-screen app on the owner's iPad and iPhone. | Approved by the product owner, 12 December 2026 | Implementation plan §4.2 |
| D-053 | **OQ-T1: browser test tools approved** as development dependencies: Vitest's browser mode and Playwright. They are installed when repository tooling is set up (Phase 1, with the dependency list of OQ-P2), or inside `proofs/` for a proof. A browser engine doesn't replace the device checks (testing standards §8.1). | Approved by the product owner, 12 December 2026 | Testing standards §7, §13 |
| D-054 | **OQ-P1: Gate 1 engine proofs use a throwaway proof engine.** G1-3 (engine conformance across runtimes), G1-4 (fault injection at every checkpoint) and G1-12 (retry and reconciliation) run against a minimal engine in `proofs/`, which is not product code and is not carried into the product. The same checks are repeated as Phase 3 and 4 acceptance tests on the real engine. | Approved by the product owner, 12 December 2026 | Implementation plan §10 |
| D-055 | **A run whose runtime is lost while `starting` becomes `interrupted`** (OQ-2, proof finding F1). It then follows the normal recovery: inspection, a plan, the user's approval, and a new Execution Attempt under the same Run ID. It is never restarted automatically. | Approved by the product owner, 13 December 2026 | Execution spec §6.3 |
| D-056 | **The Node worker's ownership mechanism (EX-07 C) is the one proved in G1-5.** It has four parts:<br>(1) A process lock: an exclusive lock on a lock file, held for the life of the process and released by the operating system when the process ends. A simultaneous-start refusal is retried briefly. The lock handle is held by the process, never left to garbage collection.<br>(2) A durable owner generation, incremented on each acquisition and stored with the run journal.<br>(3) Every journal write checks the generation in the same transaction.<br>(4) The owner is checked again right before any side effect is dispatched.<br>Writes and dispatches by a stale owner are rejected and recorded. The retry window and exact schema stay Open (database spec). The macOS and Windows runs of the proof are still required before those platforms ship (OQ-T2). This doesn't cover the PWA guard (EX-06) or coordinator authority across runtimes (Gate 4). | Approved by the product owner, 13 December 2026 | Execution spec §9; proof G1-5 |
| D-057 | **`better-sqlite3` is adopted as the Node worker's SQLite library (EX-05).** Its proofs passed (G1-1 / DB-P1):<br>• every EX-05 check, on Linux, and on GitHub-hosted macOS (arm64) and Windows (x64) machines;<br>• on Node 24 and 22.<br>Conditions:<br>(1) It is installed without install scripts, using the prebuilt binary for each platform, or bundled with the app. The product never compiles it on the user's machine.<br>(2) One worker writes to a store (D-056).<br>Still Open:<br>• SQLite settings: journal mode, synchronous level (FULL is Proposed by the proof), timeouts (E4);<br>• the version pin;<br>• the data location (OQ-D3).<br>Still required before macOS and Windows ship: power-loss tests and runs on real hardware (OQ-T2).<br>This adopts the library for Phase 4. Adding it to product code follows the normal implementation approval (engineering rules §3). `node:sqlite` is not selected. | Approved by the product owner, 13 December 2026 | Database spec §6.2; proof G1-1 |
| D-058 | **EX-16 work starts: proof G1-9 (AI-provider sign-in), beginning with the PWA blocker.** It runs in `proofs/g1-9-ai-auth/` with:<br>• a fake provider and fake keys only, with no real account, credential, network call or dependency;<br>• a test page published on GitHub Pages for the iPad and iPhone runs, like D-052.<br>It gathers evidence for the security design review (security spec §6.2) and decides nothing. A test against a real provider needs separate approval, with the owner present (testing standards §6). The credential mechanism, the supported providers and the PWA option stay Open. | Approved by the product owner, 13 December 2026 ("Start EX-16") | Security spec §6.2; implementation plan G1-9 |
| D-059 | **OQ-S12: the PWA signs in to the AI provider with OpenRouter's browser sign-in, and keeps the key in memory only** (option A in proof G1-9).<br>**How:**<br>• Sign-in is OAuth with PKCE in a separate window.<br>• A dedicated credential worker holds the key in its own memory and attaches it only to the provider's fixed address.<br>• The page, the AI context and workflow nodes can send prompts through it but never read the key.<br>• Nothing is written to browser storage, so the user signs in again after the app closes.<br>• The app asks for a short expiry and a spending limit. On sign-out it forgets the key (amended by D-061: it can't revoke it).<br>• OpenRouter usage is billed to the user's own OpenRouter credits, disclosed under BYOI (D-043).<br>**Not changed:** the browser-secret rule (engineering rules §8.5).<br>**Still Open:**<br>• the default expiry and limit;<br>• the content security policy;<br>• other providers for the PWA;<br>• desktop and server credential storage.<br>**Conditions:** a real-provider test must confirm browser (CORS) support and key revocation (G1-9 F2, F6) before implementation. That test needs separate approval, with the owner present. Implementation follows the normal approval. | Approved by the product owner, 13 December 2026 ("go with OpenRouter sign-in, memory only") | Security spec §6.2; proof G1-9 |
| D-060 | **The real-provider test for D-059 may be built and run:** a page in `proofs/g1-9-openrouter/`, published on GitHub Pages. It runs only when the owner signs in with their own OpenRouter account on their device:<br>• it asks for a US$1 limit and a 1-hour expiry;<br>• it sends one tiny prompt to the cheapest model, or a free one;<br>• the key is held in memory only and never reported.<br>Any cost is the owner's own OpenRouter usage. | Approved by the product owner, 13 December 2026 ("build the real OpenRouter test page") | D-059; proof G1-9 |
| D-061 | **Signing out of AI in the PWA forgets the key; it can't revoke it** (amends D-059). An OpenRouter sign-in key can't revoke itself, because only a management key can delete or disable keys (proof G1-9, `proofs/g1-9-openrouter`). So sign-out:<br>• drops the key from the credential worker's memory;<br>• shows the user a link to delete the key on openrouter.ai.<br>The key is also bounded by the spending limit and expiry the app asks for at sign-in. The default values stay Open; the proof used US$1 and 1 hour. The real-provider test passed on the iPad on 13 December 2026, which meets D-059's condition. | Approved by the product owner, 13 December 2026 (option 1) | D-059; proof G1-9 |
| D-062 | **Proof G1-13 starts on the Node worker:** duplicate-safe scheduling, and update interruption and recovery. It runs in `proofs/g1-13-scheduling/` with synthetic data only, no network and no new dependency. It tests a candidate for the approved scheduling direction (workflow spec §13.1) and reuses the ownership mechanism (D-056).<br>It gathers evidence and decides nothing. The scheduler, schedule syntax, storage, daylight-saving behaviour, lateness grace, catch-up and expiry rules, and every number stay Open.<br>Priority fallback, the third part of G1-13, needs several registered runtimes (G1-6) and the Gate 4 coordinator design, so it is not started. | Approved by the product owner, 13 December 2026 ("start G1-13") | Workflow spec §13.1; execution spec §11; implementation plan G1-13 |
| D-063 | **Design work for G1-6 (device sign-in and pairing) starts with an options paper**, [`NEXUS-DEVICE-TRUST-OPTIONS.md`](NEXUS-DEVICE-TRUST-OPTIONS.md) (Draft). It puts four choices to the owner:<br>1. where the list of trusted devices lives;<br>2. how a new device is approved;<br>3. recovery when every device is lost;<br>4. how the iPad and iPhone app keeps its device key, where the approved rules pull against each other.<br>It decides nothing. The protocol, algorithms, transport and every number stay Open (OQ-S2, OQ-S8) until the owner chooses, a proof is run and a security review is done. | Approved by the product owner, 13 December 2026 ("start the device sign-in design options") | Security spec §7; implementation plan G1-6 |
| D-064 | **Device sign-in and pairing directions (OQ-S2, in part): the owner chose all four recommendations** in the G1-6 options paper ([`NEXUS-DEVICE-TRUST-OPTIONS.md`](NEXUS-DEVICE-TRUST-OPTIONS.md)):<br>**1A.** Every device keeps a copy of one shared, signed list of trusted devices. A change counts only if a device already on the list signs it. There is no NEXUS server or home device.<br>**2A.** A new device is approved by scanning its QR code on a trusted device, then confirming that the same words appear on both screens. A device with no screen shows a code to type in, followed by the same word check.<br>**3A.** A recovery code is made at setup. It can add one device when every device is lost, and is then replaced.<br>**4A.** The iPad and iPhone app keeps its device key as a passkey, unlocked with Face ID. **The owner accepts that Apple may sync the passkey across their own Apple devices through iCloud Keychain.** This amends the Group D rule "each device keeps its own private key" for the PWA only: NEXUS itself still never copies a private key. The browser-secret rule (engineering rules §8.5) is unchanged.<br>**Conditions:** 4A holds only if the G1-6 proof shows passkeys work in the home-screen app on the owner's iPad and iPhone. Real use waits for the PWA's own origin (D-050).<br>**Still Open:** the protocol detail, algorithms, transport, the time limits (code expiry, how stale a list may be), and the paper's accompanying rules, which are Proposed until the proof and the security review (Level 3 approval). <br>**Condition met, 14 December 2026:** the passkey worked in the home-screen app on the iPad (Face ID, survived a reopen, only a public key in browser storage), and Apple synced it to the iPhone (proof G1-6). | Approved by the product owner, 14 December 2026 ("take all four recommendation") | Options paper; security spec §7; proof G1-6 |
| D-065 | **Proofs G1-10 (data placement) and the priority-fallback part of G1-13 start,** now that G1-6 has passed. Both run in `proofs/` with synthetic data only, no network and no new dependency, and decide nothing.<br>• **G1-10** tests a candidate that stops copies of the data folder from moving ownership or rerunning work. The copies tested are those made by sync tools, restored backups and moves. It also checks that credentials and device-trust material stay out of the data folder and exports (database spec §11).<br>• **Priority fallback** tests the approved selection order (eligibility before preference; D-047) with simulated runtimes. The coordinator mechanism stays Open (Gate 4).<br>The data location, backup, sync and coordinator designs, and every number, stay Open. | Approved by the product owner, 14 December 2026 ("continue", after being told both could start) | Database spec §11; architecture §15.2; implementation plan G1-10, G1-13 |
| D-066 | **The rest of Gate 1 that needs no hardware and no owner-only access starts:** a fix for the rare G1-5 startup gap; proof **G1-11** (retention, export, deletion, backup and restore preview); and the desktop and server part of **G1-9** (AI-key storage on macOS, Windows and a Linux server, on GitHub-hosted machines with fake keys). All three run in `proofs/` with synthetic data, no new dependency and no real credential, and decide nothing.<br>Backup encryption and key recovery stay Open and untested (OQ-D10), so backup itself stays blocked. Every format, number and deletion mechanic stays Open (OQ-D8). The owner-only items (the GitHub organization, repository security settings) and the device runs (multi-day iPad checks, real Mac and PC) stay with the owner. | Approved by the product owner, 14 December 2026 ("all of it", in reply to the list of remaining Gate 1 items) | Database spec §10 to §11; security spec §7; implementation plan G1-5, G1-9, G1-11 |
| D-067 | **Design work for backup encryption and key recovery (OQ-D10) starts with an options paper,** [`NEXUS-BACKUP-ENCRYPTION-OPTIONS.md`](NEXUS-BACKUP-ENCRYPTION-OPTIONS.md) (Draft). It puts three choices to the owner:<br>1. how a backup is locked;<br>2. who can open it;<br>3. whether the backup code is separate from the device recovery code (D-064).<br>It decides nothing. Algorithms, formats, destinations and every number stay Open, and backup stays blocked until the owner chooses and a proof and security review follow. | Requested by the product owner, 14 December 2026 ("yes draft the backup encryption options paper") | Database spec §11.2; security spec §11.1; Handover Section J; EX-02 T61 to T64 |
| D-068 | **Backup encryption and key recovery directions (OQ-D10, in part): the owner chose 1A, 2A and 3A** in the options paper ([`NEXUS-BACKUP-ENCRYPTION-OPTIONS.md`](NEXUS-BACKUP-ENCRYPTION-OPTIONS.md)):<br>**1A.** A backup is locked with a public key that every device keeps; only the user's backup code opens it. Devices can make backups without holding a secret.<br>**2A.** Only the backup code opens a backup. No device keeps it, so losing the code means losing the backups.<br>**3A.** The backup code is separate from the device recovery code (D-064); both are shown together in one recovery kit.<br>The detailed rules stay Proposed. Algorithms, the code format, destinations, schedule, retention and every number stay Open until a proof and a security review. The proof starts now. | Approved by the product owner, 14 December 2026 ("use the first one and most compatible and safest"; the first option in each choice is the recommended one) | Database spec §11.2; security spec §11.1; implementation plan G1-11 |
| D-069 | **Preferred device, and what happens when it fails mid-run.** The owner's answer to the preferred-device question: **the first device in the user's order, then the others.** If the first device has an error during a run, the next eligible device in that order diagnoses whether it is safe to continue there. It continues only if it is safe, and otherwise pauses and asks the user, as the Handover's Approved runtime rules say (execution ownership and recovery, decisions 1 to 5):<br>1. one authoritative owner;<br>2. inspect and reconcile before moving a run, never on a timeout alone;<br>3. resume from a verified checkpoint, verifying external actions;<br>4. verify uncertain outcomes, or pause and ask;<br>5. if the first device may still be running, or ownership can't be proven, pause.<br>New runs fall back as before (D-047; G1-13 part 3). Moving an active run stays a staged capability, not a first-release promise (Handover); the mechanism stays Open (Gate 4). The diagnosis steps are Proposed and are being proved now. | Approved by the product owner, 15 December 2026 ("use the first one and if theres an error for the first device diagnose on second device to see wether it is safe to continue on the second device or not, if its safe then continue as stated in the run time network system on the hand over") | Architecture §15; Handover, runtime network and execution ownership; implementation plan G1-13 |
| D-070 | **The Gate 1 completion report is drafted** ([`NEXUS-GATE-1-REPORT.md`](NEXUS-GATE-1-REPORT.md), Draft) before the multi-day iPad and iPhone check finishes. It recommends a **Conditional Pass**: the iPad and iPhone multi-day and screen-locked checks and the iPad backup-encryption run must close before real user data; G1-7 and the coordinator items pass to later gates. It decides nothing: Gate 1 passes only when the owner approves the report. | Requested by the product owner, 15 December 2026 ("Yes write", in answer to whether the report could be written now with the 2 to 3 day check marked pending) | Implementation plan §4, §8; engineering rules §11 |
| D-071 | **Gate 1 passed as a Conditional Pass** ([`NEXUS-GATE-1-REPORT.md`](NEXUS-GATE-1-REPORT.md)). **Conditions before real user data:**<br>1. the iPad and iPhone keep their saved data after 2 to 3 days without use and after a restart (G1-2);<br>2. run recovery with the screen locked for about 5 minutes (G1-8);<br>3. the backup-encryption run on the iPad, then a security review of the design (G1-11).<br>**Passed to later gates:** G1-7 on a real Mac and PC before any desktop app ships; stale-coordinator rejection and moving an active run (Gate 4); the designs still Open. Each mechanism tested stays a candidate (Proposed) until its design review. Starting Gate 2 needs its own approval (engineering rules §3). | Approved by the product owner, 16 December 2026 ("Yes approve", in answer to whether they approve Gate 1 as a Conditional Pass with the three checks to finish before real data) | Gate 1 report; implementation plan §4, §8 |
| D-072 | **Gate 2 planning starts with a plan for approval,** [`NEXUS-GATE-2-PLAN.md`](NEXUS-GATE-2-PLAN.md) (Draft). It sets out the five phases, what each needs decided first, and a proposed Phase 1 dependency list (OQ-P2). Finding: TypeScript 6.0 is proposed, not 7.0, because `typescript-eslint` doesn't yet support 7. It decides nothing. No phase starts, and no dependency is added, until the owner approves. | Requested by the product owner, 17 December 2026 ("start the Gate 2 plan") | Implementation plan §5, §10 (OQ-P2); ADR-0003; engineering rules §3, §11 |
| D-073 | **Gate 2 plan approved, and Phase 1 starts** with the proposed dependency list (OQ-P2: Node 24 and 22, pnpm 12, TypeScript 6.0, Vitest 5, ESLint 10, typescript-eslint 8, Prettier 3, `@types/node` 24). The owner also decided four later-phase questions ([`NEXUS-GATE-2-PLAN.md`](NEXUS-GATE-2-PLAN.md) §4.3):<br>**OQ-5:** a `maxAttempts` above 3 is rejected at validation, with an error diagnosed following the Handover's failure architecture: a structured fingerprint, a plain explanation, a cause category, complete without AI.<br>**Storage full (OQ-D7, in part):** stop consequential work safely, then prompt the user to move or back up data to local storage, a cloud service in their own account (iCloud Drive, Google) or their own server, following Group G.<br>**Retention (OQ-D8, in part):** set by the user per category; by default nothing is deleted automatically; reconciliation records are always kept.<br>**Export format:** as recommended: versioned JSON with a manifest and checksums; major versions refuse, minor versions warn.<br>The Phase 3 questions (OQ-4, OQ-6, OQ-9, OQ-T1) were reviewed back to the owner (§4.4), not decided. | Approved by the product owner, 17 December 2026 ("Approve, phase 2 should reject and the problem or error is diagnosed with the following the architecture in the handover file, phase 3 please check and review back for the decision, phase 4 when storage is full please prompt to local storage or cloud services from the provider that the user choose, google cloud or iCloud, how long the data is kept is up to the user because it is backed into a local storage or a cloud, or even their own vps the export format version do whatever is reccomended") | Gate 2 plan; execution spec OQ-5; database spec OQ-D7, OQ-D8; Handover EX-01, EX-02, EX-13, Group G |
| D-074 | **Gate 2 Phase 1 (repository foundation) is built** ([`NEXUS-GATE-2-PHASE-1-REPORT.md`](NEXUS-GATE-2-PHASE-1-REPORT.md)). The pnpm workspace, strict TypeScript, Vitest, ESLint and Prettier are in place, with the five empty packages and `apps/worker`. Package boundaries are enforced by lint and by type-checking, and tested. CI runs on every pull request. Every acceptance criterion passed on Linux, Node 24 and 22. Disclosed: Vite comes as Vitest's required peer. No workflow, execution or storage logic. | Built under D-073, 17 December 2026; the report is for the owner's review | Implementation plan §5; ADR-0003 |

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

This decision log authorizes **Phase 0 specification work only**. Two items in the list below were later changed: D-021 allowed the README to be updated, and D-032 allowed documentation to be committed and pushed to a review branch. Commits, pushes, merges and releases still each need the product owner's explicit approval (engineering rules §3). It does not authorize:
- Creating application source code.
- Installing dependencies.
- Creating the PWA or desktop app.
- Implementing the workflow engine.
- Creating a VPS or cloud infrastructure.
- Changing the existing README or roadmap.
- Committing or pushing repository changes.

Those actions require a separate explicit approval after the relevant specifications and acceptance criteria have been reviewed.
