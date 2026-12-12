# NEXUS Connector Specification

**Status:** Approved v1.0 (product owner, 8 December 2026); **superseded in part** by D-044 (11 December 2026): see §16 for the minimal connector/action contract direction.  
**Date:** 8 December 2026; reconciled 11 December 2026  
**Scope:** What a node type and a connector are, the capability vocabulary that runtimes report and nodes require, the node manifest every node type must have, the contract a node implementation follows, and the normalized error model. It also fixes the connector manifest format for roadmap Phase 6, which isn't built in the MVP.

**Sources:**
- roadmap §2 principles 4 and 8, and Phase 6;
- the approved architecture §4, §5 and §10;
- the PRD §5.3 and §6;
- platform constraints C-101, C-103, C-116, C-131, C-132, C-141 and proof P-3;
- decisions D-025 to D-027, D-029 and D-038;
- readiness review §3 "Connector capabilities";
- consistency review M-4 and M-11.

**Related:** [`NEXUS-WORKFLOW-SPEC.md`](NEXUS-WORKFLOW-SPEC.md) defines how node instances appear in a workflow, their ports, and the template language their configuration uses.

---

## 1. Summary

- A **node type** is one step that can appear in a workflow, such as `core.http-request`. Every node type has a **node manifest** (§6) and one implementation per **type version**.
- A **connector** describes one external service: how to authenticate, which hosts it calls, and which node types it provides. One connector can provide several node types (readiness review §3).
- **The MVP has no connector framework** (D-027). *Reconciled (D-044):* this sentence is superseded in part. The first-release direction includes a **minimal** shared, versioned connector/action contract (§16) and a **small, tested official connector set**. A broad third-party connector ecosystem, community distribution, a marketplace and a general-purpose credential vault stay staged or deferred. The 8 December text below describes the original MVP and is kept for history. It has five built-in node types in one package, `core`. Each has a node manifest. The connector manifest format is fixed here (§11) so the MVP manifests stay compatible with Phase 6, but nothing in the MVP reads it.
- **Runtimes are chosen by capability, never by device name** (roadmap §2 principle 4; architecture §5). A runtime reports what it can do (§4). A node manifest says what the node needs (§5). The engine refuses to run a node whose needs aren't met, and says why.
- **Errors are normalized** into one shape with a fixed list of codes (§9), so that the PWA and the worker report the same failure the same way.

## 2. Terms

| Term | Meaning |
|---|---|
| **Node type** | A kind of workflow step, identified by a type ID such as `core.condition`. |
| **Type version** | An integer version of one node type's configuration and behaviour. A workflow pins the type version of every node it uses. |
| **Node instance** | One use of a node type inside a workflow, with its own `id` and `config` (workflow spec §4). |
| **Node manifest** | The machine-readable description of one type version of a node type (§6). |
| **Implementation** | The code that runs one type version (§7). |
| **Package** | A group of node types that ship together. The MVP has one: `core`. |
| **Connector** | The description of one external service, its authentication, its hosts and the node types it provides (§11). Post-MVP. |
| **Operation** | One action a connector offers, such as "list events". Each operation is exposed as a node type. |
| **Capability** | Something a runtime can do right now, such as `files.write.folder` (§4). |
| **Permission** | Something the user agrees a workflow may do, such as "send data over the network" (§6.3). Capabilities say *can*; permissions say *may*. |
| **Runtime** | A running host of the engine: the Node worker or the PWA (architecture §2). |

## 3. Identifiers

| Identifier | Format | Example |
|---|---|---|
| Package ID | Lower-case letters, digits and hyphens | `core` |
| Node type ID | `<package>.<name>`, name in lower-case words joined by hyphens | `core.http-request` |
| Type version | Positive integer, starting at 1 | `1` |
| Connector ID (post-MVP) | `<package>.<service>` | `community.icloud-caldav` |
| Capability | Dot-separated lower-case words (§4.1) | `network.outbound.cors` |
| Error code | Upper-case words joined by underscores (§9) | `HTTP_STATUS` |

A connector ID never equals a node type ID. This removes the roadmap's overlap, where `core.http-request` named both the connector and the node (readiness review §3). In the MVP the HTTP Request node belongs to the `core` package and no connector.

## 4. Capability vocabulary

### 4.1 Naming rules

- Names are `<area>.<ability>`, with optional further qualifiers that narrow it: `network.outbound.cors` is a narrower form of outbound networking.
- A capability describes what the runtime can do **now**, after checking. It never describes a device (roadmap Phase 6's `ipad`, `iphone` and `vps` are replaced, traceability T-161).
- Names are stable. A capability is never renamed; a replacement gets a new name and the old one is kept until no manifest uses it.

### 4.2 MVP capabilities

This finalizes the proposed list in architecture §5 (open item A-5). The one change: the architecture's proposed `network.outbound.browser` is named `network.outbound.cors`, because the limit is the CORS rule, not the browser itself.

| Capability | Meaning | Node worker | PWA | How the runtime checks it |
|---|---|---|---|---|
| `network.outbound` | HTTP and HTTPS requests to any host, any headers the protocol allows | Yes | No | Always present in the worker. Private-address blocking is a security control (security spec), not a capability. |
| `network.outbound.cors` | HTTPS requests only, and only to hosts whose responses allow cross-origin requests. Plain HTTP is blocked as mixed content (C-132). | No | Yes | Always present in the PWA. Whether a given host allows the request is known only when the request is made (§9, `NETWORK_BLOCKED_OR_UNREACHABLE`). |
| `files.write.folder` | Write files into one configured output folder | Yes, when configured | No | At start-up the worker checks the configured folder exists and is writable. If not, the capability is absent and the worker says why. |
| `files.offer.download` | Hand a file to the user, who saves it to Files with a tap (D-038, P-3) | No | Yes | Always present in the PWA. |
| `execution.background` | Keeps running while the user isn't looking at it | Yes | No (C-101, C-103) | Fixed per runtime kind. |

No MVP node requires `execution.background`. It is listed because the execution spec and later scheduled triggers need it.

### 4.3 Reserved names (post-MVP)

These names are reserved so that later work uses them consistently. No MVP runtime reports them and no MVP manifest requires them.

| Capability | For | Source |
|---|---|---|
| `network.inbound.public` | Webhook triggers | roadmap Phase 10; consistency review M-11 |
| `execution.scheduled` | Scheduled triggers | roadmap Phase 10; C-101 |
| `files.read.folder` | Reading files from a configured folder | roadmap Phase 6 "authorized files" |
| `process.spawn` | Starting local processes, including local MCP servers | architecture §11 |
| `mcp.remote.http` | MCP over HTTP | D-012 |
| `mcp.local.stdio` | MCP over a local process | D-012; not available in a browser |
| `credentials.store` | Holding long-lived secrets for credential references | security spec |
| `ai.remote` / `ai.on-device` | AI providers through NexusAI | roadmap Phase 7; readiness review §3 |

### 4.4 Requirement expressions

A node manifest states what it needs as a list of alternatives (`requires.anyOf`). Each alternative is a list of capabilities that must all be present. The node can run if at least one alternative is fully present.

```json
"requires": {
  "anyOf": [
    ["network.outbound"],
    ["network.outbound.cors"]
  ]
}
```

The implementation is told which alternative matched (§7). That is how one node type behaves correctly in both runtimes, such as Save File writing to a folder in the worker and offering a download in the PWA.

A manifest may also make a requirement depend on configuration. For example, an `http:` URL needs `network.outbound`, because `network.outbound.cors` only allows HTTPS. This is written as `requiresWhen` (§6.2) and checked during validation.

## 5. Runtime capability report

Every runtime produces a capability report when it starts, and again when something changes (for example, the worker's output folder setting).

```json
{
  "runtimeKind": "worker",
  "engineVersion": "0.1.0",
  "schemaVersions": ["1.0"],
  "capabilities": ["network.outbound", "execution.background"],
  "absent": [
    { "capability": "files.write.folder", "reason": "Output folder /data/out is not writable." }
  ],
  "nodeTypes": [
    { "type": "core.http-request", "typeVersions": [1] }
  ]
}
```

- `runtimeKind` is `worker` or `pwa`. It's for display and logs only. **No decision may depend on it**; decisions use `capabilities`.
- `absent` lists capabilities this kind of runtime could have but doesn't right now, with a reason the user can act on.
- `nodeTypes` lists the node types and type versions this runtime has implementations for.

Validation in a runtime context (workflow spec §9) compares a workflow against this report.

## 6. Node manifest

Every node type version has a manifest. It is data, stored next to the implementation in `packages/nodes`, and validated against a meta-schema when the engine starts (§10).

### 6.1 Fields

| Field | Required | Meaning |
|---|---|---|
| `type` | Yes | Node type ID (§3). |
| `typeVersion` | Yes | Integer (§3). |
| `displayName` | Yes | Name shown in the builder, such as "HTTP Request". |
| `description` | Yes | One or two sentences for the builder. |
| `category` | Yes | `trigger`, `action`, `logic` or `data`. |
| `ports` | Yes | `inputs` and `outputs`, each a list of port names (workflow spec §5). |
| `configSchema` | Yes | JSON Schema (draft 2020-12) for the node's `config`. String fields that accept templates are marked `"x-nexus-template": true` (workflow spec §7). |
| `outputSchema` | Yes | JSON Schema per output port, for the value the node emits. The engine checks outputs against it (roadmap Phase 3 "produce validated outputs"). |
| `requires` | Yes | Capability requirement (§4.4). An empty `anyOf: [[]]` means no capability is needed. |
| `requiresWhen` | No | Extra requirements that apply only when the configuration matches a condition (§6.2). |
| `permissions` | Yes | User-facing permissions (§6.3). |
| `sideEffects` | Yes | `none`, `local` or `external`, or `config-dependent` with the rule given in `sideEffectRule` (§8). |
| `idempotency` | Yes | `inherent`, `key-supported`, `none` or `not-applicable` (§8). |
| `timeouts` | Yes | `defaultMs` and `maxMs`. |
| `limits` | No | Node-specific size limits, such as the maximum response size. |
| `outputClassification` | Yes | Data label for what the node emits (§8.3). |
| `errors` | Yes | The error codes this node may raise (§9). |
| `deprecated` | No | `true` once a newer type version should be used; `replacedBy` names it. |

### 6.2 Conditional requirements

```json
"requiresWhen": [
  {
    "when": { "path": "/url", "startsWith": "http:" },
    "anyOf": [["network.outbound"]],
    "message": "Plain http:// addresses work only in the worker. The PWA can call https:// addresses only."
  }
]
```

`when` uses a small fixed test on one config field: `equals`, `startsWith` or `in`. If the field holds a template, the test can't be decided before the run, so the check moves to run time and fails with `CAPABILITY_MISSING` if it doesn't hold.

### 6.3 Permissions (MVP)

| Permission | Meaning shown to the user |
|---|---|
| `network.send` | This workflow sends data to and receives data from the internet. |
| `files.write` | This workflow creates files. |

In the MVP, running a workflow is the user's consent. The PWA and the command-line interface show a workflow's permissions before its first run, and whenever a new version adds one. Scoped, per-connector permissions arrive with the connector framework (roadmap Phase 6).

### 6.4 The five MVP manifests

The full configuration of each node is in the workflow spec §6. This table summarizes what the manifests declare.

| | Manual Trigger | HTTP Request | Condition | Transform/JSON | Save File |
|---|---|---|---|---|---|
| `type` | `core.manual-trigger` | `core.http-request` | `core.condition` | `core.transform-json` | `core.save-file` |
| `typeVersion` | 1 | 1 | 1 | 1 | 1 |
| `category` | trigger | action | logic | data | action |
| Inputs | — | `main` | `main` | `main` | `main` |
| Outputs | `main` | `main`, `error` | `true`, `false`, `error` | `main`, `error` | `main`, `error` |
| `requires.anyOf` | `[[]]` | `[["network.outbound"], ["network.outbound.cors"]]` | `[[]]` | `[[]]` | `[["files.write.folder"], ["files.offer.download"]]` |
| `requiresWhen` | — | `http:` URL needs `network.outbound` | — | — | — |
| `permissions` | — | `network.send` | — | — | `files.write` |
| `sideEffects` | `none` | `config-dependent`: `none` for GET and HEAD, `external` otherwise | `none` | `none` | `local` |
| `idempotency` | `not-applicable` | `none` (an HTTP method alone is never evidence; see below) | `inherent` | `inherent` | `none` |
| `timeouts` (default / max) | — | 30 s / 120 s | 1 s / 5 s | 5 s / 30 s | 30 s / 120 s |
| `outputClassification` | `user-provided` | `external-untrusted` | same as its input | derived from its inputs | `derived` |

The HTTP Request node's `idempotency` is `none`. *Reconciled (Notion Master Project Handover, "Execution Specification v0.2 review — six decisions approved (11 December 2026)", decision 2; R2):* an HTTP method alone never makes an action safe to retry, so the earlier "`inherent` for GET and HEAD" is removed. A GET or HEAD may still be retried when R2 evidence shows it safe (execution spec §10.3). Some APIs accept an idempotency key; supporting keys is a post-MVP option recorded in §8.

## 7. Implementation contract

Each type version has one implementation. This is the contract, written as a TypeScript-style signature. It describes behaviour; the code is written in Phase 3.

```ts
interface NodeImplementation {
  type: string;          // matches the manifest
  typeVersion: number;   // matches the manifest
  execute(ctx: NodeContext, input: JsonValue, config: ResolvedConfig): Promise<NodeResult>;
}

interface NodeContext {
  executionId: string;             // the permanent Run ID (execution spec §5)
  attemptId: string;               // the current Execution Attempt ID (execution spec §5, ESR-3)
  nodeId: string;
  matchedCapabilities: string[];   // the alternative from requires.anyOf that matched (§4.4)
  signal: AbortSignal;             // fires on cancellation or timeout
  adapters: {                      // supplied by the hosting app (architecture §4)
    http?: HttpAdapter;
    files?: FileOutputAdapter;
    clock: Clock;
  };
  log: RedactingLogger;            // never logs secret values (security spec)
  recordOperation(op: OperationRecord): Promise<void>;  // before any external side effect (execution spec)
}

type NodeResult =
  | { port: string; value: JsonValue }                 // success on a named output port
  | { error: NexusError };                             // failure (§9)
```

**Rules:**
1. **One result per run.** A node emits exactly one value on exactly one output port, or one error. Multiple items and loops are post-MVP (roadmap Phase 10).
2. **Configuration arrives resolved.** The engine evaluates templates (workflow spec §7) before calling `execute`. The implementation never evaluates templates itself.
3. **Only adapters reach the outside world.** An implementation must not import Node-only or browser-only APIs (architecture §3). It uses the adapters it is given, chosen by `matchedCapabilities`.
4. **Record before acting.** A node with `external` or `local` side effects calls `recordOperation` before it starts the side effect, so an interruption leaves a trace (architecture §6; the execution spec defines what is recorded and when). *Flagged, not decided:* this contract records only the intent. It has no way to mark the dispatch boundary or record the outcome that execution spec §10.2 (R1) distinguishes. How to close that gap is open (execution spec OQ-6).
5. **Respect the signal.** On cancellation or timeout the node stops as soon as it safely can and returns `CANCELLED` or `TIMEOUT`.
6. **Errors are returned, not thrown.** Anything thrown is caught by the engine and reported as `INTERNAL`, which counts as a bug.
7. **Output is checked.** The engine validates the value against the manifest's `outputSchema` for that port. A mismatch is reported as `INTERNAL`.

## 8. Side effects, idempotency and data labels

These declarations feed the execution spec, which decides retries and recovery. This spec only fixes what each value means.

### 8.1 Side effects

| Value | Meaning | Example |
|---|---|---|
| `none` | Running it twice changes nothing outside the execution. | Condition; HTTP GET |
| `local` | Changes something on the runtime's own device. | Save File |
| `external` | May change something on another system. | HTTP POST |
| `config-dependent` | One of the above, chosen by a rule on the configuration (`sideEffectRule`). | HTTP Request: by method |

### 8.2 Idempotency

| Value | Meaning |
|---|---|
| `inherent` | Repeating the operation is expected to give the same result and no extra effect. **A hint only:** a retry still needs R2 evidence and stays within the R3 cap of 3 total attempts (execution spec §10.3–§10.4; Notion Master Project Handover, "Execution Specification v0.2 review — six decisions approved (11 December 2026)", decision 2). |
| `key-supported` | The destination accepts an idempotency key, so a retry with the same key is safe. Post-MVP. |
| `none` | A repeat may duplicate the effect. If the outcome is unknown, the operation is marked **uncertain** and not retried automatically (roadmap Phase 4). |
| `not-applicable` | The node has no effect to repeat (triggers). |

### 8.3 Data labels

Every node's output carries one label. The MVP only records it. Later, AI and MCP use it to decide what may be sent where (readiness review §3; architecture §8 rule 3).

| Label | Meaning |
|---|---|
| `user-provided` | Typed or supplied by the user. |
| `external-untrusted` | Came from another system, such as an HTTP response. Never treated as instructions. |
| `derived` | Computed from other values. Takes the most restrictive label of its inputs. |

## 9. Normalized errors

Every error, in both runtimes, has this shape:

```json
{
  "code": "HTTP_STATUS",
  "message": "The server answered 404 Not Found.",
  "hint": "Check the URL.",
  "category": "http",
  "retryable": false,
  "outcome": "none",
  "nodeId": "fetch_posts",
  "details": { "status": 404 }
}
```

| Field | Meaning |
|---|---|
| `code` | One of the codes below. |
| `message` | Plain-language description, safe to show. Never contains secret values. |
| `hint` | Optional: what the user can do. |
| `category` | `validation`, `capability`, `reference`, `data`, `network`, `http`, `timeout`, `file`, `cancelled` or `internal`. |
| `retryable` | Whether trying again could succeed. It does not mean a retry is safe: that also needs `outcome`. |
| `outcome` | `none` (nothing happened outside), `uncertain` (something may have happened), or `applied` (it happened, but a later step failed). The execution spec defines how each is handled. |
| `nodeId` | The node that failed, if any. |
| `details` | Code-specific data, such as the HTTP status. Redacted like logs. |

**Run-time error codes (MVP):**

| Code | Category | Raised by | Meaning |
|---|---|---|---|
| `REFERENCE_NOT_FOUND` | reference | Engine | A template refers to a value that doesn't exist (workflow spec §7.4). |
| `TYPE_MISMATCH` | data | Condition, Transform/JSON, Save File | A value has the wrong type for the operation. |
| `INVALID_JSON` | data | Transform/JSON, HTTP Request | Text that should be JSON isn't. |
| `VALUE_TOO_LARGE` | data | Engine, any node | A value is over a size limit (workflow spec §10). |
| `HTTP_STATUS` | http | HTTP Request | The server answered with status 400 or above, and the node is set to treat that as an error. |
| `NETWORK_ERROR` | network | HTTP Request (worker) | The request failed: DNS, connection or TLS. `outcome` is `uncertain` if the request may have been sent. |
| `NETWORK_BLOCKED_OR_UNREACHABLE` | network | HTTP Request (PWA) | The browser refused or failed the request. Browsers report a CORS refusal and an unreachable server the same way, so the message says both are possible and suggests running the workflow in the worker (C-131). |
| `CAPABILITY_MISSING` | capability | Engine | The runtime lacks something the node needs. Names the node, the capability and the reason from the report's `absent` list. |
| `TIMEOUT` | timeout | Engine, any node | The node or the execution ran past its time limit. |
| `FILE_EXISTS` | file | Save File (worker) | The file exists and the node is set to fail in that case. |
| `FILE_WRITE_FAILED` | file | Save File (worker) | The write failed. |
| `CANCELLED` | cancelled | Engine | The user cancelled the execution. |
| `INTERNAL` | internal | Engine | A bug. Reported with an error ID for the logs. |

Validation error codes are listed in the workflow spec §9. New codes may be added by a spec change; existing codes never change meaning.

## 10. Registration and versioning

1. **At start-up** the engine loads the node types its host app registers. For each it validates the manifest against the manifest meta-schema, and checks that `type` and `typeVersion` match the implementation. Any failure stops the engine from starting, with a message naming the node type. A runtime never starts with a broken node quietly missing.
2. **Duplicates are refused.** Two registrations of the same type and type version stop start-up.
3. **Only registered node types appear to work.** A workflow that uses an unregistered type or type version fails validation with `UNKNOWN_NODE_TYPE` or `UNSUPPORTED_TYPE_VERSION` (PRD §5.1; WR R5).
4. **A new type version** is needed for any change to a node's configuration schema, ports, output schema or behaviour that could change what an existing workflow does. Older type versions stay registered while any stored workflow might use them.
5. **Upgrading a node instance** to a newer type version is done by an optional migration function per type (`migrateConfig(fromVersion, config)`). The workflow spec §11 says when upgrades happen; they are never silent.
6. **Both runtimes register the same five node types** from `packages/nodes`. Behaviour that differs by runtime lives in the adapters, selected through `matchedCapabilities`, not in separate node types.

## 11. Connector manifest (roadmap Phase 6, not built in the MVP)

This format is fixed now so Phase 6 extends the MVP rather than replacing it. Nothing in the MVP reads it. It covers the fields the roadmap says the final manifest needs (Phase 6: authentication, secret requirements, timeouts, data classification, supported operations, permission scopes).

| Field | Meaning |
|---|---|
| `id` | Connector ID (§3). |
| `version` | Semantic version of the connector package. |
| `displayName`, `description`, `documentation` | For the builder and the user. |
| `auth` | Supported methods: `none`, `apiKey`, `bearer`, `basic`, `oauth2`, each with its parameters. |
| `credentialSchema` | Fields a credential for this connector holds, with each secret field marked. Values are stored according to the security spec, never in workflows. |
| `hosts` | The hosts the connector calls. Used for CORS checks in the PWA, for SSRF rules and to show the user where data goes. |
| `requires` | Capabilities every operation needs (§4.4). |
| `operations` | The node types this connector provides, each with its own node manifest (§6). |
| `rateLimits` | Known limits, so the engine can pace calls. |
| `healthCheck` | An operation that checks the credential and the service without side effects. |
| `limitations` | Known limits, in plain language (roadmap Phase 6: "documented limitations"). |

**Illustrative only** (D-029 candidate, not committed scope):

```json
{
  "id": "community.icloud-caldav",
  "version": "0.1.0",
  "displayName": "iCloud Calendar",
  "auth": [{ "method": "basic", "note": "Apple ID and an app-specific password" }],
  "credentialSchema": {
    "username": { "type": "string" },
    "password": { "type": "string", "secret": true }
  },
  "hosts": ["caldav.icloud.com", "*.caldav.icloud.com"],
  "requires": { "anyOf": [["network.outbound"]] },
  "operations": ["community.icloud-caldav-list-events"],
  "limitations": ["iCloud doesn't allow browser requests, so this runs in the worker only."]
}
```

**MCP** (roadmap Phase 11; D-012) will attach as a connector whose operations are discovered at run time. Whether MCP tools appear as one generic "Call MCP tool" node or as generated node types, and how tool definitions are pinned, is decided with Phase 11 (readiness review §3).

## 12. Credentials

- Workflows and manifests contain **credential references only**, never secret values (architecture §8; PRD §6 criterion 8). The reference format is in the workflow spec §6.2.
- How a runtime stores and supplies credentials, and whether the PWA may hold any, is decided by the security spec (open items A-4 and PRD Q3).
- **Until the security spec is approved, no MVP node accepts credentials.** HTTP Request can call only services that need no secret. That is a real limit and is stated in the PWA and the command-line interface.

## 13. Testing

The testing standards will set the details. This spec requires:

1. A meta-schema test: every node manifest in `packages/nodes` validates.
2. For every node type version: tests for each output port, each error code it declares, and its behaviour under each `requires` alternative.
3. Capability tests: a workflow needing a missing capability fails validation with `CAPABILITY_MISSING`, in a test run against a worker-like report and a PWA-like report.
4. Error-shape tests: every error from every node matches §9, and none contains a value marked secret.

## 14. Open items

| # | Item | Owner |
|---|---|---|
| C-1 | Private-address (SSRF) rules for the HTTP Request node; required before it runs on any persistent runtime, not only a VPS (architecture §8 rule 6, reconciled for D-044). Proposed controls: security spec §8.2 (Draft). | SECURITY-SPEC |
| C-2 | Credential storage per runtime, and when HTTP Request may use credentials | SECURITY-SPEC |
| C-3 | Idempotency-key support for HTTP Request (`key-supported`) | Post-MVP; EXECUTION-SPEC |
| C-4 | MCP representation and tool pinning | Roadmap Phase 11 |
| C-5 | Exact retry policy per side-effect and idempotency class | EXECUTION-SPEC |
| C-6 | ~~Update architecture §5 to use `network.outbound.cors`~~ Done under D-041 | Resolved |

## 15. Approval

| Field | Value |
|---|---|
| Reviewed by | Product owner |
| Approved on | 8 December 2026 |
| Changes requested | None |

Approved as written (D-041). Further changes follow change control.

## 16. Reconciled connector/action contract direction (11 December 2026)

**Provenance.**
- *Approved direction:* Notion Master Project Handover **Group M (M1–M6)**, integration and connector architecture (11 December 2026), and approved technical contract direction **#5** (minimal shared connector framework, 11 December 2026); recorded here through D-044. Security and isolation boundaries come from **Group N** (connector security and isolation). Side-effect, retry and reconciliation semantics follow **Group R1–R4** as referenced by M5.
- *Immediate documentary source:* Notion Architecture Contracts & Validation Plan v0.1 (Draft): §9 "Connector and action contract" and normative clarification §E "Minimal connector/action contract".
- *Status of the detail:* the high-level contract direction is approved. The field list below is a **draft technical elaboration** from the Contracts plan, not a separately approved final schema.

This section fixes the **minimum** every connector action must declare. It doesn't define a manifest schema, a sandbox, a credential store or a distribution channel; §11 remains the starting point for the manifest format.

| Field | Meaning |
|---|---|
| Identity and version | Connector ID, action ID and semantic versions |
| Input and output schemas | Validated before and after each call |
| Action semantics | What the action does, read or write, and its outputs and error codes (§9) |
| Capabilities | What the runtime must provide (§4) |
| Permission scopes | The data and actions it asks for, per action |
| Execution location | Which runtime classes may run it (for example persistent runtime only) |
| Authentication category | The category of authentication an action needs, never the secret itself. *Illustrative examples only, not an approved support commitment:* none, a user-supplied key, OAuth, a platform-native mechanism. Which mechanisms are supported, and how credentials are stored, stays open for engineering validation and separate approval. This does not approve the dedicated AI-provider authentication mechanism under EX-16, which is also open. |
| Network and filesystem needs | Hosts it calls; resource-specific file access, where read never implies write or delete |
| Resources | Expected time and size needs, for limits set later |
| Side-effect and idempotency semantics | §8.1 and §8.2 classes |
| Reconciliation method and outcome evidence | How an uncertain outcome is checked, and what proves success |
| Compatibility | Runtime, engine and protocol versions it supports |
| Deprecation | Status and replacement, so upgrades are never silent |

Rules:
1. **A declaration grants nothing.** NEXUS policy authorizes each action and data scope; the user approves sensitive permissions.
2. Connectors use controlled interfaces. They can't modify execution records directly or read another connector's private data.
3. Network access is controlled. SSRF, redirects, DNS rebinding, local-network probing and proxies are assessed in the security specification.
4. Data a connector returns is **untrusted** and can't override NEXUS policy or AI safety rules.
5. Logical separation is not described as a sandbox. Real process or OS isolation must be proven per platform; the **connector sandbox is open**.
6. **No general-purpose workflow credential vault** in the MVP. AI-provider authentication is a separate, narrow scope (Execution Spec EX-16). §12's rule that no MVP node accepts credentials stands until the security specification says otherwise.
7. A small, tested official set first. Community distribution and a marketplace stay staged.
