# NEXUS Gate 2, Phase 3 Completion Report: core engine

**Status:** Built, 17 December 2026, for the product owner's review (D-077). Phase 3 was built under the values approved in D-075 (OQ-4, OQ-6, OQ-9, OQ-T1).
**Format:** engineering rules §11.

---

## 1. Implemented functionality

Phase 3 runs workflows, one node at a time, in one runtime. Durable stores, recovery after a crash, reconciliation and the ownership lock are Phase 4. Here a run lives in memory and is never resumed.

**`@nexus/engine`: the engine** (execution spec §5 to §7, §10 and §12):

- **Submitting a run** (protocol steps 1 and 2):
  - the workflow is copied and its definition hash recorded;
  - the run is stored as `queued`;
  - a repeated submission ID returns the existing run instead of a new one (D-075, OQ-9). The store creates the run and checks the submission ID in one atomic step.
- **Running it** (steps 3 to 11):
  - a new Execution Attempt with its own ID (ESR-3);
  - validation against this runtime's capabilities, before any node runs;
  - then one node at a time, in the order of `nodes` when two are ready (workflow spec §5.4).
- **Each node:**
  - its start is stored first;
  - its config is filled in from the templates, then checked again against its schema (workflow spec §7.2 rule 4);
  - its capabilities are checked again with the real values (EX-12 point 2). This catches a plain `http://` address that came from a variable, which validation couldn't see;
  - its output is checked against the manifest's output schema and the 10 MiB limit before it is stored.
- **Branching:**
  - Condition's untaken branch, and everything after it, is stored as skipped before the next node runs (step 10);
  - error ports: a node's failure goes to its `error` port only after its last attempt, with `{ error, input }`. The run then "succeeded with handled errors" (§6.4).
- **The eleven run states** (D-046) and the allowed transitions (§6.3). The engine refuses an illegal transition, and a test checks every stored change.
- **Retries** (R1 to R4, D-075 OQ-4):
  - at most 3 attempts (R3); a stricter engine policy wins over the workflow's;
  - waits of 1 s then 2 s, or the server's `Retry-After`, only if the retry still starts within 30 s of the first attempt and within the run's time limit;
  - only a temporary error, and only if nothing happened outside: the node is side-effect-free, or every operation is proven not sent.
- **Operation outcomes** (D-075, OQ-6). Before any side effect, a node records what it will do. Just before sending, it records "may have been sent". From the node's result the engine decides:

  | What happened | Outcome |
  | --- | --- |
  | Proven not sent | not dispatched (may retry) |
  | Sent, and the result says the effect happened | succeeded |
  | Sent, and the server refused it (4xx other than 408 and 429) | failed, known |
  | Sent, and the effect may or may not have happened (5xx, 408, 429, dropped connection, no answer, a node that throws) | **uncertain** |

  An uncertain operation is never retried. HTTP Request v1 has no way to look the result up, so the run goes straight to `needs_attention` and the user decides.
- **Time limits and cancellation** (§12):
  - a node's time limit fires its signal with the reason `TIMEOUT`; the run's limit (default 10 minutes, workflow spec §3.3) stops further nodes and retries;
  - cancelling fires the signal with `CANCELLED`. A queued run is cancelled without running;
  - a node that doesn't stop is given 5 s more, then abandoned. If it had already sent something, the outcome is uncertain.
- **Registration** (connector spec §10): the engine refuses to start if a node type has two implementations, an implementation has no manifest, or a manifest has no implementation.
- **Node logs:** values under secret-looking keys are replaced with `[redacted]` before they reach the log.
- **A store write failure** stops the run at once, and no node is reported as failed for it (§7).

**`@nexus/nodes`: the five first-release nodes** (workflow spec §6), behind the connector contract (connector spec §7). They reach the outside only through the host's adapters, return errors instead of throwing, and respect their signal.

- **Manual Trigger:** the run's input, or `sampleInput` when there is none.
- **HTTP Request:**
  - every method, query parameters added before a `#`, JSON and text bodies, and the four response formats;
  - the operation record keeps the method and the address without its query string, so no parameter value is stored;
  - error statuses carry the status, whether it is temporary, and the `Retry-After` wait.
- **Condition:** all 16 operators. No type conversion, text compared by Unicode code point, and a missing value is never an error (§6.3).
- **Transform/JSON:** build, parse and stringify.
- **Save File:**
  - text, JSON and base64, with strict base64 decoding;
  - safe file names only: no slashes, no control characters, no leading dot;
  - a MIME type from the extension;
  - a write that may have happened is uncertain.

**`@nexus/testing`: shared doubles, fixtures and the conformance runner.**

- **Doubles:**
  - a fake clock;
  - seeded IDs;
  - an HTTP double that can refuse, drop, hang, ignore its signal, or throw;
  - two file doubles: the PWA's "offer a download" and the worker's folder.
- **38 run fixtures, each run as both the worker and the PWA:** the 13 Gate 1 fixtures ported, and 25 new ones.
- **Checks on every run, whatever the fixture expects:**
  - no request with a side effect reaches its destination without a stored "may have been sent" record first (R1);
  - every state change is legal and follows the one before;
  - a node never runs again after its operation became uncertain (R2).
- **A digest of every result,** so two runtimes can be compared exactly.

**Browser conformance** (proofs 1 and 6; OQ-T1): `pnpm run test:browsers` loads the built packages into real browser engines with Playwright and runs every fixture there. The digest must equal Node's. It also checks the definition hash in the browser against the separate implementation's values (workflow spec §15 item 7, the half Phase 2 left for Phase 3). The page is offline: every request to anything but the test origin is refused.

## 2. Files created or modified

**Created:**
- `packages/engine/src/`: `engine.ts`, `errors.ts`, `journal.ts`, `policy.ts`, `states.ts`, `store.ts`, `types.ts`, `globals.d.ts`;
- `packages/nodes/src/`: `manual-trigger.ts`, `http-request.ts`, `condition.ts`, `transform-json.ts`, `save-file.ts`, `bytes.ts`, `json.ts`, `globals.d.ts`;
- `packages/testing/src/`: `doubles.ts`, `fixtures.ts`, `runner.ts`, `globals.d.ts`;
- `packages/testing/scripts/browser-conformance.mjs`;
- `packages/schema/src/config-walk.ts`: config walking, moved out of `validate.ts`, and `resolveConfig`;
- tests: `packages/engine/test/engine.test.ts`, `packages/nodes/test/nodes.test.ts`, `packages/testing/test/conformance.test.ts`;
- this report.

**Modified:**
- `packages/engine`, `packages/nodes`, `packages/testing`: `src/index.ts` exports. `@nexus/testing` now depends on `@nexus/nodes`;
- `packages/schema`:
  - `scripts/generate.mjs` now writes Ajv's two small run-time helpers into the generated file, so it imports nothing and loads in a browser. It also generates an output check for each node port;
  - `registry.ts` holds the output checks;
  - `manifests/core.condition@1.json` marks Condition's rule values with `x-nexus-missing`, so a missing value becomes the "missing" marker instead of an error;
  - `package.json`: `ajv` moves to `devDependencies`, because nothing loads it at run time any more;
- root `package.json`: `playwright` 1.63.0 (approved, D-075 OQ-T1), and the `build` and `test:browsers` scripts;
- `.github/workflows/ci.yml`: a new `browsers` job (Linux, Node 24, Chromium and WebKit). Still no third-party actions, read-only;
- `eslint.config.js`: build scripts may use `URL`;
- `pnpm-lock.yaml`;
- the decision log (D-077), the Gate 2 plan, the implementation plan's Gate 2 line, the docs index, and the Phase 2 report's pointer to this one.

The roadmap was not touched.

## 3. Architecture changes

None. The engine, nodes and adapter interfaces follow architecture §4 and ADR-0003: platform-neutral packages with no Node or DOM types, and the platform reached only through adapters the host gives. One addition to the connector contract is **Proposed**, not decided: see §8 item 4.

## 4. Tests run and actual results

| Run | Result |
| --- | --- |
| This container, Node 24.24.0, `pnpm run check` | Type-check, lint and format clean; **311 of 311 tests passed** (122 new) |
| This container, Node 22.24.0, the CI command (`npx -p node@22 … pnpm install --frozen-lockfile && pnpm run check`) | **311 of 311 passed** |
| This container, `pnpm run test:browsers --browsers chromium` | Node 74 of 74, Chromium 158 74 of 74, **the same digest**; 3 of 3 definition hashes match |
| GitHub CI, pull request #71, `browsers` job | Node 74 of 74; Chromium 153 and **WebKit 26.6** 74 of 74 each, **the same digest as Node**; 3 of 3 definition hashes match in both |
| GitHub CI, pull request #71, Linux, Node 24 and 22 | **Passed** (every check) |

**The run fixtures** (74 runs: 38 fixtures, each as worker and PWA, except two that need the worker's folder):

| Group | What it shows |
| --- | --- |
| F01 to F03 | The §3.1 example: orders found, no orders (the untaken branch skipped), and a 404 handled by the error port |
| F04, F06, P05, P06, P08, P20, P24 | Retries: 1 s then 2 s; none without a retry setting; `Retry-After` honoured; a wait past the 30 s window or the run's limit not taken; a GET that timed out retried |
| F05 | `maxAttempts` 5 is refused at validation (D-073); nothing runs |
| F07, F09, P01, P03, P04, P09, P11, P18, P23 | Uncertain outcomes: a POST or PUT with no answer, a 5xx, a 429, a dropped connection, a node that won't stop, a cancel while waiting, an adapter that throws after sending, a write that may have happened. Every one ends in `needs_attention` with one request at most |
| F08, P02, P21 | Known outcomes: refused before sending (retried), a 404 to a POST (a known failure), a file name already taken |
| F10 to F13, P14, P25 | Type mismatch, a missing value, templates, an unknown node type, a missing reference to an error port, bad JSON to an error port |
| P10, P12, P13 | Cancel while waiting, cancel before starting, the same submission twice |
| P15 | A plain `http://` address from a variable: allowed in the worker, refused at run time in the PWA |
| P16, P17, P19, P22 | Base64 files, a response over 10 MiB, an adapter that throws on a GET, renaming a taken file name |

**What changed from Gate 1's expectations**, as decided:
- **F05** used to show the cap at 3 attempts at run time; `maxAttempts` 5 is now refused before running (D-073).
- **F09**, a POST answered 503, used to be a known failure; D-075 makes it uncertain, so the run needs attention.
- The proof's capability name `network.fetch` became the connector spec's `network.outbound` and `network.outbound.cors`.

**Unit tests:**
- **Engine:**
  - the states and transitions;
  - the retry policy and Retry-After;
  - registration;
  - the journal stays append-only, and rebuilding the view from it gives the same view;
  - submission dedupe, cancelling, log redaction;
  - a store failure;
  - outputs on a port the node lacks or of the wrong shape;
  - the signal's reason at a time limit;
  - three guards no built-in node reaches.
- **Nodes:** each node directly, with a recording context.

**Mutation check:** 18 deliberate breakages. **15 are caught**, including:
- no "may have been sent" record before sending or writing;
- retrying unsafe requests;
- 429 treated as known;
- no retry window;
- backoff ignored;
- no node time limit;
- no submission dedupe;
- no attempt cap;
- query values kept in the record;
- no log redaction.

The 3 not caught are second guards behind a first one that already stops the same case, so no test can reach them through the engine:
- retrying an `applied` outcome is already stopped by the "nothing happened outside" rule;
- the branch-port check in scheduling is already done by the skip step;
- finishing with an unresolved operation can't happen while every uncertain outcome stops the run. It matters again in Phase 4, with recovery.

## 5. Known limitations

- **Memory only.** Nothing survives a restart. Durable stores (SQLite, IndexedDB), recovery, reconciliation, the fault matrix (G1-4, G1-12) and the ownership lock are Phase 4.
- **No real adapters yet.** The nodes run against the adapter interfaces. The real `fetch` and file-system adapters belong to the worker and the PWA apps, which come later. Every Phase 3 result uses the doubles.
- **`needs_attention` has no way out yet.** The user's decision (mark done, retry, fail) needs the UI and Phase 4's records.
- **WebKit isn't installed in this container,** so it runs only in CI (where it passed).
- **Lint is still not type-aware** (Phase 1 §5).

## 6. Remaining risks

| Risk | Mitigation |
| --- | --- |
| A real adapter reports "not sent" when it can't prove it | The adapter contract says `sent: false` only with proof (R1). The Phase 4 fault matrix and the real adapters' own tests must check it |
| The 5 s stop grace is wrong for a slow device | It is an engine option, marked ASSUMPTION; Phase 4's fault tests will exercise it |
| Browser and Node drift apart | The digest comparison fails CI on any difference |
| CI is still not required before merging | **The owner** turns it on (§9) |

## 7. Acceptance criteria (Gate 2 plan, Phase 3)

| Criterion | Result |
| --- | --- |
| The run fixtures pass in Node and in a browser engine (proofs 1 and 6, D-039) | **Passed:** Node 24 and 22, Chromium and WebKit, all with the same digest |
| G1-3 conformance passes again on product code | **Passed:** all 13 fixtures, with F05 and F09 updated as decided |
| No uncertain operation is ever retried blindly | **Passed:** checked on every run, and by the mutation check |
| Also: the browser half of the hash test and the run-time graph fixtures, left from Phase 2 | **Passed** |
| Only approved dependencies added | **Passed:** `playwright` 1.63.0 (OQ-T1). `ajv` moved to a build-time dependency |

**Failed:** none.

## 8. Findings and assumptions for the owner

Nothing here changes an approved decision. Each point is marked `ASSUMPTION` or Proposed in the code.

1. **408 and 429 on a request with a side effect are uncertain** (ASSUMPTION). D-075 lists them as temporary, apart from the known 4xx failures, so a POST answered 429 is treated like a 5xx: it may have had its effect, so it isn't retried and the run needs attention. A GET answered 429 is retried.
2. **Which requests are safe to retry.** The HTTP node's manifest says GET and HEAD have no side effects. The engine retries those, and anything proven not sent, and nothing else.
3. **The stop grace is 5 s** (ASSUMPTION; execution spec §12.1 leaves the value Open).
4. **How a node marks "may have been sent"** (Proposed). Connector spec §7 rule 4 says a node records its intent before a side effect, but doesn't say how the engine learns the moment it is sent. Here, recording the intent returns a handle. The node calls `dispatching()` just before sending, and the engine stores that before the request leaves. The tests check it on every request.
5. **A JSON `null` input counts as no input,** so Manual Trigger uses its `sampleInput`.
6. **A node that throws after sending** is treated as uncertain, not as a known failure.
7. **The run's default time limit** is the workflow spec's 10 minutes (§3.3).

## 9. Recommended next step

1. **The owner: turn on the required checks.** This session can't change repository settings. GitHub refused it: "Write access to this GitHub API path is not permitted through this proxy". In GitHub:
   1. open the repository → **Settings** → **Branches**;
   2. add a branch protection rule (or ruleset) for `main`;
   3. tick **Require status checks to pass before merging**;
   4. pick **linux (24)**, **linux (22)** and **browsers** from the "Checks" workflow;
   5. save.
2. **The owner, when convenient:** §8 items 1 and 4. Nothing waits on them.
3. **Phase 4, durable execution:**
   - `better-sqlite3` 13.2.0 is approved;
   - it needs the storage-full prompt the owner described on 17 December: offer local storage or the user's chosen cloud (Google Cloud, iCloud or their own server), with retention up to the user.

   Starting Phase 4 is its own step under engineering rules §11.
