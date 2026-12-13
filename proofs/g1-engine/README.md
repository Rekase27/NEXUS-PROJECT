# Gate 1 proofs G1-3, G1-4 and G1-12: the proof engine

**Throwaway proof code (D-054).** This is a deliberately small engine. It exists only to test, before Gate 2, whether the approved execution rules can be built and behave the same in Node and in a browser. It isn't product code, isn't shipped and isn't carried into `packages/`. The same checks are repeated against the real engine as Phase 3 and 4 acceptance tests (implementation plan §4.1, §10 OQ-P1). Synthetic data only. No network: all HTTP goes to a test double.

| Proof | What it checks | Source |
|---|---|---|
| G1-3 | Engine conformance across runtimes: the same fixtures give the same results in Node and in a browser engine | Execution spec §16 items 1 and 7; testing standards §4.2 |
| G1-4 | Fault injection at every checkpoint, before and after dispatch, for a crash and for a persistence failure | Execution spec §16 item 2; testing standards §5 |
| G1-12 | Retry and reconciliation of HTTP and file side effects | Execution spec §10 (R1 to R4); testing standards §5 |

## Files

| File | Runs in | What it is |
|---|---|---|
| `engine.mjs` | Node and browser | The engine: eleven run states and the transition table (execution spec §6), the protocol and durability points (§7, §8.1), side-effect records and retries (§10), recovery that asks first (§11), the five MVP nodes and templates (workflow spec §6, §7). No imports. |
| `doubles.mjs` | Node and browser | In-memory journal, HTTP double, Save File "offered" adapter (PWA, ESR-6), fake clock, seeded IDs, fault controller (testing standards §5.2, §6) |
| `fixtures.mjs` | Node and browser | 13 run fixtures in the testing standards §4.2 format, including the workflow spec §3.1 example, and the fault-matrix workflow |
| `runner.mjs` | Node and browser | The one runner every runtime uses (testing standards §4.2). It produces a digest of everything that must be identical. |
| `node-adapters.mjs` | Node | SQLite journal (`node:sqlite`, allowed in proofs by D-051) and Save File into a folder, by write-then-rename |
| `idb-store.mjs` | Browser | IndexedDB journal, strict durability, resolves on `complete` |
| `run-node.mjs` | Node | Runs everything with three store and file combinations, then a real `SIGKILL` of a child process at every crash point |
| `index.html`, `auto.mjs` | Chromium | The browser page and its Playwright harness: the same checks, then the browser process killed at every crash point |

**Run it:** `node run-node.mjs`, then `node auto.mjs` (it uses the Playwright and Chromium already on the machine; nothing is installed). Run `run-node.mjs` once per Node version: each writes `evidence-node<major>-<platform>.json`, and `auto.mjs` compares the browser with every Node file it finds.

**On an iPad or iPhone:** open `index.html` from the same Pages site as the other proof pages and tap **Run all checks**, then **Copy report**. The digest should match the one below.

## What is checked

**Fixtures (G1-3).** These cover:

- the spec example with orders found, with no orders (untaken branch `skipped`), and with a 404 handled by the error port ("succeeded with handled errors");
- a GET retried after two 503s;
- `maxAttempts: 5` capped at 3 attempts;
- no retry without a retry setting;
- a POST that times out after sending (`uncertain`, never retried, `needs_attention`);
- a POST refused before sending (proven not dispatched, so retried);
- a POST answered 503 (dispatched and not idempotent, so never retried);
- a condition type mismatch;
- `exists` on a missing value;
- typed and mixed templates with an escape and `execution.id`;
- an unknown node type that fails validation before any node runs.

**Fault matrix (G1-4, G1-12).** A workflow with a GET, a POST and a Save File is stopped at each of the six fault points of testing standards §5.1, on every node the point applies to: 16 crash cases and 13 persistence-failure cases. After each case a new engine starts over the same durable store. An automated user then approves the plan it is shown. If an operation is uncertain, the user resolves it from what the destination actually received. Each case must show all of the following:

- No request reached the destination without a durable "dispatched" record written before it arrived.
- The POST arrived exactly once.
- The final state is `succeeded`, with the same outputs and the same file content as a clean run.
- A persistence failure was never reported as a node failure (execution spec §7).
- History written before the stop was never rewritten (T5).
- Every move to `recovering` was preceded by approval of that exact plan (EX-01, T5).
- Recovery ran in a new Execution Attempt under the same Run ID (T1).

**Also checked:**

- **Stale plan:** an approval for a different plan is refused and the run is parked `on_hold`, with nothing sent.
- **Real process loss:** every crash case repeated with a real `SIGKILL`, of a Node child process (SQLite journal, real output folder) and of the Chromium browser process (IndexedDB journal).

**The checks were themselves tested.** Four deliberate engine bugs were each caught:

- sending before recording the intent;
- retrying a POST after an error response;
- accepting a stale plan;
- treating a possibly sent request as never sent.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proofs | G1-3, G1-4, G1-12 |
| Date | 12 December 2026; rerun 13 December 2026 after D-055 |
| Approved by | Product owner, 12 December 2026 (D-054) |
| Environments | Linux x64 container: Node v24.24.0 and v22.23.5; Chromium 158.0.8127.88 headless (Playwright 1.63.0). Also, on 13 December 2026, GitHub-hosted virtual machines (not the owner's hardware): macOS 26 on arm64 and Windows Server build 26100 on x64, with Node v24.24.0 and v22.24.0 (workflow `.github/workflows/gate1-proofs.yml`) |
| Results | Every check passed on all three runtimes: 13 of 13 fixtures, 29 of 29 fault cases, the stale-plan check, recovery after a crash while `starting` (D-055), 16 of 16 Node `SIGKILL` cases, 16 of 16 browser `SIGKILL` cases. Repeated runs gave the same results. |
| macOS and Windows | Every Node check passed on both, on Node 24 and 22, including 16 of 16 forced kills. On Windows a killed process reports exit code 1 rather than a signal, so the runner confirms the kill by a marker the child process writes just before it kills itself. |
| Equivalence | The result digest `da2a32208effe5fd…` is identical in Node 24, Node 22 and Chromium, with an in-memory journal, SQLite and IndexedDB, and on Linux, macOS and Windows. Recovery path included. |
| Files | [`evidence-node24-linux.json`](evidence-node24-linux.json), [`evidence-node22-linux.json`](evidence-node22-linux.json), [`evidence-chromium-linux.json`](evidence-chromium-linux.json); `evidence-node24-darwin.json`, `evidence-node22-darwin.json`, `evidence-node24-win32.json`, `evidence-node22-win32.json` |

**Classification:**

- **G1-3: Pass** for the targets in implementation plan §4.2 (Node and a browser engine). Running the page in Safari on the iPad is recommended as extra evidence, because the PWA runs on WebKit, not Chromium.
- **G1-4: Pass.**
- **G1-12: Conditional Pass.** The approved rules (R1 to R4, the cap of 3 and the engine-owned backoff) all behaved as specified. The conditions are findings F2 and F4 and the open items marked below.

These results show the approved execution rules can be built and behave identically across runtimes. They don't certify product code.

## Findings

| # | Finding | What it needs |
|---|---|---|
| F1 | **A runtime lost while a run is `starting` had no way out.** The transition table allowed `starting` only to `running`, `failed` or `cancelled`, so a crash between the claim and the first checkpoint left the run stuck, with nothing dispatched. | **Decided (D-055, 13 December 2026):** `starting` → `interrupted`, then the normal ask-before-resuming recovery. The proof engine now does this, validates again in the new attempt, and the check passes in every runtime. |
| F2 | **Every uncertain HTTP outcome needs the user.** HTTP Request v1 has no destination lookup, so R4 reconciliation can't settle an uncertain POST automatically: the run always goes to `needs_attention`, and the user decides (EX-10). This matches the spec. It affects the user experience. | Design the "did this request take effect?" screen in Phase 4. Idempotency keys (post-MVP, connector spec §8.2) would remove most cases. |
| F3 | **Save File recovers by a different path in the worker and the PWA, with the same outcome.** In the worker, write-then-rename makes a finished write verifiable, so a crash after it is reconciled as done. In the PWA, offering the file is part of the result write, so a crash before it means "not offered" and the step runs again. | Nothing. It's a capability difference, and the outcomes are identical (outcome digest `b2f826f7dd19193a…` in every runtime). |
| F4 | **Two retry and outcome rules had to be assumed** (below): what counts as R2 evidence that a GET may be retried, and whether a POST answered with an error status is a known failure (OQ-6). | Decide them with OQ-4 and OQ-6 before Phase 4. |
| F5 | **A failure to save a POST's result makes a successful POST uncertain.** The response is lost with the failed write, so the run goes to `needs_attention`. This is correct under R1 (fault case "P5 node-result @notify persist"). | Nothing; recorded so it isn't mistaken for a bug. |

## Proof assumptions (not decisions)

Where the specs leave something Open, the proof engine had to pick something in order to run. These picks decide nothing, and each is marked `ASSUMPTION` in the code:

- **Ownership:** one engine owns the store. There are no locks or fencing; G1-5 tests ownership separately (§9.2 Open).
- **Retry values:** backoff 1 s then 2 s, total window 30 s, transient statuses 408, 429, 500, 502, 503 and 504 (OQ-4).
- **Too many attempts:** `maxAttempts` above 3 is capped, not rejected (OQ-5).
- **GET retries:** a side-effect-free GET with a transient failure is retried; its `sideEffects: none` declaration is taken as the R2 evidence (F4).
- **POST error responses:** a POST answered with an error status is `failed_known`, takes the error route and is never retried (OQ-6, F4).
- **User resolutions:** a user decision "it took effect" completes the node with the response the user confirms. "It didn't" makes the node run again as a new node attempt.
- **Simplifications:**
  - IDs are seeded counters, not ULIDs.
  - There is no definition hash.
  - Validation is reduced: no JSON Schema or Ajv.
  - Save File supports `text` and `json` only.
- **Not covered:**
  - cancellation;
  - node timeouts;
  - duplicate submissions;
  - limits;
  - capability loss during a run.

  These belong to later proofs or to Phase 3 and 4.
