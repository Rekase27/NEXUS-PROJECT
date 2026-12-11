# NEXUS Execution Specification

**Status:** Draft v0.1, not yet reviewed by the product owner  
**Date:** 11 December 2026  
**Scope:** How the engine runs a workflow: execution and step states, checkpoints, operation records, retries, timeouts, cancellation, ownership of a store, and recovery after an interruption, separately for the Node worker and the PWA. How records are stored is the database spec's job; credentials and network rules are the security spec's.

**Sources:**
- roadmap Phase 3 (tasks and acceptance) and Phase 4 (tasks, recovery table, reliability rules, acceptance);
- engineering rules §6 and §7;
- the approved architecture §6 and the approved workflow and connector specs;
- platform constraints C-101, C-103, C-121, C-401 and proofs P-1 and P-2;
- decisions D-017 and D-039; consistency review M-9 and M-10; PRD §6 and question Q2.

---

## 1. Summary

- An **execution** is one run of one workflow version. It runs its nodes one at a time, in the order the workflow spec §5.4 fixes.
- **Everything is saved before it matters.** The engine saves a checkpoint after every step, and saves an **operation record** before any step that changes something outside the execution. This holds in both runtimes; in the PWA it's essential, because the app stops within a second of being left (C-103, proven).
- **Recovery never guesses.** After an interruption, a step that can safely run again runs again. A step that may already have changed something elsewhere is marked **uncertain**, and the user decides what to do (roadmap Phase 4).
- **One runner per store.** A lock plus a fencing token stops two engine instances from running against the same data (§8).
- **Nothing moves between runtimes.** An execution stays where it started (D-017).
- **Answer to PRD question Q2:** yes. A PWA execution survives a reload or the app being closed. It is resumed from its last checkpoint when the user taps Resume (§9.2).

## 2. Terms

| Term | Meaning |
|---|---|
| **Execution** | One run of one workflow version. ID: `ex_` followed by a ULID. The roadmap's "job" is an execution in the MVP, since there is no queue. |
| **Step** | One node's run within an execution. A retried node has several **attempts** under one step. ID: `st_` + ULID. |
| **Operation** | A record of one action with side effects (a request with side effects, a file written), saved **before** the action starts. ID: `op_` + ULID. |
| **Checkpoint** | The saved state from which an execution can continue: completed steps, their outputs, and which nodes are ready next. |
| **Store** | One runtime's database: the worker's SQLite file, or the PWA's IndexedDB in one installed app. |
| **Runner** | The engine instance currently allowed to run executions against a store (§8). |

## 3. Execution states

```text
            ┌──────────► cancelled
            │
pending ──► running ──► succeeded
            │   ▲  └──► failed
            │   │
            ▼   │ (resume)
       interrupted ──► needs_attention ──► running | failed | cancelled
```

| State | Meaning | Final? |
|---|---|---|
| `pending` | Created and saved, not yet started. | No |
| `running` | A runner is working on it. | No |
| `interrupted` | Found `running` with no live runner, after a crash, reload or restart. Waiting to be resumed (§9). | No |
| `needs_attention` | Stopped because an operation's outcome is uncertain, or a step can't continue without the user (§9.3). | No |
| `succeeded` | Every branch ended. If errors were handled by `error` ports, `handledErrors` gives their count and the history shows them (resolves workflow spec W-4). | Yes |
| `failed` | A step failed and its `error` port had no edge, or the execution timed out, or the user chose to fail it. | Yes |
| `cancelled` | The user cancelled it. | Yes |

**Pause and resume** (roadmap Phase 4): the MVP has no user-controlled pause. `interrupted` is the paused state, and resume always continues from the last checkpoint. Wait and delay steps are post-MVP (roadmap Phase 10).

## 4. Step states

| State | Meaning |
|---|---|
| `pending` | Not reached yet. |
| `ready` | Its input has arrived; it will run next in order. |
| `running` | An attempt is in progress. |
| `succeeded` | Emitted a value on an output port. |
| `failed` | Ended with an error. Handled or not, depending on its `error` port. |
| `uncertain` | Was interrupted after its side effect may have started (§9.3). |
| `skipped` | On a branch that wasn't taken (workflow spec §5.4). |
| `cancelled` | Was running or waiting when the execution was cancelled. |

## 5. Running a step

For each step, the engine does this, in order:

1. **Evaluate templates** in the node's config (workflow spec §7) and validate the result. A failure here fails the step without running it, with outcome `none`.
2. **Check capabilities** for this run (connector spec §4.4, including `requiresWhen` decided only now).
3. **Save the attempt as `running`.** If the node's side effects are `local` or `external` for this config, save an **operation record** in state `started` in the same write (§6). Only after the write is confirmed does the next step begin.
4. **Run the node** with its `AbortSignal` and its timeout (§7.2).
5. **Save the result and the checkpoint in one write**: the step's state and output, the operation's final state, and the next ready nodes.
6. Only then move to the next ready node.

If any write in step 3 or 5 fails, the engine stops the execution at once and doesn't report success (§10, "Database write fails").

## 6. Operation records

An operation record is written before every action with side effects, so an interruption always leaves a trace.

| Field | Meaning |
|---|---|
| `id`, `executionId`, `stepId`, `attempt` | Where it belongs. |
| `nodeType`, `typeVersion` | Which node made it. |
| `sideEffects`, `idempotency` | Copied from the manifest, resolved for this config (connector spec §8). |
| `summary` | What was attempted, redacted (security spec §6): for HTTP, the method, the URL without credential parameters, and a SHA-256 of the body; for Save File, the file name, its size and a SHA-256 of the content. |
| `state` | `started`, `completed`, `failed`, `uncertain` or `resolved`. |
| `outcome` | `none`, `applied` or `uncertain` (connector spec §9). |
| `resolution` | If the user resolved an uncertain operation: what they chose, and when (§9.3). |
| `startedAt`, `endedAt` | Times. |

**Save File makes its outcome checkable,** so it never needs to be uncertain:
- **Worker:** the file is written to a temporary name in the output folder, then renamed to its final name. Recovery checks the final file: if it exists with the recorded SHA-256, the operation is `completed`; otherwise any temporary file is removed and the step runs again.
- **PWA:** the file to offer is saved in the same write as the step result (§5 step 5), so recovery either has it or runs the step again.

## 7. Order, retries, timeouts and cancellation

### 7.1 Retries

A failed attempt is retried automatically only if **all** of these hold:
1. the node's `settings.retry` allows another attempt (workflow spec §4.2);
2. the error's `retryable` is true;
3. the error's `outcome` is `none`, **or** the node's `idempotency` is `inherent` for this config.

Anything else is final for that step. An `uncertain` outcome is **never** retried automatically (roadmap Phase 4). Each attempt is saved with its error. The delay between attempts uses `delayMs`; in the PWA, a delay that is interrupted continues after resume.

**Network disconnected** (roadmap Phase 4 recovery table): a `NETWORK_ERROR` with outcome `none` is retryable, so it is retried if the node allows retries. Otherwise the step fails with a message saying the network was unavailable.

### 7.2 Timeouts

- **Per step:** the node's `timeoutMs` (workflow spec §4.2). On expiry the engine fires the step's `AbortSignal` and the step fails with `TIMEOUT`. For a node with `external` side effects, the timeout's outcome is `uncertain` if the request had been sent (roadmap Phase 4: "API times out → record an uncertain outcome").
- **Per execution:** the workflow's `settings.timeoutMs`. It counts only time while the execution is `running` in a live runtime. Time spent `interrupted` (the PWA in the background, the worker stopped) doesn't count, so leaving the app doesn't make a workflow time out.

### 7.3 Cancellation

- The user can cancel a `pending`, `running`, `interrupted` or `needs_attention` execution.
- A running step's `AbortSignal` fires. Nodes stop as soon as they safely can (connector spec §7 rule 5).
- The running step becomes `cancelled`. If it had started an `external` operation that may have been sent, that operation is recorded as `uncertain`, and the execution history shows it: cancelling can't undo what another system already did.
- Steps not yet run become `cancelled`. The execution becomes `cancelled`.

## 8. One runner per store

Two engine instances running the same executions could run a step twice (consistency review M-9). The engine prevents this with a lock **and** a fencing token, because a lock alone doesn't prove an old runner has stopped (roadmap Phase 4; engineering rules §6 rule 8).

**Common rules:**
1. The store holds a **runner record**: the current runner's ID, a **fencing token** that only ever increases, and a lease expiry.
2. To become the runner, an engine instance takes the lock (below), then increments the fencing token in one write.
3. **Every write the runner makes checks the token** in the same transaction: "only if the token is still mine". If it isn't, the write is refused, and the runner stops immediately with `OWNERSHIP_LOST`. A stale runner can never overwrite newer state.

| | Node worker | PWA |
|---|---|---|
| Lock | A lease in the runner record: 30 seconds, renewed every 10 seconds while running. A new process may take over only after the lease has expired. | The Web Locks API, `navigator.locks.request("nexus-runner", { mode: "exclusive" })`, held while the app is open (C-121). |
| Second instance | Waits or exits, and says which process is the runner. | Shows "NEXUS is running executions in another window" and doesn't run any. |
| Why it's enough | The worker runs one process at a time; the lease covers a crashed process; the token covers one that was frozen and wakes up. | The browser releases the lock when a page is closed or discarded. The token covers a suspended page that wakes up after another window took over. |

A Safari tab and the installed app have separate stores (C-114), so they never compete. Only the installed app is supported for real data (engineering rules §8 rule 7).

## 9. Recovery

### 9.1 When recovery runs

- **Worker:** when any command that uses the store starts. Executions found `running` whose runner has gone (expired lease) become `interrupted`.
- **PWA:** every time the app becomes the runner: on launch, after a reload, or when it is reopened after being discarded. Executions found `running` become `interrupted`.

### 9.2 Resuming

Resuming is **explicit** in the MVP: the user taps Resume in the PWA, or runs the resume command in the worker. The worker's recover command lists every interrupted execution and resumes those that need no decision. Nothing restarts by itself while the user isn't looking, so no request is sent by surprise.

On resume, the engine rebuilds the ready set from the saved checkpoint, then deals with the step that was running:

| The interrupted step | Recovery |
|---|---|
| Side effects `none` | Run it again from the start. |
| Idempotency `inherent` | Run it again. |
| Save File (`local`) | Check as in §6: mark it completed, or run it again. |
| `external` with an operation `started` and no result | Mark the step and operation `uncertain`; the execution goes to `needs_attention` (§9.3). |
| A retry delay | Wait for whatever time remains, then retry. |

### 9.3 Needs attention

When an operation is uncertain, NEXUS can't know whether it happened. The user sees what was attempted (the operation `summary`) and chooses:

| Choice | Effect |
|---|---|
| **Run it again** | The user accepts it may happen twice. The step runs again as a new attempt. |
| **Treat as failed** | The step fails with its uncertain error, which follows its `error` port if it has one, otherwise fails the execution. |
| **Cancel the execution** | As §7.3. |

There is no "mark as done" choice in the MVP, because later steps would need the response that was never received. The choice, and when it was made, is saved in the operation's `resolution` and in the audit log (security spec §8).

### 9.4 Recovery per failure (roadmap Phase 4 table, per runtime)

This resolves consistency review M-10.

| Failure | Node worker | PWA |
|---|---|---|
| App or process terminated | Next start marks the execution `interrupted`; resume per §9.2. | Leaving the app stops execution within about a second (P-1). On return, if the page survived, the execution carries on from the step it was on; if it was reloaded or discarded, it is `interrupted` and resumed per §9.2. |
| Network disconnected | Retry per §7.1, else fail with a clear message. | The same. |
| API times out | `TIMEOUT`; `uncertain` for an `external` operation that was sent. | The same. |
| User cancels | §7.3. | §7.3. |
| Database write fails | Execution stops; nothing reported as success; on next start it is `interrupted` (§10). | The same. Most likely cause: storage full or evicted; the message says so. |
| Permission revoked / capability lost | For example, the output folder becomes unwritable: the step fails with `CAPABILITY_MISSING` or `FILE_WRITE_FAILED`, naming the folder. | Not expected in the MVP: the PWA's capabilities don't change while it runs. |
| Runtime disappears | A codespace that stops is the same as a terminated process (C-401). | The same as the app being closed. |
| Two runners | The second can't take the lease; a stale one is refused by the fencing token (§8). | The second window can't take the lock; a stale page is refused by the token. |
| Browser storage evicted | — | Data, history and executions are lost; NEXUS can't prevent that. The PWA requests persistent storage and shows whether it was granted (C-112, proven); the database spec adds export so the user can keep a copy. |

## 10. Saving rules

1. **Write before acting.** No side effect starts until the write that records it has been confirmed by the store (database spec §3).
2. **Results and checkpoints are written together** in one transaction, so a crash can never leave a result without its checkpoint or the reverse.
3. **A failed write is never reported as success.** If a write fails, the engine stops the execution, shows the error (`STORAGE_FAILED`), and leaves the last good checkpoint in place. If even the failure can't be saved, recovery finds the execution `running` with no runner and marks it `interrupted`.
4. **Outputs are saved as they were emitted,** after redaction (security spec §6), so the history shows exactly what each step produced.

## 11. Execution history

Each execution keeps:
- the workflow `id`, `version` and definition hash (workflow spec §11);
- the runtime kind, the engine version and the runtime's capability report at start;
- the run input; each step's attempts, states, timings, output or error, and port;
- every operation record;
- the final state, `handledErrors`, start and end times.

The PWA and the worker's command-line interface both show this history. How long it is kept is set by the database spec §7.

## 12. Engine interface

The engine exposes these operations to the app that hosts it. This is the behaviour; the code is written in Phase 3 and 4.

| Operation | Meaning |
|---|---|
| `validate(workflow, report?)` | Workflow spec §9. |
| `start(workflow, input)` | Validate, save a `pending` execution, then run it. |
| `resume(executionId)` | §9.2. |
| `resolve(executionId, operationId, choice)` | §9.3. |
| `cancel(executionId)` | §7.3. |
| `recover()` | §9.1: mark orphaned executions `interrupted` and return what needs the user. |
| `events(executionId)` | A stream of state changes for the user interface. |

The worker's command-line interface maps these to commands: `validate`, `run`, `resume`, `resolve`, `cancel`, `recover`, `history`.

## 13. New error codes

This spec adds two run-time codes to connector spec §9:

| Code | Category | Meaning |
|---|---|---|
| `STORAGE_FAILED` | internal | The store refused or failed a write. The execution stops; nothing is reported as success. |
| `OWNERSHIP_LOST` | internal | Another runner took over this store; this one stopped (§8). |

## 14. Tests that this spec requires

The testing standards set the details. This spec requires:
1. A test for every row of §9.4, in each runtime where it applies.
2. Fault-injection tests that stop execution at each point in §5 (before and after each write, before and after the side effect) and check recovery gives the result in §9.2.
3. Retry tests for every combination in §7.1, including that an uncertain outcome is never retried.
4. Ownership tests: a second runner refused, an expired lease taken over, a stale runner's write refused by the token (roadmap Phase 4: "duplicate and stale ownership scenarios are tested").
5. Cancellation and timeout tests, including execution time not counting while interrupted.

## 15. Open items

| # | Item | Owner |
|---|---|---|
| E-1 | Whether the worker later runs as a long-lived service that resumes by itself | VPS work (post-MVP) |
| E-2 | Idempotency keys for HTTP requests, which would let some uncertain operations be retried | Post-MVP (connector spec C-3) |
| E-3 | Wait, delay and loop steps | Roadmap Phase 10 |

## 16. Approval

| Field | Value |
|---|---|
| Reviewed by | — |
| Approved on | — |
| Changes requested | — |

This document is a Draft until the product owner reviews it and fills in this table.
