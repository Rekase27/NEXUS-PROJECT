# NEXUS — Complete Development & Integration Roadmap

**Status:** Proposed master development guide  
**Scope:** From initial specification through full platform development, integrations, and production release  
**Architecture:** Local-first, Apple-first, multi-runtime, VPS-optional

---

## 1. Product vision

NEXUS is a personal automation platform that combines:

- The ease of use associated with Zapier.
- The visual workflow experience associated with Make.
- The extensibility and architectural flexibility associated with n8n.
- An Apple-first experience, with iPad as the primary control center and iPhone as a companion.
- Local-first operation, with optional VPS-based remote execution.
- Provider-independent AI through a unified AI gateway.
- Extensible integrations through APIs, native Apple frameworks, and MCP.

The guiding principle is:

> Build a reliable foundation first, then progressively unlock the full capabilities of NEXUS without creating unnecessary technical debt.

NEXUS must remain useful without a VPS. A VPS adds persistent remote execution and services; it must not be required for core local functionality.

## 2. Permanent engineering principles

1. **Apple-first:** iPad is the primary control center; iPhone is a companion and secondary compatible runtime.
2. **Local-first:** Core functionality must work without a VPS or internet connection where the feature permits.
3. **VPS-optional:** Remote hosting extends execution; it is not a prerequisite for basic functionality.
4. **Runtime-aware:** Select execution environments based on actual availability, permissions, and capabilities—not merely whether a device is powered on.
5. **Durable execution:** Persist job ownership, checkpoints, operation outcomes, and recoverable state.
6. **Portable workflows:** Use a versioned workflow format that compatible runtimes can interpret.
7. **Independent synchronization:** CloudKit is a synchronization mechanism, not the workflow engine or job queue.
8. **Capability-aware connectors:** Every connector declares where and how it can execute.
9. **Provider-independent AI:** Workflows use NexusAI rather than provider-specific SDKs directly.
10. **Engine-first:** Prove execution reliability before building advanced visual features.
11. **Secure by default:** Protect credentials, permissions, external actions, and audit records.
12. **Graceful degradation:** Losing a device, network, iCloud, AI provider, or VPS must not silently destroy local data or execution history.
13. **Modular monolith initially:** Keep clear module boundaries without prematurely introducing microservices.
14. **No fake functionality:** A feature is not complete unless it works and has been tested.
15. **Documented change control:** Architectural deviations require an explanation, impact assessment, and approval.

## 3. Development process

Every phase follows the same cycle:

1. **Research and specification:** Define scope, requirements, dependencies, and risks.
2. **Architecture review:** Confirm that the work fits approved module boundaries and contracts.
3. **Implementation:** Build only the approved scope.
4. **Testing:** Run applicable unit, integration, contract, failure, and security tests.
5. **Review and audit:** Compare the implementation with the requirements and acceptance criteria.
6. **Acceptance gate:** Approve, revise, or defer the next phase.

Claude Code must not skip a phase or acceptance gate simply because it believes the implementation is straightforward.

---

# Part I — Development phases

## Phase 0 — Product definition and engineering preparation

**Objective:** Establish the official product, technical, and testing specifications before implementation.

### Tasks

- Finalize NEXUS product vision and positioning.
- Define MVP scope and long-term capabilities.
- Finalize the modular architecture.
- Define the Apple-first and optional VPS strategy.
- Define supported runtime environments and their limitations.
- Establish naming conventions and module boundaries.
- Define coding standards and repository structure.
- Define dependencies between phases.
- Define measurable acceptance criteria for every phase.
- Record unresolved decisions and their owners.

### Required documents

| Document | Purpose |
|---|---|
| `NEXUS-PRD.md` | Product requirements, users, use cases, and features |
| `NEXUS-ARCHITECTURE.md` | Technical architecture, modules, and runtime model |
| `NEXUS-WORKFLOW-SPEC.md` | Workflow format, node contracts, and execution semantics |
| `NEXUS-DATABASE-SPEC.md` | Data models, persistence, and migrations |
| `NEXUS-SECURITY-SPEC.md` | Threat model, permissions, credentials, and security controls |
| `NEXUS-IMPLEMENTATION-PLAN.md` | Phases, tasks, dependencies, and acceptance gates |
| `NEXUS-TESTING-STANDARDS.md` | Test strategy, reliability tests, and release requirements |
| `NEXUS-ENGINEERING-RULES.md` | Permanent implementation and change-control instructions |

### Acceptance criteria

- All specifications and engineering rules are reviewed.
- No unresolved critical architectural decisions remain.
- MVP scope is frozen.
- Dependencies and major risks are documented.
- Claude Code can explain the architecture and implementation boundaries without inventing missing requirements.

**Exit condition:** The approved specifications are the engineering source of truth.

## Phase 1 — Repository and application foundation

**Objective:** Establish the project structure and a functioning native application.

### Tasks

1. Create the NEXUS repository.
2. Establish the Swift and SwiftUI application.
3. Create modular Swift Packages.
4. Establish build configurations and dependency management.
5. Set up automated tests and continuous integration.
6. Create a minimal application shell.
7. Establish logging and diagnostic infrastructure.
8. Document local development and build procedures.

### Initial repository structure

```text
NEXUS/
├── App/
│   ├── NEXUSApp.swift
│   └── AppCoordinator.swift
│
├── Packages/
│   ├── NexusCore/
│   ├── NexusEngine/
│   ├── NexusExecution/
│   ├── NexusRuntime/
│   ├── NexusStorage/
│   ├── NexusSecurity/
│   ├── NexusAI/
│   └── NexusConnect/
│
├── Features/
│   ├── Dashboard/
│   ├── Workflows/
│   ├── Builder/
│   ├── Canvas/
│   ├── Connections/
│   └── Settings/
│
├── Resources/
├── Tests/
│   ├── UnitTests/
│   ├── IntegrationTests/
│   ├── ContractTests/
│   └── ReliabilityTests/
│
└── Documentation/
```

### Acceptance criteria

- The application builds and launches in the supported Apple build environment.
- Modules compile independently where intended.
- Automated tests run in the documented environment.
- Logging works without exposing secrets.
- UI and core logic are separated.
- Repository setup is reproducible.

**Platform constraint:** Native Apple development requires access to an appropriate Apple build and signing environment, normally Xcode on a Mac or a compatible remote Mac build service.

## Phase 2 — Workflow definition system

**Objective:** Create the portable, versioned language that describes NEXUS workflows.

### Tasks

- Define the versioned workflow JSON format.
- Define node definitions, inputs, outputs, and configuration.
- Define node connections and execution order.
- Define workflow validation and graph constraints.
- Define variables and data references.
- Define trigger configuration.
- Define execution requirements and permissions.
- Define error-handling configuration.
- Define workflow versioning and migration.
- Define import and export.
- Define compatibility rules for runtimes and node versions.

### Illustrative workflow

The following is a starting example, not the final schema. The approved specification must define all field types, validation rules, error semantics, permissions, and compatibility behaviour.

```json
{
  "id": "workflow_example",
  "name": "AI Content Generator",
  "schemaVersion": "1.0",
  "version": 1,
  "trigger": {
    "type": "manual"
  },
  "nodes": [
    {
      "id": "node_1",
      "type": "core.manual-trigger",
      "config": {}
    },
    {
      "id": "node_2",
      "type": "core.ai-generate",
      "config": {
        "prompt": "Generate a product description."
      }
    },
    {
      "id": "node_3",
      "type": "core.save-file",
      "config": {
        "filename": "description.txt"
      }
    }
  ],
  "edges": [
    {
      "from": "node_1",
      "to": "node_2"
    },
    {
      "from": "node_2",
      "to": "node_3"
    }
  ]
}
```

### Acceptance criteria

- Invalid workflows are rejected with actionable errors.
- Valid workflows can be serialized and restored.
- Workflow versions are preserved.
- Node connections and graph constraints are validated.
- Workflow definitions are independent of the UI.
- Schema migrations have automated tests.
- Runtime-specific requirements are represented explicitly.

## Phase 3 — Core execution engine

**Priority:** Critical foundation

**Objective:** Execute workflows reliably without requiring a visual builder.

### Tasks

- Build the workflow interpreter.
- Build node registration and discovery.
- Implement execution context.
- Implement data passing between nodes.
- Implement execution state transitions.
- Implement sequential execution.
- Implement condition branching.
- Implement execution cancellation.
- Implement timeout handling.
- Implement error propagation.
- Implement execution logging.
- Define deterministic behaviour where practical.

### Initial five nodes

| Node | Purpose |
|---|---|
| Manual Trigger | Starts an execution manually |
| HTTP Request | Sends and receives API requests |
| AI Generate | Generates structured AI output through NexusAI |
| Condition | Routes execution based on conditions |
| Save File | Saves output to an authorized location |

### Acceptance criteria

- A workflow executes from start to finish.
- Nodes receive correct inputs and produce validated outputs.
- Outputs pass correctly between nodes.
- Conditions select the correct execution branch.
- Errors are reported accurately.
- Cancelled executions stop safely.
- The engine runs independently of the UI.

## Phase 4 — Durable execution and reliability

**Objective:** Ensure workflows can survive interruptions and recover safely.

### Tasks

- Build persistent execution records.
- Implement unique job and execution IDs.
- Implement checkpoints.
- Implement retry policies.
- Implement execution leases.
- Implement fencing tokens for ownership changes.
- Implement operation tracking.
- Implement idempotency support where destinations permit it.
- Implement execution recovery.
- Define pause, resume, and cancellation semantics.
- Build execution history.
- Build failure simulation and fault injection.

### Required recovery behaviour

| Failure | Expected behaviour |
|---|---|
| App terminated | Recover persisted execution state where safe |
| Network disconnected | Wait or retry according to the operation's policy |
| API times out | Record an uncertain outcome where appropriate |
| User cancels | Stop safely and record cancellation |
| Database write fails | Do not falsely report success |
| Permission revoked | Pause or fail with a clear explanation |
| Runtime disappears | Preserve job state and evaluate safe recovery |

### Critical reliability rules

- Never blindly retry an operation with an uncertain external outcome.
- Do not claim exactly-once execution for arbitrary external systems.
- Use idempotency keys, operation tracking, and reconciliation where supported.
- A lease alone does not prove an old worker has stopped; use fencing tokens to reject stale owners.
- A job may only resume on another runtime if its state and connector requirements make that safe.

### Acceptance criteria

- Jobs survive application restarts.
- Confirmed completed operations are not blindly repeated.
- Uncertain operations are distinguishable from failed operations.
- Execution history is inspectable.
- Recovery tests pass.
- Duplicate and stale ownership scenarios are tested.

**Exit condition:** The local engine is sufficiently reliable to support further features.

## Phase 5 — Storage and security foundation

**Objective:** Make NEXUS data reliable, secure, and recoverable.

### Tasks

- Implement SQLite with GRDB.
- Define database migrations.
- Separate workflow, execution, operation, connector, settings, and audit data.
- Implement Keychain credential storage.
- Implement encryption where required.
- Implement secure logging and redaction.
- Implement data export.
- Implement backup and restore.
- Implement local permission management.
- Establish audit events and retention policies.

### Suggested data domains

| Domain | Example records |
|---|---|
| Workflows | Definitions, versions, metadata |
| Executions | Jobs, states, results |
| Operations | External action records and outcomes |
| Connectors | Installed connector metadata |
| Credentials | Secure references, not raw secrets |
| Settings | User preferences |
| Audit | Security-sensitive events |

### Storage principles

- SQLite is authoritative for local application state.
- CloudKit is a synchronization mechanism, not the local execution queue.
- iCloud Drive stores user files and exports; it does not execute arbitrary code.
- Device credentials belong in Keychain.
- Server credentials belong in secure server-side secret storage.
- Remote execution state belongs in the remote runtime's durable storage.

### Acceptance criteria

- Data survives restarts.
- Database migrations are tested.
- Secrets do not appear in normal logs or workflow exports.
- Backup and restore work.
- Interrupted and failed writes are handled safely.
- Sensitive operations are auditable.

## Phase 6 — Connector and integration framework

**Objective:** Establish the system that allows NEXUS to connect to external services.

### Tasks

- Define connector manifest format.
- Implement connector registration.
- Implement authentication interfaces.
- Implement OAuth where applicable.
- Implement credential references.
- Define connector permissions and scopes.
- Define supported runtimes.
- Define network requirements.
- Define background execution limitations.
- Define retry and idempotency capabilities.
- Implement connector validation.
- Implement connector health checks.

### Illustrative connector manifest

```json
{
  "id": "core.http-request",
  "version": "1.0",
  "capabilities": {
    "runtimes": [
      "ipad",
      "iphone",
      "vps"
    ],
    "networkRequired": true,
    "backgroundSupport": "runtime-dependent",
    "idempotency": "operation-dependent"
  },
  "permissions": [
    "network",
    "credential-access"
  ]
}
```

The final manifest must also define authentication, secret requirements, timeouts, data classifications, supported operations, and permission scopes.

### Initial integration categories

| Category | Initial integrations |
|---|---|
| Core | HTTP, JSON, authorized files |
| AI | OpenAI, Anthropic, Gemini |
| Apple | Files, Shortcuts, supported native APIs |
| Developer | REST APIs, webhooks |
| Extensibility | MCP |

### Acceptance criteria

- Connectors register through a standard interface.
- Incompatible runtime assignments are rejected.
- Credentials are handled securely.
- Connector errors are normalized.
- Each connector has tests and documented limitations.

## Phase 7 — NexusAI

**Objective:** Build independent AI infrastructure for NEXUS.

### Tasks

- Define a provider-neutral AI interface.
- Implement provider adapters.
- Implement model discovery and configuration.
- Implement capability detection.
- Implement structured output.
- Implement tool-call normalization.
- Implement streaming where supported.
- Implement token and usage tracking.
- Implement cost tracking.
- Implement timeouts and error normalization.
- Implement provider selection.
- Implement fallback policies that respect capability requirements.
- Define policy controls for model access to tools and data.

### Initial providers

- OpenAI
- Anthropic
- Google Gemini
- Compatible local inference providers, where supported

### Requirements

- API keys belong in secure credential storage.
- Provider secrets must never be exposed in workflow definitions.
- Do not assume all models support the same capabilities.
- AI-generated tool calls must pass through NEXUS authorization.
- Fallback must respect the requested capabilities and data policies.
- Usage and cost reporting must be inspectable.

### Acceptance criteria

- Multiple providers work through the same interface.
- Unsupported capabilities are reported clearly.
- Provider failures do not crash the workflow engine.
- Usage and costs can be inspected.
- Sensitive data is handled according to configured policy.

## Phase 8 — First user experience and visual builder

**Objective:** Make the engine usable without compromising the architecture.

### Tasks

- Build the NEXUS dashboard.
- Build workflow creation.
- Build the simple builder.
- Build node configuration panels.
- Build connector selection.
- Build workflow activation and deactivation.
- Build execution status.
- Build execution history.
- Build error explanations.
- Build template selection.
- Support iPad layouts and external keyboard navigation.

### UX modes

| Mode | Target user | Experience |
|---|---|---|
| Simple Builder | Beginner | Trigger → Action → Publish |
| Visual Canvas | Intermediate | Visual nodes, branching, connections, execution inspection |
| Advanced Editor | Advanced | API configuration, transformations, detailed debugging, advanced settings |

**Critical design rule:** All three experiences must edit the same underlying workflow definition and use the same execution engine.

### Acceptance criteria

- Users can create a working workflow without code.
- Simple and visual builders remain synchronized.
- Workflow execution can be inspected.
- Errors are understandable.
- The interface adapts to supported screen sizes.
- UI changes cannot bypass engine validation or security controls.

## Phase 9 — Apple ecosystem integration

**Objective:** Make NEXUS a genuinely Apple-first automation platform.

### iPad integration

- Native app experience.
- Local workflow execution.
- Authorized file access through supported Apple APIs.
- Shortcuts and App Intents.
- Notifications.
- Supported background tasks.
- Local execution dashboard.
- External keyboard support.

### iPhone integration

- Companion application.
- Workflow monitoring.
- Notifications and approvals.
- Compatible local execution.
- Supported Shortcuts triggers and actions.
- Device registration and runtime capability reporting.

### iCloud integration

- CloudKit synchronization.
- Workflow synchronization.
- Template synchronization.
- Selected execution history synchronization.
- Conflict detection and resolution.
- User file synchronization through iCloud Drive.

### Apple integration scope

| Apple service | NEXUS capability |
|---|---|
| Files | Authorized file operations |
| Shortcuts | Trigger and action integration |
| App Intents | Supported system integration |
| Calendar | EventKit access with permission |
| Reminders | EventKit access with permission |
| Contacts | Contacts framework with permission |
| Notifications | Local and supported remote notifications |
| iCloud Drive | File synchronization and storage |
| CloudKit | Application data synchronization |

Do not promise unrestricted Apple Notes CRUD or other capabilities without a supported public API.

### Platform constraints

- A powered-on iPad or iPhone is not a guaranteed 24/7 execution server.
- iPadOS and iOS may suspend applications.
- Background execution must use supported APIs and remain opportunistic where required.
- Native file and personal-data access may be device-bound.
- CloudKit is not a general-purpose job queue.

### Acceptance criteria

- iPad and iPhone can register as separate runtimes.
- Local execution remains functional without iCloud.
- Synchronization works after temporary disconnection.
- Permission revocation is handled safely.
- Background behaviour respects platform restrictions.

## Phase 10 — Advanced workflow capabilities

**Objective:** Expand NEXUS into a more powerful automation platform after the initial engine and Apple integrations are stable.

### Workflow features

- Multiple triggers.
- Scheduled workflows.
- Webhook triggers.
- Conditional branches.
- Multiple execution paths.
- Loops and iterations.
- Data transformations.
- Variables and reusable data.
- Workflow-to-workflow calls.
- Sub-workflows.
- Approval steps.
- Wait and delay operations.
- Error branches.
- Reusable templates.

### Advanced nodes

| Category | Nodes |
|---|---|
| Logic | Switch, Merge, Loop, Filter |
| Data | Transform, Map, Aggregate |
| Timing | Delay, Schedule, Wait |
| Workflow | Execute Sub-workflow, Stop |
| Human interaction | Approval, Notification |
| AI | Agent, Extract, Classify, Summarize |
| Developer | Custom HTTP, JSON, sandboxed Code |

Arbitrary code execution is a separate security project. Do not expose unrestricted execution merely because a code node is convenient.

### Acceptance criteria

- Complex workflows validate before execution.
- Branches and loops have execution limits.
- Wait states persist safely.
- Workflow-to-workflow calls cannot create uncontrolled recursion.
- Advanced nodes have documented permissions, resource limits, and failure behaviour.

## Phase 11 — MCP and advanced integrations

**Objective:** Make NEXUS interoperable with the wider AI and developer ecosystem.

### MCP integration tasks

- MCP client implementation.
- MCP server connection management.
- Tool discovery.
- Resource discovery where supported.
- Authentication and authorization.
- Tool permission controls.
- Tool execution logging.
- Approval requirements for sensitive tools.
- Connection health monitoring.
- Revocation and disconnection.

### Additional integration categories

| Category | Examples |
|---|---|
| Productivity | Notion, Google Workspace |
| Communication | Telegram, Discord, Slack |
| E-commerce | Shopify, WooCommerce |
| Developer tools | GitHub, GitLab |
| Databases | PostgreSQL, MySQL |
| Storage | S3-compatible storage |
| Automation | External webhook services |
| AI ecosystem | MCP servers and tools |

Evaluate each integration individually for authentication, API limits, terms of service, data handling, and runtime compatibility.

### Acceptance criteria

- MCP connections can be created and revoked.
- Tools are permission-controlled.
- Tool calls have execution records.
- Unsupported tools are clearly identified.
- Sensitive actions require appropriate authorization.

## Phase 12 — Runtime coordination and optional VPS

**Priority:** High complexity; implement only after local execution and recovery are proven.

**Objective:** Extend NEXUS beyond Apple devices without making the VPS mandatory.

### VPS responsibilities

- Persistent scheduler.
- Durable remote queue.
- Public webhook receiver.
- Background workers.
- Remote MCP services where appropriate.
- Remote execution history.
- Runtime coordination.
- Server-side secrets.
- Monitoring and health checks.

### Tasks

1. Design authenticated device registration.
2. Define runtime capability reporting.
3. Implement server-side job records.
4. Implement remote worker execution.
5. Implement leases and fencing tokens.
6. Implement authenticated job assignment.
7. Implement operation reconciliation.
8. Implement device-to-server communication.
9. Implement controlled ownership transfers.
10. Implement worker restart recovery.
11. Implement monitoring and alerts.
12. Implement server backup and restoration.
13. Define protocol versioning and compatibility.

### Runtime compatibility examples

| Workflow requirement | Compatible execution environment |
|---|---|
| Native iCloud file access | Authorized Apple device |
| Calendar access | Authorized Apple device |
| HTTP API request | Any compatible runtime |
| Continuous scheduled task | VPS or equivalent always-on runtime |
| Public webhook reception | VPS or reachable service |
| Local file processing | Authorized Apple device |
| Remote MCP service | Compatible connected runtime |

The VPS must not be activated merely because both Apple devices are offline. It executes jobs when configured, authorized, compatible, and required by the workflow.

### MVP simplification

Do not implement automatic cross-device transfer of running jobs in the first release.

Use this progression:

| Version | Runtime behaviour |
|---|---|
| Local MVP | Jobs execute on iPad; safe local recovery only |
| Apple expansion | iPhone executes its own compatible jobs; no automatic mid-execution transfers |
| Extended platform | VPS executes compatible remote jobs; controlled ownership transfer is introduced after testing |

Design the contracts for future transfers, but defer activation until reliability is proven.

### Acceptance criteria

- Remote jobs survive worker restarts.
- Ownership conflicts are detected.
- Stale workers cannot commit as current owners.
- Compatible jobs can execute remotely.
- Device-bound jobs are not incorrectly migrated.
- Local functionality survives VPS disconnection.
- Remote authentication and protocol compatibility are tested.

## Phase 13 — Full integration testing

**Objective:** Verify that NEXUS components work together, not merely in isolation.

### Integration test matrix

| Integration | What to verify |
|---|---|
| Workflow schema + engine | Definitions execute correctly |
| Engine + SQLite | State persists correctly |
| Engine + NexusConnect | Connector results flow correctly |
| Engine + NexusAI | AI output follows node contracts |
| Engine + runtime coordinator | Correct execution environment is selected |
| iPad + iPhone | Device registration and synchronization |
| Apple + CloudKit | Conflict handling and offline recovery |
| Apple + VPS | Authorized remote coordination |
| MCP + Security | Tool permissions and audit records |
| Builder + engine | UI changes match execution behaviour |
| VPS + database | Remote jobs survive restarts |

### End-to-end scenarios

**Scenario A — Local AI workflow**

Manual trigger → AI generation → Condition → Save file.

**Scenario B — Apple ecosystem workflow**

Shortcuts trigger → Authorized file access → AI processing → Save result.

**Scenario C — Remote webhook workflow**

Public webhook → VPS worker → API request → AI processing → Persist result → Notify iPad.

**Scenario D — Interrupted execution**

Start workflow on iPad → interrupt execution → restart app → recover safely → complete workflow.

**Scenario E — Runtime incompatibility**

A workflow requires iCloud access → VPS is considered as a candidate → compatibility validation rejects it → job waits for an authorized Apple runtime.

### Acceptance criteria

- All core end-to-end scenarios pass.
- No silent data loss occurs in defined failure tests.
- Unsupported runtime execution is rejected.
- Execution histories are complete.
- Failure scenarios have documented recovery behaviour.

## Phase 14 — Security, performance, and production hardening

**Objective:** Prepare NEXUS for real-world usage.

### Security

- Threat modelling.
- Permission audits.
- OAuth token handling.
- Credential encryption.
- MCP security review.
- API abuse protection.
- Rate limiting.
- SSRF prevention.
- Outbound network restrictions where appropriate.
- Secure remote authentication.
- Audit logging.
- Sensitive action approvals.
- Data export and deletion.
- Dependency and supply-chain review.

### Performance

- Workflow execution benchmarks.
- Large workflow testing.
- Memory usage testing.
- Database performance.
- UI responsiveness.
- Concurrent execution limits.
- AI request throttling.
- Server worker resource limits.

### Reliability

- Database backup verification.
- Restore testing.
- Server crash recovery.
- Network outage recovery.
- iCloud disconnection testing.
- Job queue recovery.
- Upgrade and migration testing.
- Monitoring and alert verification.

### Acceptance criteria

- Critical release-blocking security findings are resolved.
- Backup and restore procedures are proven.
- Performance limits are documented.
- No unresolved critical failure remains in release-blocking tests.
- The system has operational diagnostics and documented recovery procedures.

## Phase 15 — Full release and ecosystem expansion

**Objective:** Release the completed NEXUS platform and establish ongoing maintenance.

### Product release tasks

- Final UI polish.
- Onboarding.
- Workflow templates.
- User documentation.
- Troubleshooting guides.
- VPS deployment guide.
- Integration setup guides.
- Privacy policy and terms where applicable.
- Release packaging and signing.
- Versioning and update strategy.
- Support and feedback mechanisms.
- Upgrade and rollback procedures.

### Full platform capability targets

- Visual automation builder: simple builder, visual canvas, and advanced editor.
- Workflow execution engine: durable jobs, branching, loops, recovery, and execution history.
- AI infrastructure: multiple providers, structured output, agents, and capability-aware routing.
- Integration ecosystem: Apple integrations, APIs, MCP, and extensible connectors.
- Apple ecosystem: iPad, iPhone, Shortcuts, CloudKit, and supported native services.
- Distributed execution: optional VPS, durable remote workers, and runtime coordination.
- Production infrastructure: security, observability, backups, upgrades, and operational tooling.

---

# Part II — Release milestones

The phases may overlap in documentation and preparation, but their dependencies and acceptance gates must remain intact.

| Release | Included phases | Product outcome |
|---|---|---|
| NEXUS Local MVP | 0–5, followed by the minimum usable builder work from Phase 8 | Local automation application |
| NEXUS Apple Edition | 6–9 | Apple-first automation ecosystem |
| NEXUS Advanced | 10–11 | Advanced workflows, AI, and MCP |
| NEXUS Full Platform | 12–15 | Optional VPS and full integrations |

A release is not approved solely because its features exist. Its acceptance criteria and required tests must pass.

# Part III — Risk and priority management

## Development priority

### Critical — Do not skip

- Workflow contracts.
- Execution engine.
- Persistence.
- Recovery.
- Security.
- Testing.

### High — Required for expansion

- Connectors.
- NexusAI.
- CloudKit.
- Apple integrations.
- Runtime compatibility.

### Medium — After the foundation

- Advanced canvas.
- Templates.
- Loops.
- MCP.
- Remote execution.

### Later — Optional expansion

- Public connector marketplace.
- Community templates.
- Custom extension ecosystem.
- Team collaboration.
- Enterprise administration.
- Advanced analytics and monetization.

## Features deliberately postponed

- Public connector marketplace.
- Arbitrary custom code execution.
- Advanced autonomous AI agents.
- Complex multi-device handoff.
- Multiple VPS workers.
- Kubernetes and microservices.
- Team collaboration and enterprise administration.
- Advanced analytics and monetization.

These are not rejected ideas. They are deferred until they provide value without threatening the foundation.

---

# Part IV — Claude Code implementation protocol

Claude Code should act as an implementation partner, not independently invent architecture while coding.

Use the following protocol for every phase.

## Standard phase implementation prompt

```text
# NEXUS — Phase Implementation Protocol

You are the senior engineer responsible for implementing the assigned NEXUS development phase.

## Context

NEXUS is a local-first, Apple-first automation platform with:
- A simple workflow builder.
- A visual workflow canvas.
- A modular workflow execution engine.
- Provider-independent AI infrastructure.
- Extensible API and MCP integrations.
- iPad and iPhone support.
- Optional VPS-based remote execution.

The approved architecture and specifications are the source of truth.

## Before implementation

1. Inspect the existing repository.
2. Read all relevant NEXUS specifications.
3. Inspect existing modules, implementations, and tests.
4. Identify dependencies and architectural risks.
5. Report conflicts between the requested work and the approved architecture.
6. Propose an implementation breakdown.
7. Do not modify unrelated modules.

## During implementation

1. Implement only the assigned phase.
2. Follow existing architecture and naming conventions.
3. Keep modules independent and testable.
4. Avoid unnecessary dependencies.
5. Preserve backward compatibility where required.
6. Implement genuine functionality, not placeholders.
7. Add tests alongside implementation.
8. Document important architectural decisions.
9. Do not silently expand scope.

## Testing

Run all applicable:
- Unit tests.
- Integration tests.
- Workflow contract tests.
- Runtime compatibility tests.
- Failure and recovery tests.
- Security tests where applicable.

Never weaken or remove tests to obtain a passing result.

## Completion report

Provide:

1. Implemented functionality.
2. Files created or modified.
3. Architecture changes, if any.
4. Tests executed and their actual results.
5. Known limitations.
6. Remaining risks.
7. Acceptance criteria that passed.
8. Acceptance criteria that failed.
9. Recommended next step.

Do not declare the phase complete until its acceptance criteria have been verified.

If the existing repository contradicts the approved architecture, stop and report the conflict before making a destructive or irreversible change.
```

## Permanent engineering rules

Maintain `NEXUS-ENGINEERING-RULES.md` in the repository with these requirements:

### Architecture protection

- Follow the approved NEXUS architecture and technical specifications.
- Do not introduce major architectural changes without documenting the reason and obtaining approval.
- Do not introduce microservices, Redis, Kafka, or Kubernetes without a demonstrated requirement.
- Prefer a modular monolith for the initial product.

### Incremental development

- Implement one milestone at a time.
- Do not begin the next milestone until the current acceptance criteria pass.
- Do not implement speculative features.
- Do not implement placeholder functionality that appears operational.

### Execution reliability

- Every execution must have a unique identifier.
- Persist execution state before performing operations that require recovery.
- Use idempotency and operation tracking where supported.
- Never blindly retry an operation with an uncertain external outcome.
- Preserve the workflow version associated with each execution.
- Never claim exactly-once execution for arbitrary external systems.

### Runtime safety

- Never assume an Apple device can execute continuously in the background.
- Never assume a powered-on device has an available runtime.
- Validate connector capabilities before assigning a job.
- Never transfer an active job without validated ownership and recovery rules.
- Unsupported jobs must wait, fail clearly, or request user intervention.

### Data protection

- SQLite is authoritative for local application state.
- CloudKit is a synchronization mechanism, not an execution queue.
- Never silently overwrite conflicting workflow versions.
- Never store raw credentials in workflow definitions, logs, or exported files.
- Protect sensitive actions with explicit permissions.

### Testing requirements

- Add tests for every new execution behaviour.
- Test failure and recovery scenarios, not only successful execution.
- Test runtime compatibility and workflow version compatibility.
- Run existing tests after every significant change.
- Do not disable or weaken tests simply to make a build pass.

### Reporting

After each milestone, report:
- What was implemented.
- What was tested.
- Which tests passed and failed.
- Known limitations.
- Remaining risks.
- Any deviation from the approved architecture.

Do not declare a milestone complete while its acceptance criteria remain unmet.

---

# Part V — Master progress tracker

Use this checklist to track the roadmap. It is a planning aid, not a live connection to the code repository.

- [ ] Phase 0 — Product definition and engineering preparation
- [ ] Phase 1 — Repository and application foundation
- [ ] Phase 2 — Workflow definition system
- [ ] Phase 3 — Core execution engine
- [ ] Phase 4 — Durable execution and reliability
- [ ] Phase 5 — Storage and security foundation
- [ ] Phase 6 — Connector and integration framework
- [ ] Phase 7 — NexusAI
- [ ] Phase 8 — First user experience and visual builder
- [ ] Phase 9 — Apple ecosystem integration
- [ ] Phase 10 — Advanced workflow capabilities
- [ ] Phase 11 — MCP and advanced integrations
- [ ] Phase 12 — Runtime coordination and optional VPS
- [ ] Phase 13 — Full integration testing
- [ ] Phase 14 — Security, performance, and production hardening
- [ ] Phase 15 — Full release and ecosystem expansion

---

# Part VI — Immediate next steps

Do not ask Claude Code to build all of NEXUS in one enormous task.

Start with three deliverables:

1. **Master Blueprint:** Create and reconcile the engineering specifications.
2. **Repository Foundation:** Establish the project structure, modules, testing setup, and minimal app shell.
3. **Workflow Foundation:** Implement the workflow definition system, validate its contracts, and then begin the engine foundation.

The roadmap is comprehensive, but it is not a commitment to implement every feature. Features may change as prototypes and testing reveal new information. Changes must be documented and reviewed.

## Final engineering objective

NEXUS should not merely be an automation app that works under ideal conditions. It should be an extensible platform that behaves predictably when individual devices, services, connections, or providers become unavailable.

The development strategy is therefore:

**Specify → Build → Test → Recover → Integrate → Audit → Release.**
