# NEXUS Phase 0 Readiness Review

**Review date:** 2026-12-07
**Type:** Read-only review. No project files were changed while preparing it.
**Inputs:** `README.md`, `docs/NEXUS-Development-and-Integration-Roadmap.md`, `docs/NEXUS-ROADMAP-WORKSPACE-REVIEW.md`
**Repository:** `Rekase27/NEXUS-PROJECT`, branch `main` (commit `3f179b1`)

**Summary:** The project isn't ready for Phase 1. It is ready to start Phase 0, the specification documents. The roadmap's direction is sound and careful about reliability, but several key decisions are still open. One of them is basic: the README describes NEXUS as a different product from the one the roadmap describes.

---

## 1. Repository assessment

| Item | State |
|---|---|
| Committed | `README.md` only (commit `3f179b1`, same as GitHub `main`) |
| Untracked | `docs/NEXUS-Development-and-Integration-Roadmap.md` (1,123 lines) and `docs/NEXUS-ROADMAP-WORKSPACE-REVIEW.md` (103 lines) |
| Source code, build files, tests, CI | None |
| Phase 0 specification documents | None of the 8 required ones exist |
| Apple build environment | None (Linux Codespace, no Xcode or Swift) |

**How the repository compares to the roadmap:**

- **Repository already exists.** Phase 1 says "Create the NEXUS repository", but `NEXUS-PROJECT` already exists. Phase 1 should mean adding the app to this repo, unless you plan a separate one.
- **Folder layout conflicts.** The Phase 1 layout puts documentation in `Documentation/` under a `NEXUS/` root. The uploaded files are in `docs/`. Pick one.
- **The workspace review is out of date in places.** It says "No local copy of the NEXUS roadmap exists", which is no longer true. It also proposes new file names (`DEVELOPMENT-ROADMAP.md`, `ROADMAP-WORKSPACE-REVIEW.md`) that haven't been applied yet.
- **Nothing has been implemented.** All 16 phases are unchecked, which matches the repository.

---

## 2. Roadmap assessment

**What's strong:**

- The reliability rules are realistic. They forbid blind retries when an outcome is uncertain, forbid claiming exactly-once execution, and require fencing tokens as well as leases.
- It states Apple's limits honestly: a device can't run 24/7, Notes can't be fully controlled, and CloudKit isn't a job queue.
- It keeps a modular monolith and postpones runtime handoff between devices.
- It has a "no fake functionality" rule.

**Product identity conflict (blocking).** The README says *"Integrated Apple ecosystem MCP Server"*. The roadmap describes a native iPad/iPhone automation app in the style of Zapier, Make or n8n. In the roadmap, MCP is something NEXUS *uses* (an MCP client, Phase 11), and NEXUS never *provides* an MCP server. Either the README is out of date or the roadmap is missing a major feature. Everything else depends on this decision.

**Phase ordering.** The order mostly works, but these points need fixing:

| # | Issue | Recommendation |
|---|---|---|
| O1 | Phase 4 (durable execution) needs the database, but Phase 5 introduces it (the review's R2) | Agreed. Move the storage interfaces and minimal SQLite execution tables into Phase 4. |
| O2 | Nodes in Phase 3 need declared capabilities and permissions, but the connector manifest isn't defined until Phase 6 | Define the capability vocabulary in Phase 2, alongside the workflow schema. Otherwise every node will need reworking later. |
| O3 | The SQLite schema is set in Phase 5 but CloudKit sync comes in Phase 9. Sync needs specific schema features: stable UUIDs, soft-delete markers, change tracking, conflict metadata. | Design the schema to be sync-ready in Phase 5, even though sync itself is built later. |
| O4 | Phase 4's recovery design depends on how iPadOS suspends and kills apps, which isn't covered until Phase 9 | Research Apple's background-execution rules in Phase 0. Phase 4 recovery has to be designed around suspension. |
| O5 | Scheduled and webhook triggers arrive in Phase 10, but reliable scheduling and public webhooks need the VPS, which comes in Phase 12 | Either state that schedules before Phase 12 run only when the device happens to allow it, or move those triggers after Phase 12. |
| O6 | The threat model sits in Phase 14, but the HTTP node in Phase 3 already raises security questions: credentials and outbound network access | Write the core of the security spec in Phase 0, as the roadmap's own document list says. Leave hardening for Phase 14. |
| O7 | Phase 13 makes integration testing a late phase | Keep integration tests running from Phase 3 onwards. Treat Phase 13 as the full end-to-end run. |
| O8 | The release table puts Phases 6 and 7 after the Local MVP, while the numbering puts them before Phase 8 (the review's R4) | Agreed. Treat phases as workstreams with dependencies and define exactly which nodes and connectors the MVP includes. |

**Unsupported source in the workspace review.** R1 replaces "AI Generate" with "Transform/JSON" based on a "current MVP boundary". No document in the repo defines that boundary. The decision may be right, but it should be written into the PRD so it doesn't rest on a conversation the repo can't see.

---

## 3. Architectural concerns

### Local-first and runtime model

- **Runtimes are named after device types.** The manifest example lists `"runtimes": ["ipad","iphone","vps"]`, which contradicts principle 4 (pick runtimes by capability, not by device). Connectors should declare the capabilities they need, such as `eventkit.read`, `network.outbound`, `inbound.public` or `files.security-scoped`. Runtimes would then report what they have.
- **A Mac runtime is missing.** An always-on Mac can reach Calendar, Reminders and Contacts, and can run local MCP servers. A VPS can do none of these. Decide whether macOS is in scope, now or later.
- **There's no one to coordinate jobs without a VPS.** Fencing tokens need a single authority that hands out increasing numbers. In a setup with only Apple devices, nothing can safely do that, and CloudKit is correctly ruled out as a queue. The spec should state this explicitly: without a VPS, a job belongs to the device that created it, and it never moves to another device.

### Apple ecosystem limits

- **MCP on iPad:** iOS apps can't start other processes, so MCP servers that run as local subprocesses (the "stdio" transport) can't run there. Only remote MCP servers over HTTP will work. An iPad also can't reliably act as an MCP server, because it can't keep listening for connections in the background. If the README's "MCP server" goal stays, it has to run on the VPS or a Mac.
- **Background execution:** `BGTaskScheduler` is opportunistic, meaning the system decides when tasks run. Background `URLSession` transfers keep going after the app is suspended. This matters for Phase 4: a request can complete while the engine is asleep, so the operation-tracking design must handle it.
- **Distribution:** an Apple Developer Program membership is required for CloudKit, device builds and TestFlight. It's an unlisted dependency. The roadmap also doesn't say whether NEXUS will be on the App Store or for personal use only. That choice affects review rules for the code node and for connectors downloaded later.

### SQLite and CloudKit

- **The roadmap's database library limits the sync options.** It specifies GRDB, which means Apple's automatic Core Data sync (`NSPersistentCloudKitContainer`) isn't available. The realistic route is `CKSyncEngine` (iOS 17 or later) or a custom sync layer. That affects the minimum OS version.
- **The VPS can't read the user's private CloudKit data.** Server-to-server keys only cover the public database. Workflow definitions therefore need a separate path from device to VPS, through the NEXUS protocol. That has to be designed. It isn't currently mentioned.
- **What syncs and who wins in a conflict is undefined:** definitions, history, credentials (per device or through iCloud Keychain?), and settings.

### Durable job ownership and recovery

These semantics are still missing:

- the full set of execution states and the allowed transitions between them;
- when checkpoints are taken: before each node, after each node, or around each external call;
- how an "uncertain" outcome is reconciled, and who decides (the user, or an automatic check where the connector supports one);
- how long leases last on a device that can be suspended at any moment;
- what "resume" means for a node that was halfway through running.

### Workflow JSON schema

Concrete problems in the Phase 2 example:

- **Branching can't be expressed.** Edges have `from` and `to` but no output ports, so a Condition node has no way to send execution down a true or false path.
- **The trigger is defined twice.** There's a top-level `"trigger"` and also a `core.manual-trigger` node. One of them has to be authoritative.
- **No expression language.** It's undefined how one node refers to another node's output, for example `{{node_2.output.text}}`. This is one of the most important decisions in the schema. It also affects security: n8n-style JavaScript expressions amount to running arbitrary code.
- **Other missing pieces:**
  - a per-node type version (`typeVersion`), as distinct from the schema version;
  - how a node refers to a stored credential;
  - whether runtime requirements are declared on the workflow or worked out from its nodes;
  - error handling and an error-branch model;
  - a stable serialization, needed for hashing and version pinning;
  - a machine-checkable schema, such as a JSON Schema file.

### Connector capabilities

- **"Node" and "connector" aren't defined separately.** The connector manifest uses the id `core.http-request`, which is also a node type. Decide whether a connector provides several nodes and operations, or is the same thing as a node.
- **The manifest is incomplete.** The roadmap already notes that authentication, timeouts, data classification and supported operations are missing.

### AI-provider independence

- **On-device AI isn't considered.** Apple's Foundation Models framework is an obvious Apple-first, local-first option to weigh alongside the cloud providers.
- **Fallback rules need a data-classification scheme first.** The rule "only fall back to a provider allowed to see this data" requires labels on the data, and none are defined yet.
- **Tool access by models is unscoped.** Which tools can an AI node call, and does that need its own permissions, separate from the user's?
- **Prompt injection isn't addressed.** HTTP responses and MCP results that feed into AI nodes and then into actions are an untrusted path. The roadmap doesn't mention this risk.
- **Where API keys live is undecided.** Each device, the VPS, or both? This affects which runtimes can run AI nodes.

### MCP interoperability

Apart from the server-or-client conflict and the transport limits above:

- **Spec version and auth:** the roadmap doesn't name a target version of the MCP specification. It also doesn't say how NEXUS will handle OAuth when connecting to remote MCP servers.
- **Changing tool definitions:** MCP servers can change their tool definitions at any time. Saved workflows therefore need tool versions pinned and need re-checking when a definition changes.
- **Workflow representation:** it's undecided whether an MCP tool appears in a workflow as a dynamic node type or as a generic "Call MCP tool" node.

### Security and credentials

- **Sharing credentials:** the Keychain access group must be shared with the extensions (App Intents, widgets) if they need credentials.
- **Device authentication to the VPS:** for example, keys stored in the Secure Enclave, App Attest, or Sign in with Apple.
- **Secret flow between device and VPS:** it's undefined how secrets get to the VPS, or whether they ever should.
- **Audit retention and redaction:** the rules for both still need defining.
- **SSRF:** blocking requests to internal addresses matters once the HTTP node runs on the VPS.

### Unlisted platform decisions

- **Engine portability:** if the VPS worker runs the same engine, NexusCore, NexusEngine and the workflow schema must use only Foundation and compile for Linux. That would also let Codespaces run engine tests with Swift on Linux. If the VPS uses another language, the engine has to be written twice and kept in step. This decision has a large effect on the work involved.
- **VPS stack:** the roadmap doesn't name a language, database or hosting setup for the VPS.

---

## 4. Missing decisions

**Must be decided before Phase 1:**

1. **Product identity:** is NEXUS an automation platform, an MCP server for the Apple ecosystem, or both? The README needs updating either way.
2. **Build environment:** is a Mac available? Is there an Apple Developer Program membership? What's Codespaces' role (docs, portable Swift tests, VPS code)?
3. **Platforms:** minimum iPadOS and iOS versions (this decides whether `CKSyncEngine` is available). Is macOS in scope?
4. **Engine portability:** does the core engine have to compile on Linux? What language will the VPS use?
5. **Repository layout:** one repo or several? `docs/` or `Documentation/`? Rename the uploaded files or not?
6. **MVP scope:** confirm the five-node list from R1 and write it into the PRD.
7. **Distribution:** App Store, TestFlight, or personal use only.

**Must be decided in Phase 0 before Phases 2–4 start:**

8. **Edges:** the port model for edges, and the expression and data-reference language.
9. **Triggers:** which representation is authoritative, the top-level field or a trigger node.
10. **Nodes and connectors:** how they relate, and the shared capability vocabulary.
11. **Execution model:** the execution state machine, when checkpoints happen, and how uncertain outcomes are reconciled.
12. **Job ownership:** the rule when there's no VPS (jobs stay on the device that created them).
13. **Sync technology:** `CKSyncEngine` or custom, and the sync-readiness rules for the schema.
14. **Credentials:** whether they stay on each device or sync across devices.

**Can wait, but should be logged now:** device-to-VPS protocol and authentication, MCP spec version and auth, AI data-classification scheme, cost-tracking granularity.

---

## 5. Recommended Phase 0 document structure

```text
README.md                         ← corrected identity + links
CLAUDE.md                         ← short pointer to ENGINEERING-RULES + docs index
docs/
├── README.md                     ← doc index, status of each spec
├── roadmap/
│   ├── DEVELOPMENT-ROADMAP.md    ← source roadmap, unchanged
│   └── ROADMAP-WORKSPACE-REVIEW.md
├── decisions/
│   ├── DECISION-LOG.md           ← open/closed decisions, owner, date
│   └── ADR-0001-*.md …           ← one record per finalized decision
├── NEXUS-PRD.md
├── NEXUS-ARCHITECTURE.md         ← modules, runtime model, deployment topology
├── NEXUS-PLATFORM-CONSTRAINTS.md ← NEW: verified Apple/iOS/CloudKit/MCP limits, with sources
├── NEXUS-WORKFLOW-SPEC.md        ← schema, ports, expressions, versioning
├── NEXUS-EXECUTION-SPEC.md       ← NEW: state machine, checkpoints, ownership, recovery
├── NEXUS-CONNECTOR-SPEC.md       ← NEW: manifest, capability vocabulary
├── NEXUS-DATABASE-SPEC.md        ← tables, migrations, sync mapping
├── NEXUS-SECURITY-SPEC.md        ← threat model, credentials, permissions
├── NEXUS-IMPLEMENTATION-PLAN.md  ← revised phase order (O1–O8), gates
├── NEXUS-TESTING-STANDARDS.md
├── NEXUS-ENGINEERING-RULES.md
└── GLOSSARY.md                   ← node vs connector, runtime, job vs execution, etc.
```

This is the roadmap's eight documents plus three new specs (platform constraints, execution, connectors) and a decision log. The execution and connector specs are split out because those topics are dense and every later phase depends on them.

**Suggested writing order:**

1. decision log
2. PRD
3. platform constraints
4. architecture
5. workflow spec
6. execution spec
7. connector spec
8. database spec
9. security spec
10. testing standards
11. implementation plan
12. engineering rules and `CLAUDE.md`

The AI spec can wait as a section within the architecture document until Phase 7.

---

## 6. Prioritized next steps

Each of these needs the owner's approval first.

1. **Answer decisions 1–2:** product identity, and whether a Mac and an Apple developer account are available.
2. **Import the documents.** Either commit them under the names the workspace review proposes, or keep the current names. Commit the roadmap unchanged, as it says.
3. **Fix the README** so it matches the decided identity and links to the roadmap.
4. **Create the decision log**, starting with items 1–14 above, each with an owner and status.
5. **Write the PRD and the platform-constraints document,** verifying the Apple and MCP limits against current documentation.
6. **Write the architecture, workflow, execution and connector specs,** resolving decisions 8–14.
7. **Write the rest of the Phase 0 set,** then run a Phase 0 acceptance review against the roadmap's exit criteria.

---

## 7. Final readiness

| Area | Ready? |
|---|---|
| Product direction | ⚠️ Conflict between README and roadmap |
| Roadmap quality | ✅ Strong, with fixable ordering gaps (O1–O8) |
| Phase 0 specs | ❌ 0 of 8 (or 0 of 11 with the additions) |
| Build environment for Phase 1 | ❌ No Apple build host has been established |
| Phase 1 readiness | **Not ready** |
| Phase 0 readiness | **Ready to begin** once decisions 1–2 are answered |
