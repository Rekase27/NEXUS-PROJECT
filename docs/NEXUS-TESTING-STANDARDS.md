# NEXUS Testing Standards

**Status:** Draft v0.1, not yet reviewed by the product owner  
**Date:** 11 December 2026  
**Scope:** How NEXUS is tested: the kinds of test, where they live, the shared fixtures both runtimes must pass, fault injection for recovery, security tests, CI gates, the manual checks on the owner's iPad, and how every acceptance criterion is tied to a test.

**Sources:**
- roadmap Part IV "Testing" and "Testing requirements", Phase 2–5 acceptance, Phase 13 (integration matrix and scenarios) and Phase 14;
- engineering rules §9; ADR-0002 §1; ADR-0003 §2; decision D-039 (architecture proofs 1, 5 and 6);
- the approved workflow and connector specs, and the execution, database and security specs (drafts);
- consistency review X-7; readiness review O7.

---

## 1. Principles

1. **A feature isn't done until its tests pass** (roadmap §2 principle 14).
2. **Test failure and recovery, not only success** (engineering rules §9 rule 2).
3. **Never disable, skip, weaken or delete a test to get a green build** (engineering rules §9 rule 5). A failing test is fixed, or the change that broke it is reverted. A test may only change when the approved behaviour it checks has changed, in the same pull request as that change.
4. **The same fixtures give the same results in every runtime that has the capabilities they need** (engineering rules §9 rule 7). This is architecture proof 6 (D-039).
5. **Tests are deterministic.** No real clock, random IDs or outside network in automated tests (§6).
6. **Integration tests start in Phase 3,** not Phase 13 (engineering rules §9 rule 6).

## 2. Kinds of test

| Kind | Checks | Where it runs | From |
|---|---|---|---|
| **Unit** | One module in isolation | Node (Vitest) | Phase 1 |
| **Contract** | Workflow documents against the schema and rules; node manifests against the meta-schema | Node | Phase 2 |
| **Conformance** | Shared workflow fixtures run end to end with expected results (§4) | Node **and** a browser engine | Phase 3 |
| **Adapter conformance** | Every storage adapter against one suite (database spec §3.3) | In-memory and SQLite in Node; IndexedDB in a browser engine | Phase 4 |
| **Integration** | The engine with real adapters: SQLite, a local HTTP test server, the file system | Node | Phase 3 |
| **Recovery** | Fault injection and process kills (§5) | Node; browser engine for the PWA's store | Phase 4 |
| **Security** | The tests listed in security spec §12 | Node and browser engine | Phase 5 |
| **End-to-end (PWA)** | The PWA in a browser: build, run, history, errors | Browser engine (Playwright WebKit) | Increment 2 |
| **Device checks** | The real PWA on the owner's iPad (§8) | Manual | Increment 2 |
| **Performance** | The baselines in §9 | Node | Phase 3 onwards |

## 3. Layout and naming

- Unit and integration tests sit next to the code: `src/<module>.test.ts`.
- Shared fixtures live in `packages/testing/fixtures/`:

```text
packages/testing/fixtures/
  workflows/valid/        Documents that must validate (workflow spec §15 items 1, 3)
  workflows/invalid/      One or more per validation code, with the expected code and path
  runs/                   Run fixtures (§4)
  migrations/             Before-and-after documents and store snapshots
  manifests/              Valid and invalid node manifests
```

- A test that checks an acceptance criterion carries the criterion's ID in its name, such as `[PRD-6.4] execution records survive a worker restart` (§10).

## 4. Run fixtures

A run fixture is a JSON file describing one execution and what must come out of it:

| Field | Meaning |
|---|---|
| `workflow` | The workflow document, or a path to one in `workflows/valid/` |
| `input` | The run input |
| `requires` | Capabilities needed; runtimes without them skip the fixture **and report it as not applicable**, never as passed |
| `http` | Recorded responses the HTTP test double returns, keyed by method and URL |
| `expect.state` | The execution's final state and `handledErrors` |
| `expect.steps` | For each node: state, port, output, and error code if any |
| `expect.files` | Files Save File must produce, with their content hash |
| `expect.hash` | The workflow's definition hash (workflow spec §11.3) |

The same runner reads these fixtures in Node and in the browser engine. **A fixture that passes in one and fails in the other is a failure**, not a platform difference to note. Together with the valid and invalid workflow fixtures, this suite is architecture proofs 5 (format part) and 6, and its browser run is proof 1 (D-039).

## 5. Fault injection and recovery

- **Storage:** a test adapter wraps a real adapter and can fail or stop at named points: before a write, after a write is committed but before the engine sees the result, during a migration.
- **HTTP:** a test double can fail before sending, after sending but before a response, mid-response, by timing out, and by returning any status.
- **Process kills (worker):** a test starts the worker as a child process, kills it at an injected point, starts it again, and checks recovery (execution spec §9).
- **Page reloads (PWA):** an end-to-end test reloads the page at injected points and checks that the execution is `interrupted` and resumes correctly.
- **Every row of execution spec §9.4** has at least one test, in each runtime where it applies.
- **Ownership:** two runners against one store, an expired lease, and a stale runner refused by the fencing token (execution spec §14 item 4).

## 6. Determinism

- **Time:** a fake clock adapter. No test sleeps for real time.
- **IDs:** a seeded ID generator, so outputs can be compared exactly.
- **Network:** no automated test reaches the internet. Worker tests use a local HTTP server started by the test; browser tests use the HTTP test double, or a local server that sends CORS headers.
- **Files:** each test gets its own temporary folder, removed afterwards.
- **A flaky test is a bug.** It is fixed or its cause reverted, never retried until it passes or marked to skip.

## 7. CI gates

Every pull request runs these on GitHub Actions (ADR-0003 §2). All must pass before merging.

| Gate | Command (set in Phase 1) |
|---|---|
| Install from lockfile | `pnpm install --frozen-lockfile` |
| Type-check | `tsc` in strict mode |
| Lint and format check | ESLint, Prettier |
| Package boundaries | The dependency rules (architecture §3) checked by tooling |
| Unit, contract, conformance, integration, recovery and security tests | Vitest |
| Browser conformance | The run fixtures and IndexedDB adapter suite in Playwright WebKit (from Phase 3) |
| Coverage | At least 90% of lines and 85% of branches in `packages/schema`, `packages/engine` and `packages/nodes`; at least 80% of lines in `packages/storage`. Not enforced for `apps/`, which are covered by end-to-end tests. |
| Dependency audit | `pnpm audit --prod` (security spec §10) |

Coverage is a floor, not a goal: a test written only to raise coverage, with no real check, is not acceptable.

**Browser tests need two development dependencies,** Vitest's browser mode and Playwright, which need the product owner's approval when Phase 3 starts. Playwright's WebKit is the engine behind Safari, so it's the closest automated stand-in for the iPad, but it doesn't replace the device checks in §8.

## 8. Device checks on the iPad

Before increment 2 is accepted, the owner runs this checklist on the iPad with the installed PWA, as was done for proofs P-1 to P-3. Results are recorded in the implementation plan's completion report, with date, device and Safari version.

1. Install from Safari to the home screen; persistent storage shows as granted.
2. Open in a Safari tab: the warning about separate storage appears.
3. Create, edit and save a workflow with all five nodes.
4. Run it; see the result and history.
5. Run a workflow calling a host that blocks browser requests: the message explains it and suggests the worker.
6. Leave the app during a run and come back: the run continued, or is `interrupted` and resumes correctly.
7. Force-quit during a run, reopen, resume: the result is correct (proof DB-P2).
8. Save File: tap Save, save the file to Files, open it.
9. A credential typed for the session is used, and is gone after the app is closed.
10. Export everything, delete a workflow, import: the workflow is back.
11. Keyboard: the main actions work with an external keyboard (PRD §5.2).
12. Restart the iPad: workflows and history are still there.

## 9. Performance baselines

Measured in the worker on a 2-core codespace. Recorded from Phase 3; a change that makes a baseline more than 25% worse needs an explanation in its pull request.

| Measure | Baseline target |
|---|---|
| Validate a 100-node workflow | Under 100 ms |
| Run a 20-step workflow with no network, in-memory store | Under 200 ms |
| The same, on the SQLite store | Under 1 s |
| Open a store with 10,000 executions | Under 1 s |

These are starting targets for the MVP, not promises; Phase 14 sets final limits (roadmap Phase 14 "performance limits are documented").

## 10. Acceptance criteria and tests

- Every acceptance criterion in the PRD, the specifications and the implementation plan has an ID, such as `PRD-6.4` or `EXEC-14.2`.
- Each criterion has at least one test whose name carries that ID, or, for device checks, an item in §8.
- A phase's completion report (engineering rules §11) lists each criterion, its tests and their actual result. A criterion with no test can't be reported as passed.

## 11. The roadmap's integration matrix (Phase 13), for the MVP

| Roadmap integration | In the MVP | Tested by |
|---|---|---|
| Workflow schema + engine | Yes | Conformance fixtures (§4) |
| Engine + SQLite | Yes | Integration and recovery tests (§5) |
| Engine + connectors | HTTP Request only | Integration tests with the local HTTP server |
| Engine + runtime selection | Capability checks only | Capability tests (connector spec §13 item 3) |
| Builder + engine | Yes (increment 2) | End-to-end tests and device checks |
| Engine + NexusAI, iPad + iPhone sync, CloudKit, VPS, MCP | No | Deferred with those features |

Roadmap Phase 13 scenarios: **D (interrupted execution)** is covered by §5 and §8 items 6–7. **E (runtime incompatibility)** is covered in its MVP form by capability tests: a workflow needing a capability the PWA lacks is refused with a clear message. A (AI), B (Apple) and C (webhook and VPS) are deferred.

## 12. Open items

| # | Item | Owner |
|---|---|---|
| TS-1 | Approval of Vitest browser mode and Playwright as development dependencies | Product owner, at Phase 3 |

## 13. Approval

| Field | Value |
|---|---|
| Reviewed by | — |
| Approved on | — |
| Changes requested | — |

This document is a Draft until the product owner reviews it and fills in this table.
