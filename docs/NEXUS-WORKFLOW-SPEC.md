# NEXUS Workflow Specification

**Status:** Approved v1.0 (product owner, 8 December 2026); **superseded in part** by D-044 (11 December 2026): the Schedule trigger direction (§13.1) and the retry ceiling (§4.2 note).  
**Date:** 8 December 2026; reconciled 11 December 2026  
**Scope:** The workflow document: its JSON format, nodes, ports and edges, the configuration of the five MVP nodes, the template language that refers to data, validation, limits, versioning and migration, import and export. How an execution runs, is saved and recovers is the execution spec's job. What node types and capabilities are is in the connector spec.

**Sources:**
- roadmap §2 principles 6 and 14, Phase 2 (tasks and acceptance), Phase 3 "Initial five nodes", Phase 8 design rule, Phase 10;
- the approved PRD §5 and §6 and the approved architecture §5, §6, §8 and §10;
- decisions D-006, D-017, D-025 to D-027 and D-038; the "Deliberately left open" item "Expression and data-reference language";
- readiness review §3 "Workflow JSON schema";
- consistency review K-12, M-8 and M-11; workspace review R5.

**Depends on:** [`NEXUS-CONNECTOR-SPEC.md`](NEXUS-CONNECTOR-SPEC.md) for node manifests, capabilities and the error shape.

---

## 1. Summary

- A workflow is **one JSON document** with a format name and a schema version, validated against a JSON Schema plus a fixed list of graph rules (§3, §9).
- **The trigger is a node.** There is no separate top-level `trigger` field, so the trigger is defined once (§4.3).
- **Edges connect named ports.** Condition has `true` and `false` outputs, and every node except the trigger has an `error` output, so branches and error handling are part of the graph (§5).
- **Every node pins a `typeVersion`,** separate from the document's `schemaVersion` (§4, §11).
- **Data is referenced with a small template language,** `{{ nodes.fetch.output.body }}`. It reads values; it can't compute or run code. Condition uses structured rules, not text expressions (§7). This settles the expression-language question the decision log left open (ADR-0004).
- **Workflows hold no secrets and no device paths,** so the same file runs in the worker and the PWA (§12).
- **What a workflow needs is worked out from its nodes,** not declared separately, so it can't go out of date (§14).

## 2. How the review findings are resolved

Readiness review §3 listed what the roadmap's Phase 2 example lacked. Each is resolved here:

| Finding | Resolution | Section |
|---|---|---|
| Branching can't be expressed | Edges join named output ports to input ports | §5 |
| Trigger defined twice | The trigger node is the only trigger | §4.3 |
| No expression language | Read-only templates plus structured Condition rules | §7 |
| No per-node type version | `typeVersion` on every node | §4 |
| How a node refers to a credential | A named reference; values never in the workflow | §6.2 |
| Runtime requirements declared or derived | Derived from the nodes | §14 |
| Error handling and error branches | An `error` output port on every non-trigger node | §5.3 |
| Stable serialization for hashing | RFC 8785 canonical JSON, SHA-256 | §11.3 |
| A machine-checkable schema | JSON Schema in `packages/schema` | §9 |
| The example uses AI Generate (WR R5) | Not an MVP node, so it fails validation with `UNKNOWN_NODE_TYPE` | §9 |
| Portable versus device-bound references (CR M-8) | No device paths or secrets in workflows | §12 |
| Per-runtime trigger table (CR M-11) | Table of trigger types per runtime | §13 |

## 3. The workflow document

### 3.1 Example

A workflow that fetches orders, checks there are any, builds a summary and saves it. If the request fails, the error is saved instead.

```json
{
  "format": "nexus.workflow",
  "schemaVersion": "1.0",
  "id": "wf_01JEXAMPLE0000000000000000",
  "version": 3,
  "name": "Daily order summary",
  "description": "Fetch today's orders and save a summary file.",
  "variables": {
    "apiBase": "https://api.example.com"
  },
  "settings": { "timeoutMs": 600000 },
  "nodes": [
    { "id": "start", "type": "core.manual-trigger", "typeVersion": 1, "name": "Start", "config": { "sampleInput": { "day": "2026-12-08" } } },
    {
      "id": "fetch_orders", "type": "core.http-request", "typeVersion": 1, "name": "Fetch orders",
      "config": { "method": "GET", "url": "{{ vars.apiBase }}/orders?day={{ input.day }}", "responseFormat": "json" }
    },
    {
      "id": "has_orders", "type": "core.condition", "typeVersion": 1, "name": "Any orders?",
      "config": {
        "match": "all",
        "rules": [{ "left": "{{ input.body.count }}", "operator": "greaterThan", "right": 0 }]
      }
    },
    {
      "id": "summary", "type": "core.transform-json", "typeVersion": 1, "name": "Build summary",
      "config": {
        "operation": "build",
        "template": { "day": "{{ nodes.start.output.day }}", "orders": "{{ input.body.count }}" }
      }
    },
    {
      "id": "save_summary", "type": "core.save-file", "typeVersion": 1, "name": "Save summary",
      "config": { "filename": "orders-{{ nodes.start.output.day }}.json", "content": "{{ input }}", "format": "json" }
    },
    {
      "id": "save_error", "type": "core.save-file", "typeVersion": 1, "name": "Save error",
      "config": { "filename": "orders-error.json", "content": "{{ input.error }}", "format": "json" }
    }
  ],
  "edges": [
    { "id": "e1", "from": { "node": "start", "port": "main" },        "to": { "node": "fetch_orders", "port": "main" } },
    { "id": "e2", "from": { "node": "fetch_orders", "port": "main" }, "to": { "node": "has_orders", "port": "main" } },
    { "id": "e3", "from": { "node": "fetch_orders", "port": "error" },"to": { "node": "save_error", "port": "main" } },
    { "id": "e4", "from": { "node": "has_orders", "port": "true" },   "to": { "node": "summary", "port": "main" } },
    { "id": "e5", "from": { "node": "summary", "port": "main" },      "to": { "node": "save_summary", "port": "main" } }
  ],
  "ui": { "positions": { "start": { "x": 0, "y": 0 } } },
  "meta": { "createdAt": "2026-12-08T09:00:00Z", "updatedAt": "2026-12-08T09:30:00Z" }
}
```

This example is part of the conformance fixtures (§15) and runs on both runtimes.

### 3.2 Top-level fields

| Field | Required | Type | Meaning |
|---|---|---|---|
| `format` | Yes | `"nexus.workflow"` | Identifies the file as a NEXUS workflow. |
| `schemaVersion` | Yes | `"<major>.<minor>"` | Version of this format (§11.1). The MVP is `"1.0"`. |
| `id` | Yes | String | `wf_` followed by a 26-character ULID. Stable for the life of the workflow, across edits, export and import. |
| `version` | Yes | Integer ≥ 1 | Increases by one every time a changed workflow is saved (§11.2). |
| `name` | Yes | String, 1–100 characters | Shown to the user. |
| `description` | No | String, ≤ 2,000 characters | |
| `variables` | No | Object | Named constants (§8). |
| `settings` | No | Object | Workflow-wide settings (§3.3). |
| `nodes` | Yes | Array | The nodes (§4). |
| `edges` | Yes | Array | The connections (§5). |
| `ui` | No | Object | Builder layout, such as node positions. The engine ignores it (§16). |
| `meta` | No | Object | `createdAt` and `updatedAt`, as ISO 8601 UTC times. |

**No other fields are allowed** at any level, except inside `ui` and inside a node's `config` where its config schema allows them. Unknown fields fail validation, so a misspelt field is caught rather than ignored.

Deletion markers, sync metadata and which runtime stores the workflow are kept by the store, not in the document (database spec).

### 3.3 Settings

| Setting | Default | Allowed | Meaning |
|---|---|---|---|
| `timeoutMs` | 600,000 (10 minutes) | 1,000 to 3,600,000 | Maximum time for one execution. On expiry the execution stops with `TIMEOUT`. |

## 4. Nodes

### 4.1 Node fields

| Field | Required | Meaning |
|---|---|---|
| `id` | Yes | Unique within the workflow. Lower-case letter first, then lower-case letters, digits and underscores; at most 64 characters. **Never changes once created**, because templates refer to it. |
| `type` | Yes | A node type ID (connector spec §3). |
| `typeVersion` | Yes | The pinned type version. |
| `name` | Yes | Label shown in the builder, 1–100 characters. Can change freely. |
| `config` | Yes | Configuration, validated against the node type's `configSchema` (connector spec §6). May be `{}`. |
| `settings` | No | Per-node settings (§4.2). |
| `notes` | No | User notes, ≤ 2,000 characters. Ignored by the engine. |

### 4.2 Per-node settings

| Setting | Default | Meaning |
|---|---|---|
| `timeoutMs` | The manifest's `timeouts.defaultMs` | Must not exceed the manifest's `timeouts.maxMs`. |
| `retry` | No retries | `{ "maxAttempts": 1–3 }`: **total** attempts, so at most two automatic retries. A request, not a promise: the execution spec retries only explicitly transient failures whose eligibility is proven by R2 evidence (execution spec §10.3). Idempotency `inherent` alone isn't enough. An uncertain outcome is never retried automatically (roadmap Phase 4). *Reconciled (Notion Master Project Handover, "Execution Specification v0.2 review — six decisions approved (11 December 2026)", decision 2; execution spec ESR-2):* the cap of 3 also covers side-effect-free nodes. **Backoff is engine-owned**, so the earlier `delayMs` field (0–60,000) is ignored and not part of new documents. Whether a `maxAttempts` above 3 is rejected at validation or capped is still open (execution spec OQ-5). |

### 4.3 The trigger

- A workflow has **exactly one** trigger node, of category `trigger` (connector spec §6). None is `TRIGGER_MISSING`; more than one is `TRIGGER_MULTIPLE`. Several triggers per workflow are post-MVP (roadmap Phase 10).
- The trigger has no input ports. Every other node must be reachable from it.
- The MVP has one trigger type, `core.manual-trigger`. Others are listed in §13.
- *Reconciled (D-044):* a workflow still has **exactly one logical trigger**, Manual or Schedule. No sixth initial node is added: whether a schedule is a dedicated trigger node, a configuration of the trigger, or a durable registration outside the graph is open (§13.1).

## 5. Ports, edges and the graph

### 5.1 Ports

Ports are named in the node manifest (connector spec §6.4). The MVP uses these names:

| Port | Direction | Meaning |
|---|---|---|
| `main` | Input | The value a node receives. |
| `main` | Output | The value a node produces on success. |
| `true`, `false` | Output | Condition's two branches. |
| `error` | Output | The error, when the node fails (§5.3). |

### 5.2 Edges

| Field | Required | Meaning |
|---|---|---|
| `id` | Yes | Unique within the workflow, same character rules as node IDs. Lets the builder and later sync track edges. |
| `from` | Yes | `{ "node": <node id>, "port": <output port> }` |
| `to` | Yes | `{ "node": <node id>, "port": <input port> }` |

**Graph rules for the MVP:**
1. Every edge joins an existing output port to an existing input port (`EDGE_INVALID`, `UNKNOWN_PORT`).
2. **An input port receives at most one edge** (`INPUT_MULTIPLE_EDGES`). Joining branches back together needs a Merge node, which is post-MVP (roadmap Phase 10).
3. **An output port may feed several edges.** Each receiving node gets the same value.
4. **No cycles** (`CYCLE`). Loops are post-MVP and will come with execution limits (roadmap Phase 10 acceptance).
5. **Every node is reachable from the trigger** (`UNREACHABLE_NODE`). Nothing is left disconnected.
6. No duplicate edges between the same two ports.

Rules 2, 4 and 5 together make every MVP workflow a **tree** rooted at the trigger. Each node has a single path back to the trigger, which is what makes references simple to check (§7.3).

An output port with no edge is allowed. A value emitted there simply ends that branch.

### 5.3 Error ports

- If a node fails and its `error` port **has** an edge, the error is handled: the node is marked failed, and the next node receives `{ "error": <NexusError>, "input": <the failed node's input> }`. The rest of the workflow continues.
- If its `error` port has **no** edge, the execution fails with that error.
- The execution spec defines the execution's final status when errors were handled.
- The value sent on the `error` port never contains secret values (connector spec §9).

### 5.4 Order of execution

The execution spec owns how execution runs. The format fixes the order, so that results are the same in both runtimes:

1. Nodes run **one at a time** (roadmap Phase 3 "sequential execution").
2. A node becomes ready when the node before it emits on the port that leads to it.
3. When several nodes are ready, the one that comes **first in the `nodes` array** runs first.
4. Nodes on a branch that wasn't taken are marked **skipped**, as are nodes after an `error` or `main` port that wasn't used.

## 6. The five MVP nodes

Fields marked **T** accept templates (§7). Their manifests are summarized in connector spec §6.4.

### 6.1 Manual Trigger (`core.manual-trigger`, version 1)

Starts an execution when the user asks: the Run button in the PWA, or the run command in the worker's command-line interface.

| Config field | Default | Meaning |
|---|---|---|
| `sampleInput` | `{}` | JSON value used when the user starts a run without giving any input. |

**Output `main`:** the run's input, the JSON value the user supplied, or `sampleInput`. It must not exceed the value size limit (§10).

### 6.2 HTTP Request (`core.http-request`, version 1)

| Config field | Default | Meaning |
|---|---|---|
| `method` | `GET` | `GET`, `HEAD`, `POST`, `PUT`, `PATCH` or `DELETE`. |
| `url` **T** | — | Must evaluate to an absolute `https:` or `http:` URL. `http:` needs `network.outbound`, so it works only in the worker (connector spec §6.2). |
| `query` | `{}` | Object of parameter name to value. Values **T**. Added to the URL, encoded. |
| `headers` | `{}` | Object of header name to value. Values **T**. Restricted (below). |
| `body` | `{ "type": "none" }` | `none`; `json` with `value` (any JSON, strings in it **T**); or `text` with `value` **T** and an optional `contentType`. Not allowed with GET or HEAD. |
| `responseFormat` | `auto` | `auto` (JSON if the response says it's JSON, otherwise text), `json`, `text` or `base64`. |
| `failOnHttpError` | `true` | If true, a status of 400 or above raises `HTTP_STATUS`. If false, it's returned on `main` like any other response. |
| `credential` | — | Reserved: `{ "ref": "<credential name>" }`. **Not accepted until the security spec is approved** (connector spec §12). |

**Output `main`:** `{ "status": <number>, "statusText": <string>, "headers": { <lower-case name>: <string> }, "body": <JSON, string or base64 string> }`.

**Header and parameter rules**, the same in both runtimes, so a workflow doesn't behave differently between them:
- Headers a browser won't let pages set are refused (`FORBIDDEN_HEADER`), such as `Host`, `Cookie`, `Origin`, `Content-Length` and any `Sec-` or `Proxy-` header. The full list follows the Fetch standard's forbidden request-header list.
- **Secrets are refused** (`SECRET_IN_DEFINITION`). A literal value in a header named `Authorization`, `Proxy-Authorization`, `X-API-Key`, `API-Key`, or any header or query parameter whose name contains `token`, `secret`, `password`, `apikey` or `api_key`, fails validation. The security spec sets the final list and adds the supported way to send credentials.
- Redirects are followed, up to 5.

**Errors:** `HTTP_STATUS`, `NETWORK_ERROR` (worker), `NETWORK_BLOCKED_OR_UNREACHABLE` (PWA), `INVALID_JSON`, `VALUE_TOO_LARGE`, `TIMEOUT`, `CAPABILITY_MISSING`, `CANCELLED`.

**Side effects:** none for GET and HEAD; external for the rest. When a POST, PUT, PATCH or DELETE fails after the request may have reached the server, the error's `outcome` is `uncertain` and it is not retried automatically.

### 6.3 Condition (`core.condition`, version 1)

Sends its input down the `true` or the `false` port, unchanged.

| Config field | Default | Meaning |
|---|---|---|
| `match` | `all` | `all`: every rule must hold. `any`: at least one must. |
| `rules` | — | 1 to 20 rules. Each is `{ "left": <value>, "operator": <name>, "right": <value> }`. `left` and `right` are any JSON value; strings in them are **T**. `right` is omitted for operators that take one value. |

**Operators:**

| Operator | Holds when | Types |
|---|---|---|
| `equals`, `notEquals` | The values are (not) equal. Deep equality, no type conversion: `1` does not equal `"1"`. | Any |
| `greaterThan`, `greaterOrEqual`, `lessThan`, `lessOrEqual` | Numeric or text comparison. Text compares by Unicode code point. | Both numbers, or both strings |
| `contains`, `notContains` | Text contains the other text, or an array contains an equal element. | String and string, or array and any |
| `startsWith`, `endsWith` | Text starts or ends with the other text. | Strings |
| `isEmpty`, `isNotEmpty` | `""`, `[]`, `{}` or `null` (or not). | Any |
| `isTrue`, `isFalse` | The value is the boolean `true` (or `false`). | Any |
| `exists`, `notExists` | The reference found a value (or didn't). | Any |

**Rules:**
- A comparison between the wrong types raises `TYPE_MISMATCH`, which the `error` port can handle. Conversion is never silent.
- If a template in a rule refers to something that doesn't exist, that side is **missing** instead of raising `REFERENCE_NOT_FOUND`. `exists` is false and `notExists` true for a missing value; every other operator is false. This lets a workflow test for optional fields.
- Pattern matching (regular expressions) is not in the MVP, because badly written patterns can hang an execution. It can come later with a safe engine.

### 6.4 Transform/JSON (`core.transform-json`, version 1)

| Config field | Meaning |
|---|---|
| `operation` | `build`, `parse` or `stringify`. |
| `template` | For `build`: any JSON value. Every string inside it, at any depth, is **T**. Object keys are not templates. |
| `source` **T** | For `parse`: must evaluate to a string. For `stringify`: any value. |
| `pretty` | For `stringify`: indent the output. Default `false`. |

**Output `main`:**
- `build`: the template with every template string evaluated (§7.2).
- `parse`: the JSON value the text holds. Raises `INVALID_JSON` if it isn't JSON.
- `stringify`: the value as JSON text.

### 6.5 Save File (`core.save-file`, version 1)

| Config field | Default | Meaning |
|---|---|---|
| `filename` **T** | — | The file's name. After evaluation: 1–200 characters, no `/` or `\`, not `.` or `..`, no control characters, not starting with `.`. Fails with `TYPE_MISMATCH` otherwise. |
| `content` **T** | — | What to save. |
| `format` | `text` | `text`: `content` must evaluate to a string. `json`: any value, saved as JSON text. `base64`: a base64 string, saved as the bytes it encodes. |
| `mimeType` | From the file extension, else `application/octet-stream` | Used by the PWA download. |
| `ifExists` | `rename` | Worker only: `rename` (adds ` (2)`, ` (3)` …), `overwrite` or `fail` (`FILE_EXISTS`). Ignored by the PWA, where the user chooses. |

**Where the file goes**, chosen by capability (connector spec §4.4):
- **Worker (`files.write.folder`):** into the output folder set in the worker's own settings. The workflow names only the file, never a folder, so it stays portable (§12).
- **PWA (`files.offer.download`):** the file is kept with the execution and offered as a download in the run's results, with a Save button. Tapping it opens the file, and the user saves it to Files (D-038, P-3). The node succeeds once the file is offered; the PWA can't know whether the user saved it. A button is used rather than starting the download automatically, because Safari may block a download that doesn't follow a tap. Increment 2 tests whether an automatic download works.

**Output `main`:** `{ "filename": <final name>, "bytes": <size>, "mimeType": <string>, "delivery": "folder" | "offered" }`.

**Errors:** `TYPE_MISMATCH`, `VALUE_TOO_LARGE`, `FILE_EXISTS`, `FILE_WRITE_FAILED`, `CAPABILITY_MISSING`.

## 7. Templates and references

This settles the decision log's open "expression and data-reference language" item (ADR-0004). It's deliberately small: it **reads** values and puts them in place, and nothing else. There are no operators, functions or code, so it can't run arbitrary code (architecture §8 rule 4; PRD §7) and needs no general parser (consistency review K-12). Comparisons are done by Condition's structured rules (§6.3) and reshaping by Transform/JSON (§6.4).

This choice is recorded in [ADR-0004](decisions/ADR-0004-workflow-template-language.md).

### 7.1 Syntax

A template is a string containing references in double braces:

```text
{{ <root>.<path> }}
```

| Root | Value |
|---|---|
| `input` | The value this node received on its `main` input. |
| `nodes.<node id>.output` | The value an **upstream** node emitted: on `main`, `true` or `false`, or the error object on `error`. |
| `vars.<name>` | A workflow variable (§8). |
| `workflow.id`, `workflow.name`, `workflow.version` | About this workflow. |
| `execution.id`, `execution.attemptId`, `execution.startedAt` | About this execution. `execution.id` is the permanent **Run ID**. `execution.attemptId` is the current **Execution Attempt ID**, which changes on each recovery (Notion Master Project Handover, "Execution Specification v0.2 review — six decisions approved (11 December 2026)", decision 3; execution spec §5). `startedAt` is ISO 8601 UTC. |

**Paths** continue with `.name` for an object field (letters, digits and underscores, not starting with a digit), `["any key"]` for other field names, and `[0]` for an array element. Spaces are allowed just inside the braces. A literal `{{` is written `\{{`.

Examples: `{{ input.body.items[0].title }}`, `{{ nodes.fetch_orders.output.headers["content-type"] }}`.

### 7.2 Evaluation

1. **A string that is exactly one reference** (`"{{ input.body }}"`) becomes the referenced value **with its own type**: an object stays an object, a number a number.
2. **A string mixing text and references** (`"Total: {{ input.count }}"`) becomes a string. Each referenced value is inserted as itself if it's a string, otherwise as compact JSON (`null` becomes `null`, an object `{"a":1}`).
3. Only fields marked **T** (`"x-nexus-template": true` in the config schema) are evaluated. Elsewhere `{{` is plain text, and validation warns about it (`TEMPLATE_NOT_ALLOWED`, a warning).
4. Templates are evaluated by the engine just before the node runs (connector spec §7 rule 2). After evaluation, the config is validated again against the node's config schema.

### 7.3 Checks before running

During validation, every template is parsed and checked:
- Syntax errors fail with `REFERENCE_INVALID`.
- `nodes.<id>` must name a node **on the path between the trigger and this node** (`REFERENCE_NOT_UPSTREAM`). Because MVP workflows are trees, such a node has always run before this one.
- `vars.<name>` must exist (`UNKNOWN_VARIABLE`).

Whether a path inside a value exists can only be known at run time.

### 7.4 At run time

- A reference to a path that isn't there raises `REFERENCE_NOT_FOUND`, naming the template and the missing part. The node fails, and its `error` port can handle it. (Condition is the exception, §6.3.)
- An upstream node always emitted on the port that leads here, because MVP workflows are trees. So `nodes.<id>.output` is always the value that came down this path: the error object if the path runs through that node's `error` port.

## 8. Variables

`variables` is an object of name to JSON value. Names follow the node-ID rules. Up to 50 variables, 64 KiB in total.

- Variables are **constants**. They can't be changed during a run. Variables that change are post-MVP (roadmap Phase 10).
- **No secrets.** The same name-based check as for headers applies (§6.2): a variable whose name suggests a secret fails with `SECRET_IN_DEFINITION`.

## 9. Validation

Validation runs on every save, import and run. It has three stages, and reports **every** problem it finds, not just the first.

| Stage | Checks | Needs |
|---|---|---|
| 1. Structure | The document against the workflow JSON Schema (`packages/schema`, JSON Schema draft 2020-12, checked with Ajv per ADR-0003) | Nothing else |
| 2. Workflow rules | Node types and versions known; each `config` against its node's config schema; graph rules (§5.2); trigger rule (§4.3); templates (§7.3); secrets and forbidden headers (§6.2); limits (§10) | The registered node manifests |
| 3. Runtime | Each node's `requires` and `requiresWhen` against the runtime's capability report (connector spec §5) | A capability report |

A workflow can be valid in stages 1–2 and still fail stage 3 in one runtime. For example, a workflow calling an `http:` address is valid, but can't run in the PWA. The PWA shows this before the user presses Run (PRD §6 criterion 7).

**Each problem** uses the connector spec's error shape, with `category` `validation` or `capability`, plus `path`, a JSON Pointer to the field at fault. Warnings use the same shape with `"severity": "warning"`; they don't block saving or running.

**Validation codes:**

| Code | Meaning |
|---|---|
| `SCHEMA_INVALID` | The document doesn't match the JSON Schema. `details` carries the schema error. |
| `SCHEMA_TOO_NEW` | The `schemaVersion` is newer than this engine understands. |
| `DUPLICATE_ID` | Two nodes or two edges share an ID. |
| `UNKNOWN_NODE_TYPE` | The node type isn't registered, such as `core.ai-generate` in the MVP. |
| `UNSUPPORTED_TYPE_VERSION` | The node type is registered, but not that version. |
| `CONFIG_INVALID` | A node's config doesn't match its config schema. |
| `TRIGGER_MISSING`, `TRIGGER_MULTIPLE` | Not exactly one trigger. |
| `EDGE_INVALID`, `UNKNOWN_PORT` | An edge names a missing node or port, or joins two outputs. |
| `INPUT_MULTIPLE_EDGES` | An input port has more than one edge. |
| `CYCLE` | The graph has a loop. |
| `UNREACHABLE_NODE` | A node can't be reached from the trigger. |
| `REFERENCE_INVALID`, `REFERENCE_NOT_UPSTREAM`, `UNKNOWN_VARIABLE` | A template problem (§7.3). |
| `SECRET_IN_DEFINITION` | A value looks like a secret (§6.2, §8). |
| `FORBIDDEN_HEADER` | A header no browser allows (§6.2). |
| `LIMIT_EXCEEDED` | A limit in §10 is exceeded. |
| `CAPABILITY_MISSING` | Stage 3: the runtime can't run a node. |
| `TEMPLATE_NOT_ALLOWED` | Warning: `{{` in a field that doesn't accept templates. |

## 10. Limits

Proposed MVP limits. The security spec may lower them.

| Limit | Value |
|---|---|
| Workflow document size | 1 MiB |
| Nodes per workflow | 100 |
| Edges per workflow | 200 |
| One node's `config` | 64 KiB |
| Templates per string | 50 |
| Path depth in a reference | 32 segments |
| Any value passed between nodes, as JSON | 10 MiB (`VALUE_TOO_LARGE`) |
| HTTP response body | 10 MiB (`VALUE_TOO_LARGE`) |
| File written by Save File | 10 MiB |

## 11. Versioning, migration and hashing

### 11.1 Schema versions

- `schemaVersion` is `<major>.<minor>`.
- A **minor** change only adds optional things. An engine reads any document of its major version whose minor is equal or lower. A higher minor fails with `SCHEMA_TOO_NEW`, because older engines refuse unknown fields (§3.2).
- A **major** change needs a migration function from each major to the next. Every migration has automated tests with before-and-after fixtures (roadmap Phase 2 acceptance).
- An engine never writes a document in an older schema version.

### 11.2 Workflow versions

- `version` starts at 1 and increases by 1 each time a changed workflow is saved. Saving without a change doesn't increase it.
- Each execution records the workflow `id`, `version` and definition hash it ran (architecture §6 rule 6), so history stays accurate after later edits.
- How many old versions a store keeps is set by the database spec.

### 11.3 Definition hash

The definition hash identifies what a workflow does:
- Take the document **without** `ui`, `meta` and `version`, so moving a node in the builder or re-saving doesn't change it.
- Serialize it with the JSON Canonicalization Scheme (RFC 8785).
- Hash with SHA-256, written as `sha256:` followed by lower-case hex.

RFC 8785 is short enough to implement in `packages/schema` without a new dependency. Both runtimes must produce the same hash for the same document; this is a conformance test.

### 11.4 Upgrading documents and nodes

- **Documents** in an older major version are migrated when opened or imported. The user is told, and the migrated document is saved as a new `version` only when the user saves it.
- **Nodes** on an older type version keep running on that version as long as the runtime has it. Moving to a newer type version uses the node type's migration function (connector spec §10) and is shown to the user, never silent.

## 12. Import, export and portability

- **Export** writes the workflow document exactly as stored, as UTF-8 JSON, file extension `.nexus.json`. It never includes execution data, credentials or secrets.
- **Import** validates the file (§9). If a workflow with the same `id` already exists, the user chooses: replace it (saved as its next `version`) or keep both (the import gets a new `id`).
- **Export and import are the only way to move a workflow between the worker and the PWA** in the MVP (architecture §7; D-017).
- **Portable by construction** (consistency review M-8): a workflow contains no device paths (Save File names only a file; the folder is the worker's setting) and no secret values (credentials are named references, §6.2). Anything device-bound lives in the runtime's settings.

## 13. Triggers per runtime

| Trigger | Node type | Node worker | PWA | Status |
|---|---|---|---|---|
| Manual | `core.manual-trigger` | Run command in the command-line interface, with optional JSON input | Run button, with optional JSON input | **MVP** |
| Schedule | Reserved: `core.schedule-trigger` | Needs `execution.scheduled`: only an always-on worker, so the VPS for the product owner | Never: no background execution (C-101) | ~~Post-MVP (roadmap Phase 10)~~ First-release direction on an eligible persistent runtime; representation open (§13.1, D-044) |
| Webhook | Reserved: `core.webhook-trigger` | Needs `network.inbound.public`: the VPS | Never | Post-MVP (roadmap Phase 10) |

A reserved type is not registered in the MVP, so using it fails with `UNKNOWN_NODE_TYPE`.

### 13.1 Reconciled trigger direction (11 December 2026)

The product owner approved manual and scheduled triggers for the first-release direction (Notion Handover Group Q and architecture readiness Section F; D-044). This supersedes the "Post-MVP" status of Schedule in the table above. Webhook stays staged.

- **One logical trigger per workflow.** Manual or Schedule. The five initial node types stay as they are; Schedule does **not** become a sixth initial node by default.
- **Representation open.** A dedicated `core.schedule-trigger` node (the reserved name above), a generalized trigger configuration, or a durable schedule registration outside the graph. The choice belongs to a later specification, with migration rules for existing documents.
- **Where schedules run.** Only on an eligible, available, authorized **persistent runtime** (macOS, Windows or a user-owned server). The PWA never promises background scheduling (C-101). If no eligible runtime is available, the workflow's missed-occurrence policy applies and the user is told.
- **Trigger ownership is separate from execution ownership.** The runtime that holds a schedule raises a durable run request; it isn't automatically entitled to execute the run, which is assigned under the runtime selection rules (architecture §15.2).
- **Stable occurrence identity.** Each occurrence has a stable identity and is persisted **before** a durable run request is created.
- **Duplicate protection.** One active trigger owner or registration per schedule, or an equivalent proven mechanism. No exactly-once promise across external systems.
- **Time zones.** An explicit, user-selected IANA time zone, with defined daylight-saving behaviour (skipped and repeated local times). A device time-zone change never silently changes what a schedule means.
- **Missed occurrences.** Skipped by default. Catch-up is user-configurable and bounded. Age, count, coalescing, expiry and notification rules are open.
- **Overlap.** A new scheduled run queues behind a running one by default. Parallel runs need explicit opt-in and proven isolation, resource, ownership and side-effect safety.
- **Visibility.** Show the trigger source, enabled state, next occurrence, last run, missed occurrences, pending requests, failures and the responsible runtime.
- **Not selected:** scheduler implementation, schedule syntax, storage, and every number above.

## 14. What a workflow needs

A workflow's requirements are **worked out from its nodes**, never declared separately, so they can't disagree with them. For a given workflow the engine can list:
- the capabilities it needs: for each node, the alternatives in `requires` plus any `requiresWhen` that applies;
- the permissions it asks for (connector spec §6.3);
- whether it runs in a given runtime, and if not, which node and capability stop it.

The PWA shows this list with the workflow. The command-line interface prints it with `validate`.

## 15. Tests that this spec requires

`packages/schema` and `packages/testing` will hold shared fixtures. The testing standards set the full rules. This spec requires:

1. **Valid fixtures** that load, validate, serialize and load again unchanged, including the §3.1 example (roadmap Phase 2 "serialized and restored").
2. **Invalid fixtures,** at least one per validation code in §9, each checked for the expected code and `path` (roadmap Phase 2 "actionable errors").
3. **Graph fixtures** for branching, error ports, skipped branches and execution order (§5). These are the format part of architecture proof 5 (D-039).
4. **Template fixtures** for every rule in §7, including type keeping, missing paths and escaping.
5. **Node fixtures** for every operator and option in §6.
6. **Migration fixtures** for every migration function (§11).
7. **Hash fixtures** checked in both runtimes (§11.3). Together with item 3, these are part of architecture proof 6.

## 16. Independence from the user interface

- The document is the only definition of a workflow. The builder reads and writes it, and the engine never reads `ui`.
- All three builder levels (Simple Builder now; Visual Canvas and Advanced Editor later) edit the same document (roadmap Phase 8 design rule; PRD §5.2).
- A workflow can be written by hand, validated and run with the worker's command-line interface, without the PWA.

## 17. Open items

| # | Item | Owner |
|---|---|---|
| W-1 | ~~Approve the template language and structured Condition rules~~ Resolved: ADR-0004 | Resolved |
| W-2 | How credentials are supplied and stored; until then HTTP Request takes none | SECURITY-SPEC |
| W-3 | Final secret-name list and size limits | SECURITY-SPEC |
| W-4 | Retry, final execution status after handled errors, and recovery | EXECUTION-SPEC |
| W-5 | Whether the PWA can start a Save File download automatically, or keeps the Save button | Increment 2 test |
| W-6 | How many old workflow versions are kept | DATABASE-SPEC |

## 18. Approval

| Field | Value |
|---|---|
| Reviewed by | Product owner |
| Approved on | 8 December 2026 |
| Changes requested | None |

Approved as written (D-041). Further changes follow change control.

**Reconciliation, 11 December 2026.** §4.2 (retry ceiling note), §4.3 and §13.1 (trigger direction) were added for the approved decision D-044. Nothing else changed; the five-node format, templates and validation stand.
