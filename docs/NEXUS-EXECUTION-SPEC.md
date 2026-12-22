# NEXUS Execution Specification

**Status:** **Approved** v1.0 (12 December 2026, D-048). Items labelled Proposed or Open inside it keep that label until separately decided. Was Draft v0.1. Under D-042 this document must satisfy the approved execution behaviour recorded in the Notion Execution Specification. Where the two differ, Notion governs. Only the items marked **Approved** below bind, and only because the product owner approved them in the canonical Notion sources. Everything marked **Proposed** or **Open** is a proposal or an unresolved question, not an instruction.  
**Date:** 12 December 2026  
**Scope:** How a workflow run is executed by one runtime: identity, run and node states, the execution protocol, durability points, ownership of a run, side effects and retries, cancellation, timeouts, capability checks, interruption and recovery, duplicate submissions and resource limits. It doesn't define the database schema (database spec), credentials, threat model or AI-provider authentication (security spec), the AI Supervisor's policy rules, or how runtimes are registered and selected (architecture §15).

**Sources** (approved items are cited to these; no private links are kept in this repository):
- Notion Execution Specification v0.2, Draft: its 11 December 2026 reconciliation overlay ("approved execution and architecture behaviour"), §12 historical decision intake (EX-01 to EX-16), §17 (product behaviour approved 8 December 2026), §18 (EX-05) and §19 (EX-01 ask-before-resuming);
- Notion Master Project Handover:
  - "Execution lifecycle technical decisions", T1–T5 (approved 10 December 2026);
  - "Side effects, retries, and reconciliation", R1–R4 (approved 10 December 2026);
  - "Cancellation, timeout, and capability-loss decisions" (EX-11, timeout, EX-12, capability loss; approved 10 December 2026);
  - EX-14 and EX-15 (approved 10 December 2026); EX-13 local-first retention (approved 11 December 2026);
  - EX-02 state model (approved 8 December 2026);
  - Group B "Database and persistence architecture";
  - "Execution Specification v0.2 review — six decisions approved (11 December 2026)", recorded 12 December 2026; cited below as **ESR-1** to **ESR-6**;
- GitHub: decisions D-042 to D-045; architecture §6 and §15; workflow spec §4.2, §5.3, §5.4 and §13.1; connector spec §7, §8, §9 and §16; engineering rules §6, §7 and §8.

**Related:** [`NEXUS-WORKFLOW-SPEC.md`](NEXUS-WORKFLOW-SPEC.md) (the document being run), [`NEXUS-CONNECTOR-SPEC.md`](NEXUS-CONNECTOR-SPEC.md) (node manifests, side-effect and idempotency declarations, normalized errors), [`NEXUS-ARCHITECTURE.md`](NEXUS-ARCHITECTURE.md) (runtimes, stores, authority domains), [`NEXUS-PLATFORM-CONSTRAINTS.md`](NEXUS-PLATFORM-CONSTRAINTS.md).

**Replaces:** an earlier unreviewed GitHub draft of this file, written before D-042 to D-045. That draft selected mechanisms that are now open (a 30-second lease, fencing token details, a retry range of 1–5, worker/PWA-only runtimes) and used a different state vocabulary. It is not carried forward. Appendix A lists what changed.

---

## 1. How to read this document

Each rule carries one of three labels:

| Label | Meaning |
|---|---|
| **Approved** | The product owner approved this behaviour or direction in Notion. The source is named. Approving a behaviour isn't approving its implementation (D-042; decision log intro). |
| **Proposed** | A technical proposal in this draft or in the Notion draft. It needs review and approval before anyone builds it. |
| **Open** | Not decided. Listed in §15. Don't infer an answer. |

No implementation, dependency, schema or mechanism is approved by this document.

## 2. Summary

- Every run has a permanent **Run ID**. Each execution period, including each recovery, has its own **Execution Attempt ID**. Node attempts and operation records have their own IDs and link back (**Approved**, T1).
- A run moves only through **explicit, allowed transitions**. `interrupted` needs inspection. `needs_attention` never moves on its own (**Approved**, T2).
- State is **persisted before it matters**: before each node, before each side effect, after each node, before finalizing. If persistence fails, the next node doesn't start (**Approved**, T3).
- **Side effects are recorded before dispatch** and classified afterwards as not dispatched, dispatched, succeeded, known failure, uncertain, or cancelled before dispatch (**Approved**, R1).
- **At most two automatic retries** after the first attempt, transient failures only, and only when repeating is proven safe. Uncertain outcomes are reconciled or handed to the user, never retried blindly. AI can't override this (**Approved**, R2–R3).
- **Recovery asks first.** NEXUS inspects an interrupted run, explains it, and resumes only from a compatible safe checkpoint after the user approves that exact plan (**Approved**, EX-01, T4–T5).
- **One authoritative owner per run.** Active runs don't move between runtimes in the first release (**Approved**, D-044; architecture §15).

## 3. Terms

| Term | Meaning |
|---|---|
| Run | One request to execute one immutable workflow version. It keeps its Run ID for life. |
| Execution Attempt | One period during which a runtime advances a run. The first execution is attempt 1. Each recovery creates a new attempt under the same Run ID; earlier attempts are kept unchanged (T1). |
| Node attempt | One try at running one node within an execution attempt, including automatic retries. |
| Operation | A potentially side-effecting action started by a node, such as an HTTP mutation or a file write (connector spec §8). |
| Operation record | The durable record of an operation's intent and outcome. |
| Checkpoint | Persisted state that shows what work is complete and what may safely happen next. It doesn't prove that an in-flight external operation completed (T3). |
| Run owner | The single runtime authorized to advance a run (architecture §15.1; engineering rules §7.5). |
| Uncertain outcome | An operation may have taken effect, but the runtime can't prove whether it did. |
| Reconciliation | Deliberately establishing an operation's real outcome before continuing or retrying (R4). |
| Submission identity | The identity of one user request to start a run, used to catch accidental duplicates (EX-14). |

## 4. Scope and boundaries

### 4.1 In scope for the first release (Approved)

- Sequential execution of the approved workflow format: one node at a time, ties broken by `nodes` array order, untaken branches skipped (workflow spec §5.4).
- Manual and scheduled triggers (D-044). Scheduling belongs to an eligible persistent runtime; the PWA never promises background schedules (overlay; workflow spec §13.1).
- One authoritative owner per run, in its own store (architecture §6 rule 4; §15.1).
- Assignment of **new** runs to an eligible, explicitly enabled runtime, staged after reliable single-runtime execution (D-044; architecture §15.2). Selection is outside this spec.

### 4.2 Explicitly not promised (Approved)

- Exactly-once delivery or exactly-once side effects on arbitrary external systems.
- Transfer of an active run between runtimes, or automatic coordinator failover.
- Always-on or guaranteed background execution from the iOS/iPadOS PWA.
- Automatic retry of uncertain outcomes or of dispatched non-idempotent operations.
- That every in-flight node can safely resume after a restart.
- Webhooks and public inbound triggers (staged later).

## 5. Identity (Approved, T1)

1. A run has one permanent logical **Run ID**, created when the request is accepted.
2. Every execution period gets a new **Execution Attempt ID**, linked to the Run ID. Recovery never reuses or overwrites an earlier attempt.
3. Node attempts and operation records have their own IDs and link to their run and execution attempt.
4. An intentional "run again" creates a **new** Run ID (EX-14).
5. **In templates and node code** (ESR-3): the template value `execution.id` is the Run ID. The Execution Attempt ID is exposed separately, as `execution.attemptId` in templates (workflow spec §7.1) and `NodeContext.attemptId` in the node contract (connector spec §7).

**Open:** ID format, generation and ordering properties (database spec).

## 6. Run lifecycle

### 6.1 Run states (Approved: T2, overlay, EX-02 and D-046)

| State | Meaning |
|---|---|
| `queued` | Request accepted and durably recorded; no runtime has started it. |
| `starting` | A runtime has claimed it; workflow, version, capabilities, permissions and store are being validated. |
| `running` | The sequential scheduler is advancing nodes. |
| `succeeded` | All required work finished successfully under the approved error-handling direction (§6.4). |
| `failed` | Execution stopped because of a failure it can't continue past. |
| `cancelled` | Cancellation finished and no unresolved side effect remains. |
| `interrupted` | The runtime stopped or lost authority before a known outcome. Needs inspection. |
| `needs_attention` | An outcome or recovery decision can't be resolved safely by automation. |
| `on_hold` | Safely parked while diagnosis, a manual fix or another recovery decision is pending. It doesn't occupy the runtime's active runner. |
| `recovering` | An authorized recovery action is being carried out and its postconditions checked. |
| `awaiting_approval` | A specific recovery or resume plan is waiting for the user's explicit approval. |

`waiting` is **not part of the first release** (ESR-1). T2 had listed it as reserved for a future wait primitive; no wait mechanism is approved.

**Decided (ESR-1, approved 11 December 2026; D-046, 12 December 2026):** the product owner kept the three EX-02 states `on_hold`, `recovering` and `awaiting_approval` (approved 8 December 2026) alongside the eight states listed by T2 and the 11 December overlay. The run-state model therefore has these eleven states.

**Run isolation (Approved, EX-02):** a run parked in `on_hold` releases the single active runner for its store, so a separate new run can start from its beginning. Each run keeps its own identity, checkpoints, node attempts, operation records and history. This doesn't allow parallel execution on one runner. A new run is still blocked or warned when it could duplicate an unresolved external side effect or conflict with a protected resource.

### 6.2 Transition rules (Approved)

- Only explicitly allowed transitions may happen (T2).
- `interrupted` requires inspection before recovery. It returns to execution only after a compatible checkpoint, safe ownership, operation reconciliation and explicit user approval are established (T2, EX-01), through `awaiting_approval` and `recovering` (§6.3).
- `needs_attention` has no automatic transition. Resolution and any later recovery need an auditable decision and explicit user approval (T2).
- `cancelled` isn't confirmed while an in-flight side effect is unresolved (T2, EX-11).
- An earlier terminal or interrupted record is never overwritten to make history look uninterrupted (T5).

### 6.3 Transitions (Approved direction, EX-02 and D-046; guards Proposed)

| From | Allowed next states | Guard (Proposed) |
|---|---|---|
| `queued` | `starting`, `cancelled` | A runtime claims the persisted run; or cancellation is accepted before any node starts. |
| `starting` | `running`, `failed`, `cancelled`, `interrupted` | Validation passes and the initial checkpoint is persisted; or validation fails; or cancellation is accepted before execution begins; or the runtime is lost before the initial checkpoint (**Approved, D-055**, 13 December 2026). |
| `running` | `succeeded`, `on_hold`, `failed`, `cancelled`, `interrupted`, `needs_attention` | No required work or unresolved operation remains; or a failure needs diagnosis or a recovery decision; or an unhandled failure stops the run; or cancellation is acknowledged with every effect known; or runtime loss; or an outcome can't be established. |
| `on_hold` | `recovering`, `awaiting_approval`, `failed`, `cancelled` | A policy-authorized low-risk recovery starts; or a plan needs the user; or the user or policy closes the run; or the user separately requests a safe cancellation. |
| `recovering` | `running`, `on_hold`, `failed`, `needs_attention` | Postconditions verified; or recovery didn't work and the run is parked again; or it can't continue; or an uncertain effect appears. |
| `awaiting_approval` | `recovering`, `on_hold`, `needs_attention` | The user approves that exact plan; or declines or withdraws approval (the run is parked, nothing else is authorized); or the situation becomes unsafe. |
| `interrupted` | `awaiting_approval`, `needs_attention` | Inspection finds a safe, compatible checkpoint and a plan to propose; or it finds an uncertain effect or an incompatible checkpoint. |
| `needs_attention` | `on_hold`, `failed` | Only through an auditable user decision; never automatically (T2). |

- A recovery that continues the run starts a **new Execution Attempt** under the same Run ID (T1). The route `interrupted` → `awaiting_approval` → `recovering` → `running` is how T2's "return to starting after explicit approval" is carried out.
- A stale or materially changed plan is reassessed and approved again (T5).
- `succeeded`, `failed` and `cancelled` are terminal.
- **Open:** exact event guards, atomic persistence of each transition, and timeouts for `on_hold` and `awaiting_approval` (OQ-2).

### 6.4 Node states and handled errors

**Proposed** node states: `pending`, `ready`, `running`, `succeeded`, `failed`, `skipped`, `cancelled`, `needs_attention`. A branch not taken is `skipped`, never `failed`.

**Approved** (EX-03 B, 8 December 2026; ESR-4, 11 December 2026):
1. Automatic retries (§10.4) run first. The node's `error` route is taken only after its last attempt fails.
2. That node ends `failed`. The run continues down the error route (workflow spec §5.3) and may end `succeeded`, with a visible **"succeeded with handled errors"** flag.
3. With no `error` edge, the run fails (workflow spec §5.3).

**Open:** the UI detail of how the flag and the failed node are shown (OQ-3).

## 7. Execution protocol (Approved behaviour; steps Proposed)

The order below implements the approved durability and capability rules. Exact transactions and method signatures belong to the database spec.

1. **Accept.** Receive a request for a workflow ID and an immutable version. Check the submission identity for an accidental duplicate (§13).
2. **Persist the run.** Create the Run ID, the immutable workflow reference, trigger metadata and state `queued` **before any node can run** (T3).
3. **Claim.** The owning runtime claims the run under its single-runner guard (§9) and creates an Execution Attempt (`starting`).
4. **Validate.** Check the workflow document, node types and versions, graph, templates, limits, permissions and the runtime's capability report (EX-12 point 1). On failure, `failed`.
5. **Schedule.** One node at a time, in `nodes` array order (workflow spec §5.4).
6. **Before each node:** persist the node's readiness and attempt (T3) and re-check its required capabilities (EX-12 point 2). If either fails, don't start the node.
7. **Before each side effect:** persist the operation intent (T3; connector spec `recordOperation`) and, where capability or configuration may have changed, re-check capability (EX-12 point 3). No intent, no dispatch.
8. **Run the node** with its pinned type version, resolved config, input, adapters, abort signal and redacting logger (connector spec §7).
9. **After the node:** validate the output against the manifest, then persist the result, operation outcome, node state and next checkpoint **before** another node starts (T3).
10. **After a branch decision:** persist it before dependent nodes are scheduled; mark untaken branches `skipped` (T3).
11. **Finalize:** persist the final state before publishing it to the UI (T3).

A persistence failure stops dispatch. It must not be reported as a node failure or followed by an unrecorded side effect (T3; overlay).

## 8. Durability (Approved, T3; Group B)

### 8.1 Required durability points

1. After run creation, before the first node.
2. Before each node dispatch.
3. Before every local or external side effect, including the durable operation intent.
4. Immediately after each node returns, before another node starts.
5. After a branch decision, before dependent nodes are scheduled.
6. After a cancellation request and after its acknowledgement.
7. Before the final state is published.

In the PWA every step is a durability point, because the app can be suspended between steps (architecture §6 rule 1; C-103).

### 8.2 Persistence direction (Approved, Group B; EX-04 B; architecture §15.4)

- One shared logical persistence contract with separate runtime adapters: IndexedDB in the PWA, SQLite in persistent runtimes.
- The Node SQLite adapter's library is `better-sqlite3`, **adopted (D-057, 13 December 2026)** after its EX-05 tests passed on Linux, macOS and Windows (proof G1-1). It's installed without install scripts. Adding it to product code follows the normal implementation approval.
- Runs, attempts, node attempts, operation records and checkpoints/events are logically distinct. Execution event history is append-only evidence; current run state is a projection of it.
- Critical state transitions are atomic. Operation intent is persisted before dispatch, and evidence and results before advancing.
- Artifacts are stored separately from the execution records.
- If critical persistence fails, consequential work stops. Storage-full behaviour must keep the records needed to reconcile active or uncertain operations (EX-15).
- No raw credentials, secrets or authorization material in any execution record, event or log.

**Open:** schema, transaction boundaries, durability settings, migration mechanics, storage-full mechanism, IndexedDB crash durability (database spec; Gate 1 proofs).

### 8.3 Logical store capabilities (Proposed)

Each adapter must offer the equivalent of: create a run with an immutable workflow reference; read a run and its latest checkpoint; claim and release the runner guard; persist a node transition and attempt; create an operation intent; record an operation outcome or uncertainty; persist an output or artifact reference; record a cancellation request and acknowledgement; finalize or mark a run interrupted or needs-attention; list run history. This is a requirements list, not an API.

## 9. Ownership and concurrency

### 9.1 Approved

- **One authoritative owner and one execution journal per run** (D-044; architecture §15.1; engineering rules §7.5). Another runtime may hold a replica, but only the owner advances the run.
- Only one engine instance advances runs against a given store at a time (architecture §6 rule 4).
- The installed PWA and a Safari tab are separate stores, not two clients of one queue (C-114).
- Active runs aren't transferred between runtimes in the first release. Capability loss doesn't authorize migration (D-044; capability-loss decision A).
- A lease alone doesn't prove an old owner stopped; stale owners must be rejected (engineering rules §6.8).
- Selected local-guard directions (8 December 2026, technical details open): **PWA**: a combined approach built around Web Locks (EX-06 C). **Node worker**: a process-level lock plus fencing (EX-07 C). **Mechanism Approved (D-056, 13 December 2026):** an exclusive lock held for the life of the process; a durable owner generation; every journal write fenced on that generation in the same transaction; and an owner check right before any side effect is dispatched. Proved in G1-5 ([`proofs/g1-5-ownership`](../proofs/g1-5-ownership/README.md)).

### 9.2 Open

- Lock scope and naming, tab and suspension behaviour, and reacquisition in the PWA. *Built in Gate 3a Phase 2 from the plan's recommendations, for the owner's review (D-087; [report](NEXUS-GATE-3A-PHASE-2-REPORT.md) §3).*
- ~~How fencing is implemented for the worker~~ Decided (D-056); only the lock-retry window and the exact schema remain (database spec).
- Coordinator lease, fencing, election and split-brain prevention for multi-runtime assignment (architecture §15; decision log open technical decisions).
- How quickly runtime loss is detected and when `running` becomes `interrupted`.

No mechanism, duration or token format is selected by this draft.

## 10. Side effects, retries and reconciliation

### 10.1 Declarations (Approved, connector spec §8)

The engine uses each node's declared `sideEffects` (`none`, `local`, `external`, `config-dependent`) and `idempotency` (`inherent`, `key-supported`, `none`, `not-applicable`). It never infers that an HTTP request is safe to repeat from its method alone (R2).

### 10.2 Operation outcomes (Approved, R1)

| Outcome | Meaning |
|---|---|
| Not dispatched | Evidence proves the action never began and couldn't have reached its destination. |
| Dispatched | The action may have reached its destination. Dispatch alone doesn't prove success. |
| Succeeded | Completion is confirmed by reliable evidence. |
| Known failure | Failure is confirmed and no side effect is unresolved. |
| Uncertain | The action may have taken effect; the result can't be established. |
| Cancelled before dispatch | Cancellation was confirmed before the action could begin. |

The durable intent step before dispatch (named `prepared` in the Notion draft) stays, and must not be confused with "dispatched". A timeout or lost response is never proof of non-dispatch or failure (R1).

**Proposed:** persisted operation states `prepared` → `dispatched` → `succeeded` | `failed_known` | `uncertain`, plus `cancelled_before_dispatch` from `prepared`. **Open:** whether more states are needed (response received, reconciliation pending, user-resolved).

The connector spec's error `outcome` field (`none`, `uncertain`, `applied`) is how a node reports what it knows (connector spec §9). How each value maps to the outcomes above is **Open** (OQ-6).

### 10.3 Retry eligibility (Approved, R2)

| Situation | Automatic retry? |
|---|---|
| Proven not dispatched | Allowed, under the bounded policy. |
| Dispatched and proven idempotent | Allowed only when the connector declaration and operation evidence establish safety and the bounded policy permits it. |
| Dispatched and non-idempotent | Never. |
| Uncertain | Never. Reconcile first; if still unresolved, pause and ask the user. |

AI or model output can't override these rules (R2; EX-02). R1–R4 take precedence over the workflow and connector specifications (ESR-2). A connector's `inherent` idempotency is only a hint and still needs R2 evidence; an HTTP method alone never makes an action safe to retry (ESR-2).

### 10.4 Bounded retry policy (Approved, R3)

- At most **two automatic retries after the initial attempt** (three attempts in total), only where eligibility is proven.
- Exponential backoff and a maximum total retry window.
- Only explicitly classified **transient** failures. Never permanent, validation or permission failures.
- A connector or node may set a stricter limit, never a looser one. Not every connector must support retries.
- The cap also covers **side-effect-free nodes**. They need no reconciliation, but still get at most three attempts (ESR-2).
- **Backoff is engine-owned** (ESR-2). A workflow can't set its own delay.

**Open:** backoff values, the total retry window and the transient-error taxonomy, per connector and platform (OQ-4). The workflow setting `retry.maxAttempts` is capped at **3 total attempts** (ESR-2; workflow spec §4.2). Only one question is left: whether larger values are rejected at validation or capped (OQ-5).

### 10.5 Uncertain outcomes and reconciliation (Approved, R4; EX-10)

When an outcome is uncertain:

1. Persist the operation as uncertain.
2. Stop scheduling dependent nodes.
3. Reconcile using reliable evidence:
   - **HTTP and integrations:** a destination-side record or status lookup, or a verified idempotency-key result where supported.
   - **Files:** verify file identity and the relevant path and content metadata; never silently create a duplicate or overwrite.
   - **Other integrations:** a supported status or lookup operation.
4. If reliable evidence can't establish the outcome, mark the run `needs_attention` and keep it paused for the user. Don't guess, claim success, or retry blindly.
5. Record the evidence, the reconciliation decision and any user resolution against the original operation.

The workflow spec's rule stands: a POST, PUT, PATCH or DELETE that may have reached the server and then fails is uncertain and isn't retried automatically.

### 10.6 Save File (Approved behaviour, D-038, ESR-6 and connector spec §8; mechanism Open)

Save File is a local side effect and is recorded before it acts.

- **PWA:** it hands a file to the user (`files.offer.download`). The node **succeeds once the file is offered**; no reconciliation is needed (ESR-6).
- **Persistent runtime:** it writes to the configured output folder. A lost acknowledgement after the write is an uncertain local outcome. How duplicates and overwrites are avoided (for example write-then-rename) is **Open** (database spec and platform proofs).

## 11. Interruption and recovery (Approved, EX-01, T4, T5)

### 11.1 Interruption

A run can be interrupted by app suspension, process exit, device shutdown, a crash, lost storage access, or capability loss. On startup, a runtime inspects its persisted runs and operation records before doing anything else. It never assumes a node kept running after runtime loss, and never replays an operation whose outcome may be uncertain.

### 11.2 Recovery: ask before resuming

1. **Inspect** the interrupted run using checkpoints, node attempts, operation records, runtime state and event history.
2. **Verify** (T4): the immutable workflow and node versions, required outputs and artifacts, branch and graph progress, operation outcomes, runtime ownership, and required capabilities and permissions.
3. **Explain** what completed, what didn't start, which effects are uncertain, the proposed checkpoint, the next actions, and any changed capabilities or permissions (T5).
4. If any effect is uncertain, **reconcile** first (§10.5). If a critical condition can't be established, pause (`needs_attention`).
5. If continuing is safe, **ask**. Resuming always needs the user's explicit approval, even when the AI Supervisor judges it low risk (EX-01; EX-02).
6. Approval **binds to that exact plan and checkpoint**. A materially changed plan needs fresh approval (T5).
7. After approval, continue the **same Run ID** from the last compatible safe checkpoint in a **new Execution Attempt**. Completed work isn't repeated just because the runtime restarted.
8. **Append**, never rewrite: inspection evidence, diagnosis, the user's decision, the recovery attempt and its outcome. Dedicated operation records stay necessary; an event log alone isn't enough to settle side-effect outcomes (EX-01).

In state terms: inspection happens while the run is `interrupted`; asking is `awaiting_approval`; the approved recovery is `recovering`, in a new Execution Attempt, then `running` (§6.3).

If diagnosis fails or the AI provider is unavailable, the run stays safely stopped and the limitation is reported (EX-01 unknown-failure extension).

**Open:** the safe-checkpoint compatibility rules, how approval is persisted and bound, and the recovery event model (OQ-7).

## 12. Cancellation, timeouts and capability checks

### 12.1 Cancellation (Approved, EX-11 A)

1. Persist the cancellation request; stop scheduling new nodes.
2. Signal the active node through its abort signal.
3. Wait for a safe acknowledgement or a bounded shutdown decision.
4. Persist whether the node stopped before dispatch, after a known result, or with an uncertain side effect.
5. Mark `cancelled` only when no side effect is unresolved. Otherwise `needs_attention`; if runtime loss prevents a known outcome, follow §11.

A cancellation request isn't proof that execution stopped. The UI shows "cancellation requested" separately from "cancelled".

### 12.2 Timeouts (Approved, timeout decision A)

Each node type has its own default and maximum timeout, enforced through the abort signal and reported as a normalized `TIMEOUT` error. A timeout doesn't prove the operation had no effect; for side-effecting operations, check the operation record and reconcile before retrying or continuing. **Open:** values and per-platform enforcement.

### 12.3 Capability and permission checks (Approved, EX-12 A)

Capabilities are checked at three points: during validation before execution; immediately before each node is dispatched; and immediately before a consequential side effect when capability or configuration may have changed. Capability (the runtime **can**) and permission (the user **may**) stay distinct, and capability never grants permission. If a capability is missing before dispatch, the node doesn't start (`CAPABILITY_MISSING`).

### 12.4 Capability loss during execution (Approved, decision A)

Stop affected work safely where possible; keep the last verified checkpoint and the current owner; reconcile any uncertain operation; don't migrate the run. Then decide whether the node can safely resume, wait, fail, or needs the user. BYOI fallback applies only to new work.

## 13. Duplicate submissions and resource limits

### 13.1 Duplicate submissions (Approved, EX-14 A)

- Protect against accidental repeats of the **same submission**: rapid repeated taps, and reload or resubmission where the request identity survives.
- Deduplicate by submission identity, **not** by workflow ID. A workflow that is already running doesn't block an intentional new run.
- Offer a clear "run again" path that always creates a new Run ID.

**Open:** the identity or fingerprint, scope, protection window, persistence across reloads, and concurrency behaviour. No numeric window is chosen.

### 13.2 Resource limits (Approved, EX-15 A)

Layered limits, user-configurable inside platform safety bounds where supported: maximum workflow duration; node default and maximum timeouts; per-runtime concurrency; memory and resource limits where the platform can measure them reliably; bounded output and artifact sizes; storage-health checks with protection for essential execution records. Work doesn't start or continue when persistence can't be made reliable. NEXUS discloses limits it can only estimate or can't enforce.

**Open:** every number, per-platform enforcement, the storage reserve, near-full behaviour, override ceilings. Any limit with cost, security or privacy impact needs separate approval.

## 14. Data, privacy and the AI Supervisor

### 14.1 Retention and privacy (Approved, EX-13; overlay)

- Execution history and user data are local-first on the owning runtime, with separate retention controls per category (execution history, diagnostics, workflow definitions, outputs and artifacts, AI memories).
- Records needed to reconcile active or uncertain runs are protected from deletion until resolved.
- Backup and sync are separate, optional capabilities. Sync never transfers run ownership, permissions, credentials or device-bound secrets.
- Outputs are validated against the manifest before they're stored or passed on. External responses are untrusted data, never instructions. Logs redact credentials, tokens, authorization headers and configured sensitive fields.

**Open:** defaults, export and deletion semantics, storage design (database and security specs; Level 3 where security or privacy changes).

### 14.2 Credentials (Approved boundary, EX-16)

No general-purpose workflow credential vault. EX-16 approves only a dedicated AI-provider authentication scope for security-design review. Raw credentials and trust material stay out of AI context and out of ordinary workflow, history, log and export data. Safe AI-provider authentication from the iOS/iPadOS PWA is an **open feasibility blocker**; the browser-secret rule isn't relaxed to work around it (engineering rules §8.5).

### 14.3 The AI Supervisor's place in execution (Approved direction, 8 December 2026)

- The AI Supervisor is **event-triggered**: unexpected failures, timeouts, interruptions, uncertain outcomes, capability loss, invalid output. Normal execution and deterministic branches don't invoke it. An error already handled by an explicit error path stays deterministic.
- It diagnoses with bounded, read-only evidence and **recommends**. A deterministic Policy Engine **authorizes**. The execution engine performs only authorized actions. The Supervisor never mutates execution records, runs tools directly, or grants itself permission.
- Automatic continuation after a failure is allowed only for an explicitly allowlisted, bounded, low-risk action that policy authorizes and whose postconditions are verified (EX-02 low-risk continuation A). In state terms: `running` → `on_hold` → `recovering` → `running`. This never applies to resuming an interrupted run (§11.2 step 5) or to uncertain side effects.
- Unknown or unclassifiable failures fail closed: stop safely, keep the evidence, report facts and unknowns separately.

The product and commercial EX-02 decisions (T01–T78 and R79–R88) move out of the Execution Specification into the PRD / product decision register (ESR-5). T34–T54 stay future options under BYOI (D-043). This spec keeps only the execution-relevant safety rules above, plus those referenced elsewhere: EX-01 ask-before-resuming (§11.2), uncertain effects never retried (§10), policy authorizes (§14.3), and fail-closed unknown failures. The Supervisor's risk tiers, policy rules and approval behaviour belong to a separate AI supervision and policy specification, not yet written.

## 15. Open questions

| ID | Question | Owner |
|---|---|---|
| OQ-1 | ~~Do `on_hold`, `recovering` and `awaiting_approval` remain in the run-state model?~~ **Settled:** the EX-02 eleven-state model is adopted and `waiting` isn't in the first release (ESR-1; D-046). | Closed |
| OQ-2 | `on_hold` now exists (ESR-1). Its exits, like the others, follow the EX-02 transition direction (§6.3) but aren't final. `starting` → `interrupted` decided (D-055). Remaining: exact event guards, atomic persistence of each transition, and timeouts for `on_hold` and `awaiting_approval`. | This spec, database spec |
| OQ-3 | *Product side settled (ESR-4):* retries first, then the error route; the node ends `failed`; the run may end `succeeded` with a "succeeded with handled errors" flag. Remaining: UI detail. | UI |
| OQ-4 | Backoff values, total retry window and transient-error taxonomy per connector and platform. **First-release defaults decided (D-075):** 1 s then 2 s, 30 s total; temporary means the connection failed before anything was sent, or 408, 429, 500, 502, 503 or 504; `Retry-After` honoured within the window. Tunable per connector, never above R3. | This spec, connector spec |
| OQ-5 | *Settled (ESR-2):* workflow `retry.maxAttempts` is capped at 3 total attempts. **Decided (D-073):** larger values are rejected at validation, with a structured, explained error (Gate 2 plan §4.3). | This spec, workflow spec |
| OQ-6 | Mapping of the connector error `outcome` (`none`, `uncertain`, `applied`) to the R1 outcomes, and the persisted operation states. **Mapping decided (D-075):** `none` is not sent (before) or failed, known (after); `applied` is succeeded, or failed with the effect applied (no retry); `uncertain` means reconcile or pause. 4xx other than 408 and 429 is failed, known; 5xx on a request not proven safe to repeat is uncertain. Persisted operation states stay Open. | This spec, connector spec |
| OQ-7 | Safe-checkpoint compatibility rules; how recovery approval is persisted and bound to the plan; the recovery event model. | This spec, database spec |
| OQ-8 | Local runner-guard mechanisms (EX-06, EX-07 details), runtime-loss detection, and coordinator lease, fencing and election. *EX-07: a candidate (process lock, durable owner generation, fenced writes, owner check before dispatch) passed proof G1-5 on Linux, 13 December 2026 ([`proofs/g1-5-ownership`](../proofs/g1-5-ownership/README.md)); Approved as D-056.* | This spec, architecture |
| OQ-9 | Duplicate-submission identity, scope and window. **Decided (D-075, EX-14):** one submission ID per press of Run, created on the device and kept across reloads; one run per submission ID; "Run again" makes a new ID; no time window. | This spec |
| OQ-10 | Numeric resource limits and storage-full behaviour. | This spec, database spec; Level 3 where cost, security or privacy is affected |
| OQ-11 | ~~Whether PWA foreground execution must survive a reload.~~ **Answered by approved sources:** a PWA run doesn't keep running through a reload, but must be *recoverable* after one. Architecture §6 rule 2 (approved): after an interruption, reload or restart a run continues only from its last saved checkpoint (P-1). Here, recovery means §11: inspect, then resume only with the user's approval (EX-01). The Handover's Gate 1 list requires an IndexedDB reload and eviction proof. Storage eviction isn't promised away (C-112; Handover: "do not promise indefinite local retention as guaranteed durability"). | Closed; proof is Gate 1 |

## 16. Proofs and tests required before implementation (Proposed)

These map to Gate 1 and to the testing standards. Items 1, 2 and 7, and the retry and reconciliation parts of item 4, were run against a throwaway proof engine on 12 December 2026 (D-054; [`proofs/g1-engine`](../proofs/g1-engine/README.md)). Its finding F1, that a run interrupted while `starting` had no allowed transition, was decided in D-055. The rest haven't been run.

1. **Scheduler conformance:** the approved workflow fixtures run unchanged; one node at a time; array-order ties; skipped branches; type-version pinning; output-schema validation; normalized errors.
2. **Crash points:** after run creation; after the node-start checkpoint; after operation intent but before dispatch; right after dispatch; after the response but before the result checkpoint; after node completion but before the next node. Persistence failure at each point dispatches nothing unrecorded.
3. **Ownership:** two worker processes claim one store; a stale owner writes after losing ownership; a crash while holding ownership; two PWA contexts contend; suspension and reload while idle, between nodes and during a node.
4. **Side effects:** safe-read retry classification; mutation response lost after possible receipt; timeout before vs after dispatch; intent persistence failure; redirects and network failure; Save File interruption at each stage; no automatic retry of uncertain non-idempotent effects; retry ceiling and window enforced; manual reconciliation audited.
5. **Cancellation and capability:** cancel before dispatch, during a read, during a side effect; a node that ignores its abort signal; capability missing at validation, lost before dispatch, lost in flight.
6. **Data protection:** redaction of secrets, tokens and authorization headers; large output; quota exhaustion; storage denial; PWA persistent-storage denial is visible and creates no false durability promise.
7. **Cross-runtime equivalence:** the same fixtures give equivalent logical outcomes on every runtime that reports the required capabilities; capability differences show up as validation results, not silent drift.
8. **SQLite and IndexedDB proofs:** the EX-05 validation list (build compatibility on each target, commit and rollback, crash and restart durability, concurrency with the runner guard, storage-full, backup and restore) and IndexedDB crash durability.

## 17. Approval boundary

This draft authorizes nothing to be built. It doesn't approve any schema, API, library, lock, lease, fencing or timing mechanism, numeric limit, security or privacy design, dependency, or code. Approving this specification later would approve the documented design, not its implementation, which needs separate approval (engineering rules §3; D-032). The run-state question (OQ-1) was decided by the product owner on 12 December 2026 (D-046).

---

## Appendix A. Changes from the earlier unreviewed GitHub draft

| Earlier draft | This draft | Reason |
|---|---|---|
| States `pending`, `running`, `interrupted`, `needs_attention`, `succeeded`, `failed`, `cancelled` | Eleven states: `queued`, `starting`, `running`, `on_hold`, `recovering`, `awaiting_approval`, `interrupted`, `needs_attention`, `succeeded`, `failed`, `cancelled`; no `waiting` in the first release | T2; overlay; EX-02; D-046; ESR-1 |
| One execution ID per run | Run ID plus Execution Attempt ID; node attempts and operations separately identified | T1 |
| Operation states `started`, `completed`, `failed`, `uncertain`, `resolved` | Six R1 outcomes; persisted states proposed only | R1 |
| A single runner per store with a lock, a fencing token and a 30-second lease | Directions only (EX-06, EX-07); every mechanism open | Mechanisms open (D-044; engineering rules §6.8) |
| Retries from `settings.retry`, 1–5 attempts | At most 3 total attempts, including side-effect-free nodes; engine-owned backoff; transient only; eligibility by R2 | R2–R3; ESR-2; OQ-5 |
| "Nothing moves between runtimes" (D-017) | One owner per run; new-run assignment staged; no active-run transfer | D-044; architecture §15 |
| Runtimes: worker and PWA only | Any eligible runtime reporting the capabilities; macOS and Windows first-class but staged | D-044 |
| Explicit resume | Inspect, explain, reconcile, ask; approval bound to the plan; new attempt under the same Run ID | EX-01; T4–T5 |
| No duplicate-submission or resource-limit rules | EX-14 and EX-15 directions | Approved 10 December 2026 |
| No AI Supervisor boundary | §14.3 | 8 December 2026 decisions |
