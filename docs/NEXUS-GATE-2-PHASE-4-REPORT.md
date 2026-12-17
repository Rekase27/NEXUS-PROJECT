# NEXUS Gate 2, Phase 4 Completion Report: durable execution

**Status:** Built, 17 December 2026, for the product owner's review (D-079). Phase 4 was built under D-078, which settled OQ-7 and OQ-10 under the owner's standing instruction ([Gate 2 plan §4.5](NEXUS-GATE-2-PLAN.md)). Items marked **for review** need the owner's look.
**Format:** engineering rules §11.

---

## 1. Implemented functionality

Phase 4 makes runs durable. A run is checkpointed in a store as it goes. After a crash or a failed write, it continues only after inspection, reconciliation and the user's approval, never on its own. One worker at a time owns a data folder.

**`@nexus/storage`: the storage-adapter contract** (database spec §4; execution spec §8):

- **The contract.** Every store keeps each run as an append-only journal and supports:
  - create a run, deduplicated by submission ID (EX-14);
  - append, all or none, fenced by the owner;
  - read and list runs;
  - check the owner;
  - report its health (free space);
  - close.

  Failures come back as a `StorageError` with a reason: `STORAGE_FULL`, `STALE_OWNER`, `BUSY` or `IO`. This part is platform-neutral, and lint keeps it so.
- **An in-memory store,** for tests and short-lived hosts.
- **The SQLite store** (Node only, `@nexus/storage/node`). It uses `better-sqlite3` 13.2.0 (D-057) with prebuilt binaries; no install script runs. Settings, as G1-1 tested: WAL, `synchronous = FULL` (Proposed), a 5 s busy timeout. A store written by a newer schema version is refused.
- **Ownership (D-056), all four parts:**
  1. **A process lock:** an exclusive SQLite transaction on `store.lock`, held for the life of the process. Simultaneous starts retry for 300 ms with random waits. After that, a refused worker keeps trying for up to 10 s while no live holder is known (G1-5 finding F1). The handle is held by the process, never by a short-lived object (F2).
  2. **A durable owner generation:** it goes up by one each time the store is opened.
  3. **Fenced writes:** every journal write checks the generation inside its own transaction. A refused write is itself recorded.
  4. **A check before dispatch:** the engine checks ownership again right after the "may have been sent" record, just before the effect leaves the runtime.
- **A checked copy to another folder** (D-073's local-folder destination). It uses SQLite's online backup, then an integrity check, then a SHA-256 over every journal row compared with the source. It refuses to overwrite an existing copy and deletes nothing.

**`@nexus/engine`: recovery** (execution spec §10.5, §11; D-078):

- **`startup()`:** a run that was `starting` or `running` becomes `interrupted`. A run that was `recovering` is settled now, then parked `on_hold` (or `needs_attention`). Queued, paused and waiting runs are listed for the user.
- **`inspect(runId)`:**
  - reconciles every open operation:
    - intent only: not dispatched;
    - a file write: checked by name, size and SHA-256;
    - an HTTP request that may have been sent: uncertain;
  - checks compatibility: definition hash, validation with current capabilities, stored results, ownership;
  - then proposes a plan (what is kept, what runs again, what hasn't started) with a plan ID. If something is uncertain or incompatible, the run goes to `needs_attention` instead.
- **`approve(runId, planId)`:** only that exact plan. The run continues in a new Execution Attempt under the same Run ID. Each node that runs again gets a `node.reset` event first. Any other plan ID parks the run `on_hold` and nothing runs (T5).
- **`resolve(runId, …)`:** the user settles an uncertain action:
  - it happened, with the step's result, checked against the node's output schema;
  - it didn't happen, so the step runs again in the recovery;
  - or close the run as failed.
- **A verified file write isn't repeated.** If a write is verified but its step's result was lost, Save File rebuilds the result from the verified file (`recoverOutput`), so the file isn't written twice.
- **Storage low (OQ-10):**
  - before a run, `execute()` refuses with `StorageLowError`; the run stays `queued` and nothing is written;
  - before each node, the run records `storage.low` and pauses `on_hold`. It continues through inspect and approve.
- **Fault points (testing standards §5.1):** test-only hooks at the six points, plus `before-send` for G1-5. A hook can stop the engine as a crash would.

**`@nexus/nodes`:**
- Save File now records the content's SHA-256 in its intent and passes the operation ID to the adapter.

**`@nexus/testing`:**

- **The storage conformance suite:** 9 checks, including across a restart. The memory and SQLite stores both pass it.
- **The interruption matrix.** The test workflow is a GET, a POST and a Save File, and the matrix covers it in 33 cases:
  - a crash at each of the six fault points, on every node it applies to (16 cases);
  - a failed write at each point (16 cases);
  - a crash between the temporary file and its rename (1 case).

  After each case, a new engine starts on the same store. A scripted user settles uncertain actions from what the service received and approves each plan. Every case must show:
  - the POST arrived exactly once (R2, R4);
  - no request arrived without an open "dispatched" record written first (R1);
  - the run ended `succeeded`, with the same outputs and the same single file as a clean run, and no temporary file left;
  - no node was reported failed because of a write failure (§7);
  - history written before the stop was never rewritten;
  - every move to `recovering` came after approval of that exact plan (T5);
  - the recovery ran in a new attempt under the same Run ID;
  - every state change was legal;
  - a node with an uncertain outcome ran again only after the user said it hadn't happened.
- The file double now writes to a temporary name, then renames, and can verify.
- The browser script also runs the matrix and the storage suite in Chromium and WebKit, and compares them with Node.

**`apps/worker`:**

- **`openRuntime()`:** takes the lock, opens the SQLite store (a new generation), creates the engine with the five nodes, and runs startup recovery.
- **The output folder.** Each write goes to `.nexus-<opId>.part`, is flushed to disk, then gets its name:
  - by `link`, which never replaces an existing file, for "rename" and "fail";
  - by `rename` for "overwrite".

  Then the folder is flushed. `verify` tells a finished write from an unfinished one and removes leftovers.
- **The storage prompt:**
  - the "nearly full" and "full" messages, saying that nothing was deleted;
  - D-073's destinations: the local folder works; iCloud Drive, Google and the user's own server are listed as coming in Gate 3.
- **Commands:**
  - `nexus-worker status --data <dir>`: take ownership, recover, list runs that need the user, show the storage prompt if storage is low;
  - `nexus-worker copy --data <dir> --to <dir>`: a checked copy.

  No command runs workflows yet, and the worker has no outbound HTTP adapter. That comes with Phase 5's network protections.

## 2. Files created or modified

| Area | Files |
| --- | --- |
| Storage | `packages/storage/src/contract.ts`, `memory.ts`, `index.ts`; `src/node/driver.ts`, `sqlite.ts`, `lock.ts`, `index.ts`; `package.json` (`better-sqlite3` 13.2.0; the `./node` export), `tsconfig.json` |
| Engine | `packages/engine/src/engine.ts` (fault hooks, storage checks, check before dispatch, startup, inspect, approve, resolve), `journal.ts` (five new events), `types.ts` (`FileIntent`, `FileVerification`, `verify`, `recoverOutput`), `store.ts` (now the storage contract), `index.ts`; `package.json`, `tsconfig.json` |
| Nodes | `packages/nodes/src/save-file.ts`, `bytes.ts`, `globals.d.ts` |
| Testing | `packages/testing/src/storage-conformance.ts`, `recovery.ts` (new), `doubles.ts`, `index.ts`, `globals.d.ts`; `scripts/browser-conformance.mjs`; `test/recovery.test.ts` (new) |
| Worker | `apps/worker/src/main.ts`, `runtime.ts`, `files.ts`, `storage.ts`; `test/storage.test.ts`, `files.test.ts`, `ownership.test.ts`, `test/children/lock.mjs`, `run.mjs`; `package.json`, `tsconfig.json` |
| Repository | `eslint.config.mjs` (the storage contract is platform-neutral; `src/node/` isn't), `tests/boundaries.test.ts`, `tests/packages.test.ts`, `pnpm-lock.yaml` |
| Docs | this report; Gate 2 plan §4.5 and Phase 4 result; decision log D-078 and D-079; implementation plan; document index |

## 3. Architecture changes

- **Dependency direction, as the architecture says:** engine → storage. The engine's `RunStore` is now the storage contract.
- **The SQLite adapter is Node-only, under `@nexus/storage/node`.** The rest of the package stays platform-neutral, enforced by lint and tested.
- **The worker now depends on `@nexus/nodes`,** and on `@nexus/testing` for its tests only.
- **Two additions to the node contract:**
  - `FileOutputAdapter.verify` (optional);
  - `NodeImplementation.recoverOutput` (optional, Proposed).

  Without them, an interrupted effect goes to the user.

## 4. Tests run and actual results

| Check | Where | Result |
| --- | --- | --- |
| `pnpm run check` (typecheck, lint, format, all tests) | Linux, Node 24.24.0 and Node 22.24.0 | **362 of 362** tests pass on both (311 in Phase 3, plus 51) |
| Storage conformance suite | memory and SQLite in Node; memory in Chromium and WebKit | **9 of 9** each (8 where the store keeps nothing across a restart) |
| Interruption matrix, 33 cases (G1-4, G1-12) | memory store and SQLite store (closed and reopened) in Node; memory store in Chromium 158, and in CI Chromium 153 and WebKit 26.6 | **33 of 33** on each, the same results as Node |
| Real `SIGKILL` of the worker, 20 points (every crash point, and G1-5's four) | Node, SQLite, real output folder | **20 of 20**: generation 2 takes over, recovers with approval, finishes; the POST arrived once; one file |
| G1-5: 2 and 4 workers started at once, 8 rounds each | Node, child processes | One owner every round |
| G1-5: paused owner; busy with no live holder (F1); dropped handle (F2); refused start | Node | All pass |
| G1-5: stale owner, the six cases of the proof | Node, SQLite | The old owner was stopped at its next write or dispatch every time. No write after the takeover, a refused write recorded, the POST once, one file |
| Recovery details | memory store | stale plan refused (`on_hold`, nothing written but the state change); crash while `starting` (D-055); crash while `recovering`; close as failed; a wrong result refused |
| Storage low | memory and SQLite | refused before start with nothing written; paused before the next node; continued after approval once there was room; prompt texts and destinations; checked copy, no overwrite |
| Run fixtures (G1-3), unchanged | Node 24, Chromium 158 | **74 of 74**, digest `sha256:44b0d9d4…`, the same as Phase 3 |
| CI on pull request #72 (GitHub-hosted Linux) | `linux (24)`, `linux (22)`, `browsers` | **All passed.** In `browsers`: Chromium 153 and WebKit 26.6 each 74 of 74 fixtures with the same digest as Node, 3 of 3 definition hashes, the interruption matrix 33 of 33 (the same as Node), and the storage suite 8 of 8 |

**The checks were themselves tested.** Seven deliberate breakages were each caught:

| Breakage | Caught by |
| --- | --- |
| A possibly sent HTTP request treated as never sent | the matrix (POST twice) |
| A stale plan accepted | the stale-plan test |
| Nodes run again without `node.reset` | the matrix |
| File verification ignored | the matrix |
| The fencing check removed | all 6 stale-owner cases |
| The check before dispatch removed | the 2 stale-owner cases paused between the dispatch record and the send |
| The POST sent before its dispatch record | the matrix's R1 check |

These match G1-5's own findings. Every breakage was reverted, and the tree was checked for leftovers.

**Measured (OQ-10, D-073 "measured in Phase 4"):** 500 runs of the test workflow in the SQLite store took 3.4 MB: about **6.9 KB per run**, or 361 bytes per journal event, at about 7.5 ms per run with `synchronous = FULL` (Node 24, Linux container). The 64 MiB reserve therefore holds the records of about 9,800 such runs. A single node output can be up to 10 MiB.

**Not run here:**
- WebKit ran in CI (the `browsers` job), not in this container.
- macOS and Windows were not run in Phase 4. G1-5 passed there in Gate 1, and the product lock is the same mechanism.

## 5. Known limitations

- **No real disk-full test.** `SQLITE_FULL` is translated to `STORAGE_FULL`, but filling a real disk wasn't tested. Failed writes are tested by injection at every point.
- **Health is checked at node boundaries.** A node that writes a large output can still fill the disk mid-write. That write fails and the run recovers as above.
- **The PWA's IndexedDB store is not built.** The PWA host is Phase 5 or later. The contract and its conformance suite are ready for it.
- **The worker runs no workflow by command yet,** and has no outbound HTTP adapter (Phase 5: network protections).
- **No concurrency or memory limit** (both stay Open; see §4.5).

## 6. Remaining risks

- **For review: the local-folder copy is not encrypted.** It has the same protection as the live data on the same machine. Encrypted backup (D-068) waits for D-071's condition 3, the iPad backup-encryption run, and a security review. Copying to another drive that someone else can reach exposes the data.
- **The window between the last ownership check and the send** (G1-5 F3) remains. R4 covers it: the new owner sees the request as uncertain and asks the user. Idempotency keys (post-MVP) would close it.
- **Recognising a finished file by its content** can't tell an identical file that was already there from this write (ASSUMPTION, for review). The effect is the same.
- **Thresholds of 256 MiB and 64 MiB are ASSUMPTIONs,** for review. They come from the measurement above, not from field data.

## 7. Acceptance criteria (Gate 2 plan, Phase 4)

| Criterion | Result |
| --- | --- |
| Every fault point in testing standards §5.1 passes | **Met.** 6 points × every node they apply to, by crash and by failed write: 33 of 33, on memory and SQLite, in Node and Chromium; 20 crash points also by real `SIGKILL` |
| G1-4 and G1-12 pass again on product code | **Met.** All of G1-4's checks, the stale plan and the crash while `starting`. G1-12's rules: no blind retry of an uncertain action, R1 checked on every case, and the user decides what can't be checked |
| The G1-5 checks pass against the worker | **Met.** Simultaneous starts, paused owner, busy with no live holder, dropped handle, `SIGKILL` at G1-5's four points, and the six stale-owner cases |
| The storage-adapter contract and its conformance suite; memory and SQLite adapters; checkpoints, operation records, recovery, reconciliation; the D-056 lock | **Built** (§1) |

## 8. Findings and assumptions for the owner

1. **Decided for you under your standing instruction (D-078), for review:** the OQ-7 recovery model and the OQ-10 storage behaviour (Gate 2 plan §4.5).
2. **ASSUMPTION:** "nearly full" below 256 MiB free; 64 MiB kept for settling records.
3. **ASSUMPTION:** a file already there with the same name pattern and the same content counts as the interrupted write.
4. **ASSUMPTION:** a run's time limit restarts with each attempt.
5. **Proposed:** `recoverOutput` on the node contract, so a verified file isn't written twice; and worker IDs as a kind prefix plus a random UUID (the ID format is Open).
6. **Risk:** the local-folder copy is unencrypted (§6).
7. **Still needs you:** add `browsers` to the required status checks on `main` (Settings → Branches), with `linux (24)` and `linux (22)`. The session's GitHub access can't change branch protection.

## 9. Recommended next step

Review §4.5 of the Gate 2 plan and the items above. Then Phase 5, the storage and security foundation, which needs its own decisions first: retention defaults per category. The export format version is already decided (D-073).
