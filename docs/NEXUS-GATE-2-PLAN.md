# NEXUS Gate 2 Plan: a reliable single-runtime engine

**Status:** **Approved by the product owner, 17 December 2026 (D-073)**, with Phase 1 and its dependency list (§4.1). Phase 2 to 5 decisions made so far are recorded in §4.3. Phase 3's values were reviewed in §4.4 and approved (D-075). **Phase 2 built,** 17 December 2026 ([report](NEXUS-GATE-2-PHASE-2-REPORT.md), D-076). **Phase 3 built,** 17 December 2026 ([report](NEXUS-GATE-2-PHASE-3-REPORT.md), D-077). Phase 4's decisions (OQ-7, OQ-10) are in §4.5 (D-078). **Phase 4 built,** 17 December 2026 ([report](NEXUS-GATE-2-PHASE-4-REPORT.md), D-079). Phase 5's decisions are in §4.6 (D-080). **Phase 5 built,** 18 December 2026 ([report](NEXUS-GATE-2-PHASE-5-REPORT.md), D-081). **Gate 2 reviewed: Conditional Pass,** 18 December 2026 ([completion report](NEXUS-GATE-2-COMPLETION-REPORT.md), D-082), for the owner's review. Each later phase still starts only after the decisions it needs are made. Drafted 17 December 2026 (D-072).
**Purpose:** The "before" step of engineering rules §11 for Gate 2. It covers:
- the starting point in the repository;
- the work in each of the five phases;
- the risks and dependencies;
- the decisions the owner must make, and when.

It expands implementation plan §5 and replaces none of it.

**Labels:** **Approved**, **Proposed** and **Open** as in the specs (D-042). Anything this plan adds is Proposed until the owner approves it.

---

## 1. What Gate 2 delivers

**Gate 2 passes when** (implementation plan §5):
- a workflow using all five nodes runs end to end on the Node runtime;
- it survives a crash at every fault point;
- it leaves a complete and truthful history;
- it passes every critical conformance test (T5).

Ownership on one runtime is enforced by D-056, proved in G1-5.

**The first runtime is Node on Linux** (Proposed, implementation plan §5): the container and CI can test it automatically. From Phase 3, the shared engine also runs its conformance fixtures in a browser engine, so the PWA (Gate 3a) gets the same engine rather than a port (D-039).

**Not in Gate 2:**
- the PWA user interface and the desktop app (Gate 3);
- several devices working together (Gate 4);
- AI (a track that starts after Gate 2);
- scheduled triggers on a server (Gate 3b).

## 2. Starting point (inspected 17 December 2026)

- **The repository has no application code.** There is no `package.json`, `apps/` or `packages/` at the root. Only `docs/`, `proofs/`, `.github/` and the README exist.
- **The specifications Gate 2 builds on are Approved:**
  - workflow spec and connector spec (8 December 2026, superseded in part);
  - execution, database and security specs, v1.0 (12 December 2026, D-048).
- **Gate 1 evidence feeds Gate 2** (D-071):
  - G1-1 adopted `better-sqlite3` (D-057), on two conditions: install without install scripts, and one writer per store;
  - G1-3, G1-4 and G1-12 ran on a throwaway proof engine, and are repeated as Phase 3 and 4 acceptance tests (D-054);
  - G1-5 is the ownership mechanism (D-056);
  - G1-11 lifecycle (export, retention, deletion, snapshot) is a candidate for Phase 5.
- **Proof code is not reused as product code.** The proofs are evidence; the product code is written fresh against the specs, with the proofs' checks as the bar to meet.
- **CI:** one workflow exists, for proofs only. It uses read-only permissions, no third-party actions, and Node fetched with `npx`. macOS machines were not assigned on 15 December.

## 3. The phases

Each phase runs on its own branch with pull requests and ends with a completion report (engineering rules §11). The phase names follow ADR-0003 §5.

### Phase 1: Repository foundation

**Builds:**
- a pnpm workspace;
- strict TypeScript, Vitest, ESLint and Prettier;
- empty typed packages: `schema`, `engine`, `nodes`, `storage`, `testing` (ADR-0003 §1);
- `apps/worker` as an empty command-line entry point;
- dependency-boundary checks;
- CI on every pull request.

**Boundary rules, enforced** (ADR-0003 §1):
- `packages/*` may not import `apps/*`;
- `engine` and `schema` may not import Node-only or browser-only APIs.

The candidate is ESLint's own import restrictions, which add no extra dependency. A test proves that breaking a rule fails CI.

**CI** (Proposed), in the same style as Gate 1:
- read-only permissions and no third-party actions;
- Node 24 and 22 on Linux on every pull request;
- macOS and Windows weekly and by hand, so a missing macOS machine doesn't block pull requests.

**Accepted when:**
- a clean install from the lockfile works;
- type-check, lint and tests pass locally and in CI;
- a boundary violation fails;
- no workflow, execution or storage logic exists.

**Needs before it starts:** OQ-P2, the exact dependency list (§4.1).

### Phase 2: Workflow definition (`packages/schema`)

**Builds:**
- the workflow JSON Schema;
- an Ajv validator;
- the node-manifest meta-schema;
- templates per ADR-0004;
- canonical JSON and the workflow hash;
- the migration framework.

**Accepted when:** the workflow spec §15 fixtures pass (valid, invalid, graph, template, node, migration, hash), and the format part of architecture proof 5 passes (D-039).

**Result (D-076):** built, 17 December 2026. Every §15 fixture group passes on Node, and so does the format part of proof 5. The browser half of the hash test and the run-time graph fixtures (execution order, skipped branches) run in Phase 3 ([report](NEXUS-GATE-2-PHASE-2-REPORT.md)).

**Needs before it starts:**
- **OQ-5:** whether `retry.maxAttempts` above 3 is rejected at validation or capped. Recommendation: reject it, so a workflow never silently does less than it says.
- Adding `ajv` as a dependency (named in ADR-0003).

### Phase 3: Core engine (`packages/engine`, `packages/nodes`)

**Builds:**
- one node at a time, with branching, error ports and skipped branches;
- capability checks, timeouts and cancellation;
- retries within the cap of 3 (R3);
- the eleven run states (D-046), and Run and Attempt IDs (ESR-3);
- the five first-release nodes (T3), behind the connector contract.

**Accepted when:**
- the run fixtures pass in Node and in a browser engine (proofs 1 and 6, D-039);
- G1-3 conformance passes again on product code;
- no uncertain operation is ever retried blindly.

**Needs before it starts:**
- **OQ-4:** retry backoff, the total retry window and which errors count as transient. G1-12 assumed: 1 s then 2 s, a 30 s window, and statuses 408, 429, 500, 502, 503 and 504.
- **OQ-6:** how a connector's `outcome` (`none`, `uncertain`, `applied`) maps to the run outcomes. G1-12 assumed: a POST answered with an error status is a known failure and is not retried.
- **OQ-T1:** the browser test tool. Recommendation: Playwright's Chromium, as Gate 1 used; WebKit too if it runs in CI.
- **OQ-9:** duplicate-submission identity and window.

**Result (D-077):** built, 17 December 2026. The run fixtures pass in Node, Chromium and WebKit with the same digest, G1-3 passes again on product code, and no uncertain operation is retried ([report](NEXUS-GATE-2-PHASE-3-REPORT.md)).

### Phase 4: Durable execution (`packages/storage`, SQLite adapter)

**Builds:**
- the storage-adapter contract and its conformance suite;
- an in-memory adapter and the SQLite adapter (`better-sqlite3`, installed with install scripts skipped);
- checkpoints, operation records, recovery and reconciliation (execution spec §8 to §11);
- the D-056 ownership lock in the worker.

**Accepted when:**
- every fault point in testing standards §5.1 passes;
- G1-4 and G1-12 pass again on product code;
- the G1-5 checks pass against the worker.

**Needs before it starts:**
- **OQ-7:** safe-checkpoint compatibility and the recovery event model. Recommendation: take them from what G1-4 and G1-13 used, then approve.
- **OQ-10:** resource limits and storage-full behaviour.
- Adding `better-sqlite3` 13.2.0 as a dependency (adopted, D-057).

**Decided (D-078):** OQ-7 and OQ-10, in §4.5.

**Result (D-079):** built, 17 December 2026. All 33 interruption cases pass, by crash and by failed write, in Node (memory and SQLite), Chromium and WebKit; 20 of them again with a real `SIGKILL` of the worker. G1-4 and G1-12 pass again on product code, and all G1-5 checks pass against the worker ([report](NEXUS-GATE-2-PHASE-4-REPORT.md)).

### Phase 5: Storage and security foundation

**Builds:**
- migrations;
- retention, export and import with review, and deletion that leaves no trace (G1-11 candidate);
- redaction and audit events;
- network protections (security spec §8: blocking server-side request forgery, file limits);
- import review.

**Accepted when:** the security spec §15 items that apply to the Node runtime pass.

**Needs before it starts:**
- the retention defaults per category;
- the export format version.

**Decided (D-080):** keep everything by default, confirmed by the owner on 18 December 2026; the security spec's Proposed controls as built (§4.6).

**Result (D-081):** built, 18 December 2026. Every security spec §15 item that applies to the Node runtime passes: SSRF, file limits, redaction, store migrations (with a real `SIGKILL` mid-migration), malicious and malformed imports, and the audit history. Deletion leaves no trace in the store's files, and with the default nothing is ever deleted ([report](NEXUS-GATE-2-PHASE-5-REPORT.md)).

Backup is not in Gate 2's acceptance. Its encryption design waits on condition 3 (D-071) and a security review.

## 4. Decisions for the owner

### 4.1 Now, to start Phase 1 (OQ-P2): the dependency list

These are development tools only; none ships to users. Versions were checked on the npm registry on 17 December 2026, and the exact versions are pinned in the lockfile.

| Tool | Version | Why |
| --- | --- | --- |
| Node.js | 24 (22 also tested) | ADR-0003 |
| pnpm | 12.x | ADR-0003. It blocks install scripts unless a package is allowed, which suits the G1-1 condition. |
| TypeScript | **6.0.x, not 7.0** | **Finding:** TypeScript 7.0.2 is the newest, but `typescript-eslint` 8.76 supports only versions below 6.1, so lint would break. Move to 7 when `typescript-eslint` supports it. |
| Vitest | 5.1.x | ADR-0003 |
| ESLint, `@eslint/js` | 10.x | ADR-0003 |
| `typescript-eslint` | 8.76.x | Type-aware lint for strict TypeScript |
| Prettier | 3.10.x | ADR-0003 |
| `@types/node` | 24.x | Types for `apps/worker` only |

Nothing else is added. `ajv` (Phase 2) and `better-sqlite3` (Phase 4) are approved by name and are added in their own phases.

### 4.2 Before Phase 2 to Phase 5

| When | Decision | Recommendation |
| --- | --- | --- |
| Phase 2 | OQ-5: reject or cap `maxAttempts` above 3 | **Decided: reject, with a diagnosed error (§4.3)** |
| Phase 3 | OQ-4: retry values and transient errors | Adopt the G1-12 values as first-release defaults, tunable later |
| Phase 3 | OQ-6: connector outcome mapping | Adopt the G1-12 mapping: `none` is a known failure, `uncertain` needs reconciliation or the user, `applied` is success |
| Phase 3 | OQ-T1: browser test tool | Playwright Chromium (WebKit if available) |
| Phase 3 | OQ-9: duplicate-submission identity | ~~Workflow ID, trigger and a time window~~ **withdrawn** (conflicts with EX-14); see §4.4 |
| Phase 4 | OQ-7, OQ-10 | **Decided (§4.5, D-078)** |
| Phase 4, 5 | Storage full; retention; export format version | **Decided (§4.3)** |

### 4.3 Owner decisions, 17 December 2026 (Approved, D-073)

**Phase 2 (OQ-5): reject, and diagnose the error the Handover's way.**
A workflow with `retry.maxAttempts` above 3 is **rejected at validation**, never silently capped. The rejection is reported the way the Handover's approved failure architecture requires (EX-01, EX-02, explainable failure diagnosis):
- a **structured error**, not only a message: the workflow, node, field, rule broken, and the value found. This is the "failure fingerprint" the AI Supervisor will use later.
- a **plain-language explanation** that separates what was found from what to do. For example: "this node asks for 5 tries; the most allowed is 3; set 3 or fewer".
- a **cause category:** a validation rejection is always "likely workflow problem", with the evidence shown.
- **it works without AI.** Deterministic workflows stay usable without AI (T5), so the validator's own report is complete. When the AI Supervisor track arrives, it may explain the report further but can never override the rejection: the deterministic checks decide (EX-02 risk gate).

Every Phase 2 validation error follows this same shape, not only this one.

**Phase 4 (OQ-D7, in part): storage full.**
When storage is full or nearly full:
1. NEXUS **stops starting consequential work.** It keeps the records needed to reconcile active or uncertain operations (Handover: "if critical persistence fails, stop dispatching consequential work"). Nothing is deleted to make room.
2. It then **prompts the user to move or back up data** to a destination the user chooses:
   - **local storage:** another folder or drive on the same machine;
   - **a cloud service in the user's own account:** iCloud Drive, or Google (Google Drive, or the user's own Google Cloud storage);
   - **the user's own server (VPS).**

This follows the Handover's approved backup directions (Group G: G1 A user-owned destinations, G2 B local plus optional separate destination). NEXUS hosts no storage. Each destination's availability and permissions are disclosed. Moved or backed-up data is protected as D-068 decided.

**In Gate 2:**
- full and near-full detection, the safe stop, and the prompt are built and tested on Node;
- the local-folder destination is built;
- the cloud and server destinations are **Gate 3 work**, because connecting an account needs its own approval (Group G boundary).

The reserve size and the "nearly full" threshold stay Open (measured in Phase 4).

**Phase 5 (OQ-D8, in part): how long data is kept is up to the user.**
Retention is set by the user, per category (EX-13: execution history, diagnostics, workflow definitions, outputs and files, AI memories), because the user can keep copies in local storage, a cloud or their own server.
- **Default: keep everything** until the user chooses otherwise. NEXUS deletes nothing automatically by default.
- **Always kept, whatever the setting:** records needed to reconcile an active or uncertain run (database spec §3, Approved).
- **Before the user shortens retention,** NEXUS offers a backup first.

**Phase 5: export format version (recommended, owner said "do whatever is recommended").**
- The package is canonical JSON with a manifest that gives `format: "nexus-export"` and `formatVersion: "1.0"`, and a SHA-256 checksum per part. This is the G1-11 candidate, which passed on Node and in Chromium.
- **Major version** changes when an older NEXUS couldn't read the package correctly. An older NEXUS **refuses** a newer major version with a clear message.
- **Minor version** adds only optional fields. An older NEXUS imports a newer minor version and **warns** that some details may be dropped.
- Newer NEXUS versions import every older version, upgrading it through the migration framework (Phase 2).
- Secrets and device-trust material are never in an export (G3 A).

### 4.4 Phase 3 decisions: review for the owner

**Approved by the owner, 17 December 2026 (D-075): all four recommendations below.** The owner asked for these to be checked and reviewed back before deciding. They are checked against the Handover's Approved rules R1 to R4 and EX-14, and the Gate 1 evidence (G1-12). ~~None is decided yet.~~ Decided: D-075.

**OQ-4: retry timing and which errors are worth retrying.**
- **Approved (R3):** at most 2 automatic retries after the first try (3 in total); exponential backoff; a maximum total retry window; retry only errors explicitly classed as temporary; a connector may be stricter. Retry only when R2 allows it: the action was proven not sent, or it is proven safe to repeat.
- **Recommendation:** the G1-12 values as first-release defaults:
  - waits of 1 s, then 2 s;
  - 30 s total;
  - temporary means: the connection failed before anything was sent; or HTTP 408, 429, 500, 502, 503, 504;
  - honour a server's `Retry-After` if it fits inside the 30 s.
- **Effect:** the numbers can be tuned later per connector. They are only the ceiling's defaults.

**OQ-6: what counts as "definitely failed" versus "unsure".**

The connector reports `none`, `uncertain` or `applied`. The Approved outcomes are R1's:
- **not sent;**
- **sent;**
- **succeeded;**
- **failed, known:** "failure is confirmed and there is no unresolved side effect";
- **uncertain;**
- **cancelled before sending.**

Recommended mapping:

| Connector reports | Before sending | After sending |
| --- | --- | --- |
| `none` | Not sent (may retry if temporary) | Failed, known |
| `applied` | (impossible) | Succeeded, or failed with the effect applied: no retry |
| `uncertain` | (impossible) | Uncertain: check with the service (R4); if still unclear, pause and ask the user |

**Review finding: one Gate 1 assumption doesn't fit R1.** G1-12 assumed that a POST answered with an error status is "failed, known". R1 requires *no unresolved side effect* for "failed, known", but a 5xx answer doesn't prove the request had no effect.

**Recommendation:**
- 4xx answers, except 408 and 429, are **failed, known**;
- a 5xx answer to a request not proven safe to repeat is **uncertain**: check with the service, or else pause and ask.

This is safer than G1-12, and it means more "did this happen?" questions for the user (G1-12 finding F2).

**OQ-9 (EX-14): recognising a repeated tap of the same run.**
- **Approved (EX-14):** protection is scoped to the same submission, *not* the workflow; "run again" creates a new run; a running workflow doesn't block an intentional new run.
- **Correction to §4.2:** its earlier "workflow ID, trigger and a time window" recommendation scoped by workflow, which EX-14 rules out. It is withdrawn.
- **Recommendation:**
  - each press of **Run** creates a **submission ID** on the device, saved before the request is sent, so a reload resends the same ID;
  - the engine keeps one run per submission ID, and a repeat gets the existing run back;
  - **Run again** makes a new submission ID;
  - no time window is needed, because the ID itself is unique. This avoids inventing a number, which EX-14 says not to do.

**OQ-T1: the browser used for testing.**
- **Recommendation:** add **Playwright** (a development dependency) to run the engine's conformance fixtures in **Chromium and WebKit** in CI. WebKit is the engine behind Safari, so it's the closest automated check for the iPad and iPhone, though not identical. Gate 1 used Chromium only.
- **Effect:** one more dependency, installed only in the Phase 3 CI job.

**Settings that are yours (not mine):** making the Phase 1 CI check required before merging into `main`, in repository Settings, then Branches.

### 4.5 Phase 4 decisions: OQ-7 and OQ-10 (D-078)

**Approved under the owner's standing instruction, 17 December 2026** ("approve anything that needs my approval and dont ask any further question, and then check back for anything critical or risky"). Each choice below follows the Gate 1 candidates (G1-4, G1-5, G1-12, G1-13) and the Handover's Approved runtime rules (D-069, decisions 1 to 5). The owner is asked to look back at the items marked **for review**.

**OQ-7: the safe checkpoint, compatibility, and the recovery event model.**
- **Safe checkpoint:** the last stored node result (finished or skipped), together with every operation outcome. A node that had started but has no stored result is not a checkpoint: it runs again only if it is proven to have had no effect.
- **Compatible means all of these:**
  1. the stored workflow still gives its recorded definition hash;
  2. it still passes validation with this runtime's capabilities;
  3. every completed node's result is there;
  4. this runtime still owns the data (D-056).

  If any fails, the run is not continued: it goes to `needs_attention`, and the user decides.
- **Reconciliation, before any plan:**
  - an operation with an intent but no dispatch record is "not dispatched";
  - a file write that may have happened is checked by name, size and SHA-256. Writes go to a temporary file first and are renamed only when complete, so a crash leaves either the whole file or none. **ASSUMPTION, for review:** an identical file already under one of the names the write could have used counts as this write, because the two can't be told apart and have the same effect;
  - an HTTP request that may have been sent is "uncertain": HTTP Request v1 has no status lookup (R4). The user checks with the service, then says whether it happened.
- **The event model:** each step is a journal event, appended and never rewritten:
  - `interrupted`;
  - inspection (`recovery.inspected`) and the outcomes it settled;
  - the plan (`recovery.plan`, with a plan ID: a SHA-256 of the plan);
  - `awaiting_approval`;
  - the user's decision (`recovery.decision`);
  - `recovering`;
  - a new Execution Attempt under the same Run ID;
  - `node.reset` for each node that runs again.
- **Approval binds to the plan ID (T5).** Approving any other plan changes nothing and parks the run `on_hold`; inspecting again makes a new plan.
- A crash during `recovering` parks the run `on_hold` (or `needs_attention` if an action became uncertain). §6.3 has no `recovering → interrupted`, so it never continues on its own.
- **ASSUMPTION, for review:** a run's time limit counts from the start of each attempt.

**OQ-10: resource limits and storage full (with D-073).**
- **When it is checked:** before a run starts and before each node.
  - **Low before a run starts:** the run stays `queued` and nothing is written.
  - **Low before a node:** the run records `storage.low` and pauses (`on_hold`) at that node boundary. It continues through inspection and approval once there is room.
- **A write that fails** (disk full or any other cause) stops the engine at once. Nothing is reported as a node failure (§7). After a restart, the run recovers as above. Nothing is ever deleted to make room.
- **Thresholds, ASSUMPTION, for review** (D-073 leaves them Open, to be measured): stop starting work below **256 MiB** free, and keep **64 MiB** for the records needed to settle unfinished actions. Measured in Phase 4: about 7 KB per run of the test workflow, so 64 MiB holds about 9,800 such runs' records. A single node output can be up to 10 MiB.
- **The prompt:** it lists the destinations of D-073. In Gate 2 only the local folder works: a checked copy of the data, as protected as the data where it is now. iCloud Drive, Google and the user's own server are shown as coming in Gate 3. **For review:** the copy is not an encrypted backup. Encrypted backup still waits for D-071's condition 3 and a security review.
- **Other limits stay Open:** how many runs may go at once, and memory use. Neither is limited in Gate 2, and this is disclosed. The worker starts no run on its own yet.

### 4.6 Phase 5 decisions (D-080)

**Owner, 18 December 2026:** "Start phase 5, keep everything by default". This confirms §4.3: every retention category defaults to "kept until you delete it", and NEXUS deletes nothing automatically by default.

**Under the owner's standing instruction, for review:** the security spec's Proposed controls, built in the worker:
- **§8.2:**
  - the blocked ranges;
  - every resolved address checked, and the checked address used;
  - redirects checked again;
  - `HOST_NOT_ALLOWED` before sending;
  - a private-network setting, off by default and audited.
- **§8.3:** names checked again, the folder's real path, no link followed.
- **§10.3:** import review, and imported workflows switched off until their first run is confirmed.
- **§11.3:** redaction before anything is stored.
- **§12:** the audit events the worker has.

**ASSUMPTIONS, for review:**
- the private-network setting never opens link-local (cloud metadata) or the other special ranges;
- the reserved ranges beyond the spec's list (OQ-S4) are IANA's special-purpose blocks;
- Windows' reserved file names are refused everywhere;
- packages up to 50 MB;
- retention can be set for history and diagnostics only in Gate 2, and shortening it asks for a copy first.

## 5. Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Tool versions move fast (TypeScript 7 already) | Upgrades break lint or tests | Pin in the lockfile; upgrade deliberately, one tool at a time |
| Native SQLite binary on install | Install fails where no C++ toolchain exists (G1-1 on Windows) | Skip install scripts; use the shipped binary; CI on all three systems |
| Engine drifts between Node and browser | The PWA behaves differently | Conformance fixtures in both from Phase 3 (D-039) |
| macOS CI machines unavailable | Desktop evidence gaps | Linux and Windows on every pull request; macOS weekly and before each phase report |
| Open values (OQ-4, OQ-6, OQ-10) decided late | Phase 3 or 4 stalls | Decide each before its phase starts (§4.2) |
| The PWA move (D-050) still to do | Data stored under the old address would be lost | Not affected in Gate 2 (no PWA); do it before Gate 3a holds real data |

## 6. Order

Phases run in order, each with its own approval and report:

**1 → 2 → 3 → 4 → 5 → the Gate 2 completion report.**

The owner's device checks (D-071 conditions 1 to 3) can run alongside, since Gate 2 holds no real user data.
