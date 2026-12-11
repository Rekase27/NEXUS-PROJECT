# NEXUS Phase 0: summary of the work so far

**Date:** 11 December 2026  
**Covers:** everything written, changed and reviewed in Phase 0, from the cloud-environment setup to the last five draft specifications.  
**Status:** a report, not a decision. Where it differs from a document it describes, that document wins.

---

## 1. Where things stand

- **Phase 0 is documentation only.** No application code has been written, and no dependency has been installed. The only code is the small proof page that was approved for testing the iPad (D-036).
- **Approved: 6 of the 11 Phase 0 documents.** The other 5 are written and waiting for your review.
- **Done: the three iPad proofs (P-1 to P-3).**
- **Merged into `main`: 7 pull requests (#2 to #8).** The 5 new drafts are on the branch `claude/great-volta-mhkzfv`, not merged.
- **Never edited: the original roadmap.** Every requirement in it is tracked in the traceability table.

## 2. The Phase 0 documents

| # | Document | Status | What it covers |
|---|---|---|---|
| 1 | [PRD](NEXUS-PRD.md) | **Approved** 8 Dec | What NEXUS is, who it's for, the five MVP blocks, what's left out, the free-to-run rule |
| 2 | [Platform constraints](NEXUS-PLATFORM-CONSTRAINTS.md) | **Approved** 8 Dec | What Safari, the iPad, Node, Codespaces and GitHub Pages can and can't do, with sources and the iPad proof results |
| 3 | [Engineering rules](NEXUS-ENGINEERING-RULES.md) | **Approved** 8 Dec | Permanent rules: what needs your approval, testing, saving data, no fake features |
| 4 | [Architecture](NEXUS-ARCHITECTURE.md) | **Approved** 8 Dec | The two runtimes (worker and iPad app), the packages, how they fit together |
| 5 | [Workflow spec](NEXUS-WORKFLOW-SPEC.md) | **Approved** 8 Dec | The workflow file format, the five blocks in detail, the `{{ }}` references |
| 6 | [Connector spec](NEXUS-CONNECTOR-SPEC.md) | **Approved** 8 Dec | Blocks versus connectors, capabilities, block descriptions, the error format |
| 7 | [Execution spec](NEXUS-EXECUTION-SPEC.md) | **Draft** 11 Dec | How a run is saved step by step, recovers, and handles "might have happened" |
| 8 | [Database spec](NEXUS-DATABASE-SPEC.md) | **Draft** 11 Dec | How data is stored in the worker and the iPad app, backups, export |
| 9 | [Security spec](NEXUS-SECURITY-SPEC.md) | **Draft** 11 Dec | Passwords and API keys, blocked addresses, the iPad app's safety rules |
| 10 | [Testing standards](NEXUS-TESTING-STANDARDS.md) | **Draft** 11 Dec | Kinds of test, shared test workflows, the iPad checklist |
| 11 | [Implementation plan](NEXUS-IMPLEMENTATION-PLAN.md) | **Draft** 11 Dec | The order of building, what each phase delivers, what you approve when |

Also written: the [roadmap traceability table](NEXUS-ROADMAP-TRACEABILITY.md) (80 rows; still a draft, updated with each spec).

## 3. What the five new drafts decide, in plain words

**Execution spec**
- Every step is saved before and after it runs. If the iPad app closes mid-run, the run is marked "interrupted" and you tap Resume to continue from the last saved step.
- If NEXUS can't tell whether an action already happened, such as a sent request with no answer, it never repeats it by itself. It stops and asks you: run it again, treat it as failed, or cancel.
- Only one copy of NEXUS can run workflows on the same data at a time.

**Database spec**
- One storage contract with three versions: SQLite for the worker, the browser's database for the iPad app, and an in-memory one for tests.
- For SQLite, Node's built-in module is proposed, which needs no extra install. A test at the start of Phase 4 must prove it reliable; if it fails, the fallback library needs your approval.
- Data is kept for a set time (for example, the last 500 runs per workflow). The worker can back up to a file; the iPad app can export everything to a file you save to Files.

**Security spec**
- **API keys in the worker:** read from Codespaces secrets or a private file, never from the database.
- **API keys in the iPad app:** never stored. You type the key for the session, and it's forgotten when the app closes. This is because every website on your `rekase27.github.io` address could read the app's storage.
- **Each key is tied to the websites it may be sent to.** Even a workflow someone sends you can't send your key anywhere else.
- **The worker refuses internal addresses** (such as `localhost`, or cloud metadata) by default.

**Testing standards**
- The same test workflows must give the same results in the worker and in a Safari-like browser engine.
- Crash tests: the worker is killed at chosen moments, and recovery is checked.
- A 12-item checklist you run on the iPad before the iPad app is accepted.

**Implementation plan**
- **Increment 1:** the engine and worker, built in Phases 1–5.
- **Increment 2:** the iPad app (Phase 8-MVP).
- Each phase lists the libraries it needs, for your approval before installing. Phase 1 needs only standard development tools: TypeScript, Vitest, ESLint and Prettier.

## 4. Existing documents that were changed

| Document | Change |
|---|---|
| [Decision log](NEXUS-PHASE-0-DECISION-LOG.md) | Added decisions D-022 to D-041; corrected the status of D-004, D-005 and D-008; recorded the six reconciliation items (R1–R6); listed what was deliberately left open |
| [Docs index](README.md) | Lists every document, its status, the order to write them, and which document wins in a conflict |
| [Revised architecture](NEXUS-REVISED-CROSS-PLATFORM-ARCHITECTURE.md) | Status note at the top: now reference only, replaced by the approved architecture |
| [Platform constraints](NEXUS-PLATFORM-CONSTRAINTS.md) | Proof results added; C-103, C-112, C-114 and C-142 marked proven; Save File note updated to "download, then tap to save" |
| [Architecture](NEXUS-ARCHITECTURE.md) | Save File by download (D-038); proofs 1, 5 and 6 moved to Phases 1–3 (D-039); the capability renamed `network.outbound.cors` (D-041) |
| [Traceability](NEXUS-ROADMAP-TRACEABILITY.md) | Rows T-121 and T-161 updated when the workflow and connector specs were approved |
| `README.md` (repository) | Describes NEXUS and links the docs index, PRD and traceability |
| `CLAUDE.md` | Short pointer: read the engineering rules and the index first; never edit the roadmap |

## 5. Decisions recorded

| Decision | In short |
|---|---|
| D-022 | The cross-platform direction (browser app plus worker) is the baseline; the native Swift plan stays superseded |
| D-023 | The 11-document Phase 0 set |
| D-024 | Every roadmap requirement must be traceable |
| D-025 | The five MVP blocks: Manual Trigger, HTTP Request, Condition, Transform/JSON, Save File |
| D-026 | In the iPad app, HTTP Request reaches only services that allow browser requests; no proxy |
| D-027 | What's left out of the MVP: AI, connectors, MCP, VPS, desktop app, sync, schedules, webhooks |
| D-028 | "Apple-first" means iPad- and iPhone-first through Safari; native features wait for a native app |
| D-029 | iCloud Calendar and Contacts are a candidate for after the MVP |
| D-030 | Status corrections for D-004, D-005 and D-008 |
| D-031 | Phase 1 may start before all specs are approved, once its gates are met |
| D-032 | Docs may be pushed to the work branch; merging needs your approval |
| D-033 | You chose to keep the browser app rather than a native app |
| D-034 | The MVP must cost nothing; the repository stays public |
| D-035 | PRD and platform constraints approved |
| D-036 | The small iPad proof page approved |
| D-037 | Open pull requests merged |
| D-038 | Save File in the iPad app: download, then tap to save to Files |
| D-039 | Architecture proofs 1, 5 and 6 become early tests in Phases 1–3 |
| D-040 | Engineering rules and architecture approved |
| D-041 | Workflow and connector specs approved, with the `{{ }}` reference style |
| [ADR-0004](decisions/ADR-0004-workflow-template-language.md) | The `{{ }}` reference style and fixed Condition choices, as a decision record |

D-001 to D-021 and ADR-0001 to ADR-0003 already existed before this work and are unchanged.

## 6. The iPad proofs

Run by you on 8 December 2026 with the proof page (`proofs/platform/`, served by GitHub Pages):

| Proof | Result |
|---|---|
| P-1 Leaving the app | The app stops within about a second of being left; saved progress survives. So every step must be saved. |
| P-2 Keeping data | The home-screen app gets protected storage; a Safari tab doesn't, and the two don't share data. Data survived an iPad restart. |
| P-3 Saving a file | A download opens the file and you tap to save it to Files; the share sheet also works. |

## 7. Pull requests

| PR | Title | Result |
|---|---|---|
| #1 | Add NEXUS roadmap and Phase 0 review documents | Closed: everything in it was included in #2 |
| #2 | Record Phase 0 decisions: ADRs 0001–0003, decision log, README | Merged 8 Dec |
| #3 | Phase 0 docs foundation: decisions, index, traceability, PRD, platform constraints | Merged 8 Dec |
| #4 | Add installable platform proof page (P-1 to P-3) | Merged 8 Dec |
| #5 | Fix P-3 verdict on the platform proof page | Merged 8 Dec |
| #6 | Record platform proof results P-1 to P-3 | Merged 8 Dec |
| #7 | Approve engineering rules and architecture | Merged 8 Dec |
| #8 | Approve workflow and connector specifications | Merged 8 Dec |
| — | Five draft specs and this summary | On the work branch, waiting for your review |

## 8. What was reviewed

These were read and checked against each other; their findings were resolved in the documents above:

- **The original roadmap** (kept unchanged). It is the master list of requirements; every one is traced.
- **The workspace review.** Its six reconciliation items, R1 to R6, have dispositions in the decision log.
- **The Phase 0 readiness review.** Its workflow-schema and connector findings are resolved in the workflow spec §2 and connector spec §3.
- **The cross-platform consistency review (PDF).** Its findings X-, M- and K- are resolved across the specs, for example:
  - M-4: browser network limits;
  - M-7: storage transactions;
  - M-8: portable workflows;
  - M-10: recovery per runtime;
  - M-11: triggers per runtime;
  - K-12: the expression language.
- **The revised cross-platform architecture.** Consolidated into the approved architecture.
- **ADR-0001 to ADR-0003.** Followed throughout.

## 9. Outside the documents

- **Cloud environment.** A personal environment named "NEXUS-PROJECT" was set up for this repository, with your iCloud calendar and contacts login saved as network secrets. No MVP feature uses it yet; iCloud is a later candidate (D-029).
- **GitHub Pages.** You switched it on for the repository, serving `main` from the root. That's how the proof page reached your iPad.

## 10. Waiting for you

1. **Review and approve the five drafts:** execution spec, database spec, security spec, testing standards and implementation plan. Approving them finishes the Phase 0 document set.
2. **Decisions the drafts ask for:**

| Decision | When |
|---|---|
| Approve the Phase 1 development tools (TypeScript, Vitest, ESLint, Prettier) | Before Phase 1 |
| Switch on Dependabot alerts, secret scanning and push protection in the repository's security settings (free for public repositories) | Recommended before Phase 1 |
| Give the iPad app its own web address, through a free GitHub organization, so other `rekase27.github.io` sites can't read its data | Before the iPad app (Increment 2) |
| Switch GitHub Pages to publish the built iPad app | Before Increment 2 |
| Include one starter workflow in the iPad app | Before Increment 2 |
| Approve the browser-testing tools (Vitest browser mode, Playwright) | At Phase 3 |
