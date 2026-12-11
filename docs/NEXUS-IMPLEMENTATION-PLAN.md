# NEXUS Implementation Plan

**Status:** Draft v0.1, not yet reviewed by the product owner  
**Date:** 11 December 2026  
**Scope:** The single plan for building the MVP: the order of work, what each phase delivers, what must be approved before it starts, and how it is accepted. It replaces the roadmap's Parts I–II for sequencing and its Part V tracker (ADR-0001; workspace review R4). The roadmap's requirements still apply through the traceability table.

**Sources:**
- roadmap Parts I, II, III, V and VI;
- ADR-0002 §6 (build order) and ADR-0003 §5 (phase gates);
- the PRD §5 and §6, the engineering rules §3 and §11;
- every specification in the Phase 0 set; decision D-039;
- workspace review R4.

---

## 1. Summary

- **Two increments make the MVP,** as ADR-0002 §6 fixed:
  1. **Engine and Node worker:** Phases 1–5, run from the command line in Codespaces.
  2. **PWA:** the browser app on the iPad (Phase 8-MVP), using the same engine.
- **Phase numbers 1–5 keep the roadmap's names,** so ADR-0003's gates still read correctly. The PWA phase is called **Phase 8-MVP**, because it delivers the minimum builder from roadmap Phase 8. Roadmap Phases 6, 7 and 9–15 are after the MVP (§6).
- **Each phase starts only with the product owner's approval,** including approval of any dependencies it installs (engineering rules §3). Each ends with a completion report (engineering rules §11).
- **Nothing is estimated in time.** The plan fixes order and acceptance, not dates.

## 2. Before any code: Phase 0 acceptance

Phase 0 is accepted when (docs README):
1. all eleven Phase 0 documents are Approved;
2. every traceability row has a final status;
3. the PWA storage proofs have run (done, platform constraints §6.1).

Phase 1 may start before that (ADR-0003 §5), because it contains no workflow, execution or storage logic.

## 3. Increment 1: engine and Node worker

### Phase 1: Repository foundation

**Gate:** ADR-0001 to ADR-0003 merged; the PRD's node list confirmed. Both done.

**Delivers:**
- The pnpm monorepo of ADR-0003 §1, with only the folders Phase 1 needs: `packages/schema`, `engine`, `nodes`, `storage`, `testing` and `apps/worker`, each an empty, typed package.
- TypeScript strict mode, Vitest, ESLint and Prettier, Node 24 LTS pinned.
- Package-boundary rules enforced by ESLint (architecture §3; engineering rules §4).
- `.gitignore` entries from security spec §10 item 6.
- GitHub Actions CI with the Phase 1 gates (testing standards §7), actions pinned by commit SHA.
- At least one passing test in every package.

**Dependencies to approve:** `typescript`, `@types/node`, `vitest`, `eslint`, `@eslint/js`, `typescript-eslint`, `prettier`. Development-only; nothing is shipped to users.

**Accepted when:**
- `IP-1.1` a clean checkout installs from the lockfile, and type-check, lint, format check and tests pass locally and in CI;
- `IP-1.2` an import that breaks a boundary rule fails lint, shown by a test;
- `IP-1.3` no workflow, execution or storage behaviour exists yet (ADR-0003 §5).

### Phase 2: Workflow definition

**Gate:** workflow spec approved. Done.

**Delivers** (`packages/schema`):
- The workflow JSON Schema and the three-stage validator (workflow spec §9).
- The node-manifest meta-schema and the five manifests as data (connector spec §6).
- The template parser and static reference checks (workflow spec §7.3; ADR-0004).
- The canonical serializer and definition hash (workflow spec §11.3).
- The migration framework, with no migrations yet but a tested example.
- The fixtures of workflow spec §15 items 1–4 and 6–7.

**Dependencies to approve:** `ajv` (already chosen by ADR-0003).

**Accepted when:** the roadmap's Phase 2 criteria pass, each as a named test (`WF-15.x`); the format part of architecture proof 5 passes (D-039).

### Phase 3: Core engine

**Gate:** execution spec and connector spec approved.

**Delivers:**
- `packages/engine`: the interpreter, node registry, sequential execution and order, branching, error ports, skipped branches, templates at run time, capability checks, retries, timeouts and cancellation (execution spec §5–§7), with the in-memory store.
- `packages/nodes`: the five MVP nodes.
- `apps/worker`: the HTTP adapter (including security spec §5's network rules) and the folder file adapter; the command-line commands `validate` and `run`.
- The run-fixture runner and fixtures (testing standards §4), running in Node and in Playwright WebKit.

**Dependencies to approve:** Vitest browser mode and Playwright, for browser runs (testing standards TS-1).

**Accepted when:**
- the roadmap's Phase 3 criteria pass;
- PRD §6 criteria 1 and 2 pass;
- architecture proofs 1 and 6 pass: the engine and all run fixtures pass in Node and in the browser engine (D-039);
- the first performance baselines are recorded (testing standards §9).

### Phase 4: Durable execution

**Gate:** database spec approved.

**Delivers:**
- `packages/storage`: the adapter contract, the conformance suite, and the in-memory adapter.
- The SQLite adapter in `apps/worker` (database spec §5), after proof DB-P1.
- Checkpoints, operation records, the runner record with lease and fencing token, recovery, resume and the uncertain-outcome choices (execution spec §5–§9).
- The commands `resume`, `resolve`, `cancel`, `recover` and `history`.
- Fault-injection and process-kill tests (testing standards §5).

**Dependencies to approve:** none if proof DB-P1 passes with `node:sqlite`; otherwise `better-sqlite3`.

**Accepted when:**
- the roadmap's Phase 4 criteria pass;
- PRD §6 criteria 3, 4 and 5 pass;
- every worker row of execution spec §9.4 has a passing test.

### Phase 5: Storage and security foundation

**Gate:** security spec approved.

**Delivers:**
- Database migrations, retention and clean-up, backup and restore (database spec §6–§8).
- Credentials in the worker: definitions, environment and file sources, host binding (security spec §4).
- Redaction everywhere (security spec §6) and audit events (§8).
- Import with review before first run (security spec §7.4).
- The security tests of security spec §12 that apply to the worker.

**Dependencies to approve:** none expected.

**Accepted when:**
- the roadmap's Phase 5 criteria pass, read for the worker;
- PRD §6 criterion 8 passes;
- **Increment 1 is complete:** a workflow using all five nodes runs end to end in the worker, survives a restart mid-run, and leaves a complete history.

## 4. Increment 2: the PWA (Phase 8-MVP)

**Gate:** Increment 1 accepted, plus three decisions by the product owner:
1. the PWA's permanent address, ideally its own origin (security spec S-1; PRD Q5);
2. how GitHub Pages publishes it: switching the Pages source from the repository root to a GitHub Actions deployment of the built PWA (architecture A-7);
3. whether it ships with a starter template (PRD Q4). Proposal: one, the order-summary example from workflow spec §3.1, which is already a test fixture.

**Delivers** (`apps/pwa`):
- A React and TypeScript app built with Vite, installable from Safari: a manifest and a small hand-written service worker that caches the app's own files.
- The IndexedDB adapter passing the adapter conformance suite in the browser engine, with proof DB-P2 run on the iPad.
- The Web Locks runner lock (execution spec §8).
- The Simple Builder: create, edit, validate and save workflows with the five nodes, with iPad layouts and keyboard support (PRD §5.2).
- Run in the foreground; see results, history, handled errors and uncertain operations; resume and resolve.
- Capability messages before running, such as CORS limits and `http:` addresses (PRD §6 criterion 7).
- Save File's Save button (workflow spec §6.5).
- Session-only credentials (security spec §4.4).
- The content security policy (security spec §7.2).
- Export and import (database spec §8.2).
- Persistent-storage request and the Safari-tab warning.
- End-to-end tests in Playwright WebKit.

**Dependencies to approve:** `react`, `react-dom`, `@types/react`, `@types/react-dom`, `vite`, `@vitejs/plugin-react`. No PWA plugin and no IndexedDB wrapper.

**Accepted when:**
- PRD §6 criteria 6 and 7 pass;
- the PWA-only security tests pass;
- every PWA row of execution spec §9.4 has a passing test;
- the device checklist (testing standards §8) passes on the owner's iPad.

## 5. MVP acceptance

The MVP is accepted when:
1. every PRD §6 criterion has passing tests;
2. Increments 1 and 2 are accepted;
3. the device checklist has passed;
4. the product owner approves the final completion report.

Then `main` is tagged `v0.1.0`. A release is not approved only because its features exist (roadmap Part II).

## 6. After the MVP

Each item needs its own approval, and some need money or hardware. The order is a recommendation, following roadmap Part III's priorities.

| # | Work | Roadmap | Needs |
|---|---|---|---|
| 1 | Connector framework, credentials beyond HTTP Request, OAuth | Phase 6 | Approval |
| 2 | iCloud Calendar and Contacts connector, worker only | Phase 6, D-029 | Approval |
| 3 | Optional VPS running the same worker: scheduled and webhook triggers, always-on execution | Phase 12, Phase 10 triggers | A paid server (D-034) |
| 4 | NexusAI and AI nodes | Phase 7 | Provider costs |
| 5 | Advanced workflow features: loops, merge, waits, sub-workflows | Phase 10 | Approval |
| 6 | Visual Canvas and Advanced Editor | Phase 8 | Approval |
| 7 | MCP client | Phase 11 | Approval |
| 8 | PWA connected to a worker; sync between devices | — | A design first (D-017) |
| 9 | Desktop app | — | A computer to test on (D-018) |
| 10 | Native Apple app | Phase 9 | The Apple Developer Program (D-033) |

## 7. Progress tracker

This replaces roadmap Part V. A box is ticked only when the phase's completion report has been approved.

- [ ] Phase 0 — Specifications (all documents approved; proofs P-1 to P-3 done)
- [ ] Phase 1 — Repository foundation
- [ ] Phase 2 — Workflow definition
- [ ] Phase 3 — Core engine
- [ ] Phase 4 — Durable execution
- [ ] Phase 5 — Storage and security foundation (Increment 1 complete)
- [ ] Phase 8-MVP — PWA (Increment 2 complete)
- [ ] MVP accepted, `v0.1.0`

## 8. How each phase runs

From engineering rules §11, for every phase:
1. **Before:** read the approved specs, inspect the repository, list risks, propose a breakdown and the dependencies to install, and get the product owner's approval.
2. **During:** work on a branch, add tests with the code, record decisions in the decision log or an ADR.
3. **After:** a completion report covering:
   - what was built, and the files created or changed;
   - tests run and their actual results;
   - each acceptance criterion, passed or failed;
   - known limits, remaining risks, and any deviation from the specs;
   - the recommended next step.

   The phase is merged into `main` only with the product owner's approval (D-032).

## 9. Open decisions for the product owner

| # | Decision | Needed before |
|---|---|---|
| IP-A | Approve the Phase 1 dependency list (§3, Phase 1) | Phase 1 |
| IP-B | The PWA's permanent address, ideally its own origin through a free GitHub organization | Increment 2 |
| IP-C | Switch Pages to publishing the built PWA | Increment 2 |
| IP-D | Ship the starter template | Increment 2 |
| IP-E | Switch on Dependabot alerts, secret scanning and push protection | Phase 1 (recommended) |

## 10. Approval

| Field | Value |
|---|---|
| Reviewed by | — |
| Approved on | — |
| Changes requested | — |

This document is a Draft until the product owner reviews it and fills in this table.
