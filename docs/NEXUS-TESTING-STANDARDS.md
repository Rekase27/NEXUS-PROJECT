# NEXUS Testing Standards

**Status:** **Approved** v1.0 (12 December 2026, D-048). Items labelled Proposed or Open inside it keep that label until separately decided.
**Date:** 12 December 2026
**Scope:** How NEXUS is tested and how test results count as evidence. It covers the kinds of test, the shared fixtures every runtime must pass, fault injection, determinism, CI gates, manual device checks, and how acceptance criteria and gate proofs are tied to tests.

**Replaces an earlier unreviewed draft.** That draft predated decisions D-042 to D-047 and the 11 December Handover decisions. It used an outdated state list, retry model and ownership mechanism (leases and fencing tokens). Appendix A lists what changed.

**How to read the labels:**
- **Approved** means the product owner decided it. The source is cited: an engineering rule, a decision-log entry, an ADR, or a section of the Notion Master Project Handover.
- **Proposed** means it is this document's recommendation and needs approval.
- **Open** means a decision has not been made.

A Draft binds only where it repeats an approved decision (D-042).

**Sources:**
- engineering rules §9;
- ADR-0002 §1; ADR-0003 §2;
- decisions D-039, D-044, D-045, D-046 and D-047;
- the Handover's Groups F, L and N, Group S (S9), architecture readiness Section N, the engineering sequence T8 (Gates 0 to 5), the checklists in the Handover's 11 December gap audit (findings, not approved decisions), and the six Execution Specification v0.2 review decisions (ESR-1 to ESR-6);
- workflow spec §15, connector spec §13, execution spec §16, database spec §12 and security spec §15.

---

## 1. Principles

### 1.1 Approved

1. **Test every execution behaviour, and test failure and recovery, not only success** (engineering rules §9 rules 1 and 2).
2. **Test runtime compatibility and workflow version compatibility** (rule 3), and run the existing tests after every significant change (rule 4).
3. **Never disable, weaken or remove a test to make a build pass** (rule 5). A failing test is fixed, or the change that broke it is reverted. A test changes only when the approved behaviour it checks has changed, in the same pull request as that change.
4. **Shared workflow fixtures give the same results in every runtime that supports their capabilities** (rule 7; ADR-0002 §1). This is architecture proof 6, an early acceptance test in Phases 1 to 3 (D-039).
5. **Integration tests start in Phase 3.** Phase 13 is the final full-system gate, not the first run (rule 6).
6. **Conformance is platform-specific.** Each adapter and runtime proves the guarantees it claims. No runtime claims guarantees it hasn't proved, and NEXUS doesn't claim identical guarantees across platforms (Group F; Group L).
7. **Security tests prove enforcement at real platform boundaries,** not just declared configuration. A critical security failure blocks the relevant gate (S9; N9).
8. **Preview (mock) screens never count as acceptance evidence** (D-045).
9. **A passing test doesn't authorize release.** Release follows the gates and the product owner's approval (Group L; engineering rules §3).

### 1.2 Proposed

10. **Tests are deterministic** (§6). A flaky test is a bug.
11. **A test result reports what ran.** A fixture skipped because a runtime lacks a capability is reported as *not applicable*, never as passed.

## 2. Evidence and results (Approved, Section N; Group L)

Every gate proof and acceptance check is recorded with one of three results, with reproducible evidence:

| Result | Meaning |
|---|---|
| **Pass** | The behaviour was shown, and the evidence can be repeated. |
| **Conditional Pass** | It passed with a documented limitation that the product owner explicitly accepted. Without that acceptance it is not a pass. |
| **Fail** | The behaviour wasn't shown, or the evidence can't be repeated. |

**Fails that always block release** (Group L): data loss; unauthorized access; duplicate execution or duplicate side effects; corruption; unsafe ownership.

**Evidence record (Proposed):** what was tested and why, with requirement and gate IDs; the runtime, OS, browser or device and its version; the app build and commit; the fixture or test IDs; the steps; the observed result; the classification; and any accepted limitation, with who accepted it and when. Records live with the phase completion report (engineering rules §11). Device and manual checks use the same record.

## 3. Kinds of test (Proposed)

| Kind | Checks | Where it runs | From |
|---|---|---|---|
| **Unit** | One module in isolation | Node (Vitest, ADR-0003) | Phase 1 |
| **Contract** | Workflow documents against the schema and rules; node manifests against the meta-schema | Node | Phase 2 |
| **Engine conformance** | Shared run fixtures end to end (§4) | Node **and** a browser engine | Phases 1 to 3 (D-039) |
| **Adapter conformance** | Every storage adapter against one suite (database spec §12 item 1) | Each adapter in the runtime it serves | Before Gate 1 |
| **Integration** | The engine with real adapters: SQLite, a local HTTP test server, the file system | Node | Phase 3 |
| **Recovery and fault injection** | Crash points, storage failures, process kills, page reloads (§5) | Each runtime | Before Gate 1 |
| **Security** | Security spec §15 | At the real platform boundary | Gate 1 for the proof areas; Gate 5 for release |
| **End-to-end** | The PWA in a browser: build, run, history, errors | A browser engine | Increment 2 |
| **Device checks** | Lifecycle on real devices (§8) | Manual, on real hardware | Before Gate 1 |
| **Performance** | Measures in §9 | Each runtime | Phase 3 onwards |

## 4. Shared fixtures and run fixtures

### 4.1 Layout (Proposed)

Unit and integration tests sit next to the code: `src/<module>.test.ts`. Shared fixtures live in `packages/testing/fixtures/` (architecture §3):

```text
packages/testing/fixtures/
  workflows/valid/      Documents that must validate (workflow spec §15 items 1, 3)
  workflows/invalid/    One or more per validation code, with the expected code and path
  runs/                 Run fixtures (§4.2)
  migrations/           Before-and-after documents and store snapshots
  manifests/            Valid and invalid node manifests
  security/             Malicious inputs: imports, SSRF targets, injection cases
```

### 4.2 Run fixture format (Proposed)

A run fixture is a JSON file describing one run and what must come out of it.

| Field | Meaning |
|---|---|
| `workflow` | The workflow document, or a path to one in `workflows/valid/` |
| `input` | The run input |
| `requires` | Capabilities needed. A runtime without them reports the fixture as *not applicable*. |
| `http` | Recorded responses the HTTP test double returns, keyed by method and URL, including failures (§5.2) |
| `faults` | Optional fault-injection points (§5) |
| `expect.run.state` | The run's final state: one of the eleven states (execution spec §6; D-046) |
| `expect.run.handledErrors` | Whether the run ended "succeeded with handled errors" (execution spec §10) |
| `expect.nodes` | For each node: final state, port, output and error code if any |
| `expect.attempts` | For each node: the number of attempts. Never more than 3 in total (R3; ESR-2). |
| `expect.ids` | That `execution.id` (the Run ID) stays the same across attempts and `execution.attemptId` changes (ESR-3) |
| `expect.operations` | For side-effecting nodes: expected operation records and outcomes, including `uncertain` (R1; execution spec §10) |
| `expect.files` | Files Save File must produce, with their content hash |
| `expect.hash` | The workflow's definition hash (workflow spec §11.3) |

**One runner reads these fixtures in every runtime.** A fixture that passes in one runtime and fails in another that reports the same capabilities is a failure, not a platform difference to note. Capability differences show up as validation results, never as silent drift (execution spec §16 item 7).

## 5. Fault injection and recovery (Proposed)

### 5.1 Points

Every durability point in execution spec §16 item 2 is a named fault point. A test can stop or fail the run at it:

1. after run creation;
2. after the node-start checkpoint;
3. after operation intent, before dispatch;
4. right after dispatch;
5. after the response, before the result checkpoint;
6. after node completion, before the next node.

Each point is tested for a crash at that point and for a persistence failure at that point. **Pass condition:** recovery reaches the state execution spec §6 and §11 require, and no side effect is dispatched without a durable record. Uncertain outcomes go to reconciliation, never to a blind retry (T5; ESR-2).

### 5.2 Mechanisms

- **Storage:** a test adapter wraps a real adapter and can fail or stop at named points: before a write; after commit, before the engine sees the result; on quota or busy errors; during a migration.
- **HTTP:** a test double can fail before sending, after sending with no response, mid-response, by timing out, by redirecting and with any status.
- **Process kills (Node worker and server service):** the test starts the runtime as a child process, kills it at a fault point, restarts it and checks recovery.
- **PWA:** reload, close and suspension at fault points. A browser engine covers what it can. The rest goes to the device checks (§8).
- **Ownership:** two processes claim one store; a stale owner writes after losing ownership; a crash while holding ownership; two PWA contexts contend (execution spec §16 item 3). **Open:** the tests are written against the ownership mechanism once it is chosen. The lease, fencing and election design is still open.

## 6. Determinism (Proposed)

- **Time:** a fake clock. No test sleeps in real time.
- **IDs:** a seeded ID generator, so outputs can be compared exactly.
- **Network:** no automated test reaches the internet. Tests use a local HTTP server started by the test, or the HTTP double.
- **Files:** each test gets its own temporary folder, removed afterwards.
- **Secrets:** tests use fake credentials only, never real ones. Real-provider tests (for example the EX-16 AI-provider authentication proof) are run manually under §2 with the owner present.
- **Flaky tests:** a flaky test is fixed or its cause reverted. It isn't retried until it passes or marked to skip (§1.1 item 3).

## 7. CI gates

Every pull request runs these on GitHub Actions. All must pass before merging.

| Gate | Tool | Status |
|---|---|---|
| Install from lockfile | pnpm, frozen lockfile | Approved tool (ADR-0003 §2); command Proposed |
| Type-check | TypeScript, strict mode | Approved (ADR-0003 §2) |
| Lint and format check | ESLint, Prettier | Approved (ADR-0003 §2) |
| Package boundaries | Dependency rules (architecture §3) checked by tooling | Proposed; tool needs approval |
| Unit, contract, conformance, integration, recovery and security tests | Vitest | Approved tool (ADR-0003 §2) |
| Browser conformance | Run fixtures and the IndexedDB adapter suite in a browser engine | Tools approved (D-053); gate Proposed; needs new development dependencies (OQ-T1) |
| Coverage floor | 90% lines and 85% branches in `packages/schema`, `packages/engine`, `packages/nodes`; 80% lines in `packages/storage` | Proposed numbers (OQ-T4) |
| Dependency audit | Known-vulnerability check (security spec §14) | Proposed |

Coverage is a floor, not a goal. A test written only to raise coverage, with no real check, isn't acceptable.

**A CI run is evidence only for the runtime it ran on.** A Linux CI run doesn't prove macOS, Windows or iPadOS behaviour.

## 8. Device and lifecycle checks

Gate 1 needs evidence on the iOS/PWA background and storage limits and on the macOS and Windows runtime lifecycle (Approved, Section N proof areas). Existing iPad PWA proofs don't substitute for desktop evidence (Section N). These are run on real devices and recorded under §2, with date, device, OS and browser version.

### 8.1 iPad and iPhone PWA (Proposed checklist)

1. Install from Safari to the home screen; persistent storage shows as granted or denied, and denial is shown to the user (execution spec §16 item 6).
2. Open in a Safari tab: the warning about separate storage appears.
3. Create, edit and save a workflow with all five nodes.
4. Run it; see the result and history.
5. Run a workflow calling a host that blocks browser requests: the message explains it.
6. Leave the app during a run and come back: the run continued, or it shows `interrupted` and follows execution spec §11.
7. Force-quit during a run, reopen: the result is correct (DB-P2).
8. Save File: the run step succeeds once the file is offered (ESR-6); save the file to Files and open it.
9. After closing the app, no browser storage area holds a secret (security spec §15 item 1).
10. Export everything, delete a workflow, import: the workflow is back.
11. Keyboard: the main actions work with an external keyboard.
12. Restart the device: workflows and history are still there.

### 8.2 macOS and Windows (Open)

The macOS and Windows runtime design is still open, and the owner has no desktop to test on (D-018 as amended by D-044). The checklist is written with that design. It will cover at least: sleep and wake during a run; app quit and relaunch; OS restart; update during an idle period; and the one-owner rule when two app instances start. Where the hardware comes from is OQ-T2.

## 9. Performance (Open)

Performance targets are not approved. Scheduler numbers are an open mechanism. The earlier draft's figures (a 100-node workflow validated in under 100 ms, a 20-step run in under 200 ms) are kept only as candidates for OQ-T4. Until targets are set, measurements are recorded, and a pull request that makes one more than 25% worse explains why (Proposed).

## 10. Acceptance criteria and traceability (Proposed)

- Each acceptance criterion, roadmap item and gate proof has at least one test or device check whose name carries its ID, for example `[DB-P2] committed writes survive force-quit`.
- A phase completion report (engineering rules §11) lists each criterion, its tests and their result under §2. A criterion with no test can't be reported as passed.

## 11. Required tests by source

The specs already require these tests. This section indexes them; the specs hold the detail.

| Source | Required tests | Gate |
|---|---|---|
| Workflow spec §15 | Valid, invalid, graph, template, node, migration and hash fixtures | Architecture proofs 5 and 6 (D-039) |
| Connector spec §13 | Meta-schema, per-node ports and errors, capability, error shape | Phase 2 onwards |
| Execution spec §16 | Scheduler conformance, crash points, ownership, side effects, cancellation and capability, data protection, cross-runtime equivalence, SQLite and IndexedDB proofs | Gate 1 |
| Database spec §12 | Adapter conformance, DB-P1, DB-P2, rollback, storage-full, artifacts, migrations, checkpoints, export and import, retention | Gate 1 |
| Security spec §15 | Secrets, SSRF, files, connectors, rendering, devices, updates, imports, AI, audit, independent review | Gate 1 and Gate 5 |
| Handover Group L (L1 to L7) | Sync validation | Only when sync is in scope; not in the first release |

### 11.1 Gate 1 proof list

The proof areas are **Approved** (Section N). The itemized list below comes from the Gate 1 checklist in the Handover's 11 December gap audit. That audit records findings only, so the list is **Proposed** detail. The gate numbers follow the approved engineering sequence T8: Gate 0 specifications, Gate 1 feasibility proofs, Gate 2 reliable single-runtime engine, Gate 3 platform adapters, Gate 4 basic runtime network, Gate 5 MVP hardening.

| Proof | Covered by |
|---|---|
| Engine conformance across runtimes | §4; execution spec §16 items 1 and 7 |
| SQLite proof | DB-P1 |
| IndexedDB proof | DB-P2; §8.1 item 7 |
| Fault injection at every checkpoint | §5.1 |
| One-owner tests | §5.2 Ownership (mechanism Open) |
| Runtime registration and revocation | Security spec §15 item 7 (identity schema Open) |
| macOS and Windows lifecycle | §8.2 (Open) |
| iOS and PWA suspension | §8.1 |
| AI-provider authentication | The EX-16 proof (blocker; security spec) |
| Data placement | Security spec §15 items 1 and 10 |
| Retention and backup | Database spec §12 items 9 and 10 |
| Retry and reconciliation | Execution spec §16 item 4 |

### 11.2 Release-readiness evidence (Proposed, for Gate 5)

The gap audit calls this list "Gate 2", but under the approved T8 sequence it belongs to Gate 5, MVP hardening. Its first three items repeat approved T5 release targets; the rest are Proposed. Critical conformance passes; high-risk approval-boundary tests pass; no blind retry of uncertain operations; dependencies are visible to users; failure behaviour is truthful; the privacy and security review is complete; and the staged implementation plan is approved.

### 11.3 Integration matrix and end-to-end scenarios (roadmap Phase 13, reconciled)

Integration tests start in Phase 3; Phase 13 is the final full-system gate, not the first run (engineering rules §9 rule 6). The roadmap's matrix, read against the approved first-release scope:

| Roadmap integration | First-release form | Gate | Status |
|---|---|---|---|
| Workflow schema + engine | Definitions execute correctly | 2 | Carried |
| Engine + SQLite | State persists and recovers | 2 | Carried |
| Engine + connectors | The five official nodes (T3) | 2 | Carried |
| Engine + AI | The AI Supervisor through the policy engine; AI workflow nodes are later | 5 track | Modified (T4; D-044) |
| Engine + runtime coordinator | Eligibility and preference order for new runs (D-047) | 4 | Modified (Group A) |
| iPad + iPhone sync; Apple + CloudKit | No sync in the first release | — | Deferred (database spec §11.3) |
| Apple + VPS | Registration and new-run assignment with a user-owned server; no control of active runs | 4 | Modified (Group A; D-044) |
| MCP + security | — | — | Deferred |
| Builder + engine | The PWA builder matches execution behaviour | 3a | Carried |
| VPS + database | Runs on a user-owned server survive restarts | 3b | Modified (D-044) |

**End-to-end scenarios:**

| Scenario | First-release form | Status |
|---|---|---|
| A. Local AI workflow | Needs an AI workflow node | Deferred until AI workflow nodes (the Supervisor is not a node) |
| B. Apple ecosystem (Shortcuts) | — | Deferred with the native app |
| C. Remote webhook | Public webhooks are not in the first release (Q1). **Proposed replacement:** scheduled trigger on a user-owned server → HTTP Request → Transform → Save File; the run survives a server restart and its history is complete. | Modified |
| D. Interrupted execution | Per runtime: PWA reload and force-quit; process kill on desktop and server; recovery follows execution spec §11 | Carried |
| E. Runtime incompatibility | A workflow needing a capability a runtime lacks fails validation with `CAPABILITY_MISSING` and is never silently run elsewhere; in Gate 4 it is assigned only to an eligible runtime | Carried |

**Acceptance (carried from roadmap Phase 13):** all core scenarios pass; no silent data loss in defined failure tests; unsupported runtime execution is rejected; execution histories are complete; every failure scenario has documented recovery behaviour.

## 12. Approval boundary

This document adds no dependency and authorizes no implementation. New test tools need the product owner's approval before they are installed (engineering rules §3). The tests in §11 are written when the phase that builds the behaviour starts, under the Gate 0 and Gate 1 sequence (D-044).

## 13. Open questions

| ID | Question |
|---|---|
| OQ-T1 | ~~Approve the browser test tools~~ **Decided (D-053):** Vitest browser mode and Playwright approved as development dependencies. A browser engine in CI isn't the same as Safari on an iPad, so it doesn't replace §8.1. |
| OQ-T2 | Where macOS and Windows lifecycle tests run: owner hardware, a borrowed device, or hosted runners (whose terms and cost need checking first). |
| OQ-T3 | Who does the independent security review before major releases (S9), and when. |
| OQ-T4 | Numeric performance targets and coverage floors. |
| OQ-T5 | Whether evidence records live in the repository, in Notion, or both. |

## Appendix A. Changes from the earlier unreviewed draft

| Area | Earlier draft | Now |
|---|---|---|
| Run states | Old state list | The eleven states of D-046 |
| Retries | Per-node retry counts | At most 3 attempts in total; uncertain outcomes reconciled, not retried (ESR-2) |
| Identity | No attempt ID | `execution.id` and `execution.attemptId` checked (ESR-3) |
| Ownership | Leases and fencing tokens | Tests written against the mechanism once chosen (Open) |
| Save File | — | Succeeds once the file is offered (ESR-6) |
| Device check 9 | "A credential typed for the session" | Removed: no node accepts credentials (EX-16; connector spec §12). Replaced by a check that no secret stays in browser storage. |
| Device scope | iPad only | iPad and iPhone PWA, plus macOS and Windows (D-044; Gate 1) |
| Results | Pass or fail | Pass, Conditional Pass or Fail, with evidence (Section N; Group L) |
| CI tools | All presented as settled | Approved tools (ADR-0003) separated from tools needing approval |
| Performance | Targets presented as baselines | Open (OQ-T4) |
| Section references | Old execution spec §9.4 and §14 | Execution spec §16; database spec §12; security spec §15 |
