# NEXUS Implementation Plan

**Status:** **Approved** v1.0 (12 December 2026, D-048). Items labelled Proposed or Open inside it keep that label until separately decided.
**Date:** 12 December 2026
**Scope:** The order in which NEXUS is built, the gates between stages, what each stage delivers and how it is accepted. It replaces roadmap Parts I and II and decision D-016 for sequencing (ADR-0001; D-044). The roadmap's requirements still apply through the traceability table.

**Replaces an earlier unreviewed draft.** That draft predated D-042 to D-047 and the 11 December Handover decisions. It planned two increments (Node worker, then an iPad PWA), with desktop deferred, a lease and fencing-token mechanism, session-only PWA credentials and a paid VPS for scheduling. Appendix A lists what changed.

**How to read the labels:**
- **Approved** means the product owner decided it. The source is cited.
- **Proposed** means it is this plan's recommendation and needs approval.
- **Open** means a decision has not been made.

A Draft binds only where it repeats an approved decision (D-042). **This plan authorizes no work.** Every stage and every proof starts only with the product owner's explicit approval (engineering rules §3 and §11; T10).

**Sources:**
- the Handover's Group T (T1 to T10), Architecture readiness Sections A to N, Architecture Resolution Group A, the triggers decisions (Q1), EX-16, and the six Execution Specification v0.2 review decisions (ESR-1 to ESR-6);
- the Handover's 11 December consolidated gap audit (findings and recommendations only, not approved decisions);
- the Handover's frontend implementation plan;
- engineering rules §3, §5 and §11; ADR-0002 §6 and ADR-0003 (read with D-044); decisions D-018, D-039, D-044, D-045, D-046 and D-047;
- the workflow, connector, execution, database and security specs and the testing standards.

---

## 1. Summary

1. **The sequence is approved** (T8): Gate 0 specification reconciliation, then Gate 1 technical feasibility proofs, Gate 2 a reliable single-runtime engine, Gate 3 platform adapters, Gate 4 a basic runtime network and Gate 5 MVP hardening. Advanced federation is never built ahead of reliable execution and ownership.
2. **Nothing is estimated in time.** The plan fixes order and acceptance, not dates.
3. **Platforms are delivered in stages, not launched together** (T2; Section A). The first release must be useful with one runtime, with no server, cloud account or second device required (Group A).
4. **The functional MVP is small; the preview is broad** (T1; D-045). The preview never counts as acceptance evidence.
5. **No implementation before Gate 0 passes and the product owner approves this plan** (T10). The gap audit also recommends that the high-risk Gate 1 proofs pass first.

## 2. The gates

| Gate | Passes when (Approved principle) | Detail |
|---|---|---|
| **0. Specifications** | The specs are reconciled, coherent and testable, and the product owner approves them (T10) | §3 |
| **1. Feasibility proofs** | Each Section N proof area has a recorded result; critical failures block (Section N) | §4 |
| **2. Single-runtime engine** | The engine is reliable on one runtime: critical conformance tests pass, with fault and recovery tests (T5) | §5 |
| **3. Platform adapters** | Each platform passes its own conformance and lifecycle evidence; no platform claims guarantees it hasn't proved (Groups F and L) | §6 |
| **4. Basic runtime network** | Registration and assignment of new runs to explicitly enabled, eligible runtimes are proven safe (Group A) | §7 |
| **5. MVP hardening** | The T5 reliability targets and T6 security gates pass for the functionality actually included | §8 |

**Results.** Every gate proof is recorded as Pass, Conditional Pass or Fail, with reproducible evidence (Section N; testing standards §2). A Fail involving data loss, unauthorized access, duplicate execution or side effects, corruption or unsafe ownership blocks release (Group L).

**Order between gates (Proposed).** A gate starts only when the one before it has passed, except where §10 says otherwise. Work on a later gate may be planned in advance, but not built.

## 3. Gate 0: specifications (in progress)

**Done as Drafts:** the execution spec, database spec, security spec and testing standards. Reconciled already: the workflow and connector specs, the architecture document and the traceability table.

**Still needed:**
1. This implementation plan, approved.
2. **The formal threat model** (S2; T6): drafted as [`NEXUS-THREAT-MODEL.md`](NEXUS-THREAT-MODEL.md), awaiting approval. The device identity, pairing, trust and revocation design it depends on is still Open (OQ-S2); it isn't needed until Gate 4.
3. **PRD v0.3 approved** in Notion, with the functional MVP journey and its feature-by-feature sequence (gap audit).
4. **A platform capability and support matrix** for iOS/iPadOS, macOS, Windows and user-owned server or cloud runtimes (gap audit; Section A).
5. **Every traceability row with a final status.**
6. **Product owner approval** of each spec. Open items may stay open only when explicitly deferred and shown not to block the proposed scope (T10).
7. **Answers that affect scope:** OQ-S1 (workflow credentials), OQ-S7 (the PWA's own web address). OQ-S7 must be settled before anyone relies on data stored in the PWA, because moving origin loses browser data (ADR-0003 §3).

## 4. Gate 1: feasibility proofs

The proof areas are Approved (Section N). The itemized checklist is in testing standards §11.1.

### 4.1 How proofs are run (Proposed)

- Proof work is **isolated proof code**, kept in a `proofs/` folder or on its own branch. It is not shipped, and it is not the product's implementation.
- Each proof needs the product owner's approval before it starts, including any dependency it installs (engineering rules §3).
- Each proof ends with an evidence record (testing standards §2) and a recommendation: adopt, adopt with limits, or reject.

### 4.2 Proofs and what each needs

| # | Proof | Can run on | Blocked by |
|---|---|---|---|
| G1-1 | SQLite durability, transactions, crash recovery, concurrency (DB-P1) | Linux container and CI | **Conditional Pass for `better-sqlite3`**, 13 Dec 2026: every check passed on Linux, and on GitHub-hosted macOS and Windows machines ([`proofs/g1-1-sqlite`](../proofs/g1-1-sqlite/README.md)). Conditions: install without install scripts; one writer per store. Not tested: power loss, or the owner's own hardware. **Library adopted (D-057)** |
| G1-2 | IndexedDB persistence, eviction, reload, storage exhaustion (DB-P2) | Owner's iPad and iPhone; a browser engine | OQ-T1 for the automated part |
| G1-3 | Engine conformance across runtimes | Node and a browser engine | **Pass** on Node 24, Node 22 and Chromium, 12 Dec 2026 ([`proofs/g1-engine`](../proofs/g1-engine/README.md)); a Safari run on the iPad is recommended |
| G1-4 | Fault injection at every checkpoint, before and after dispatch | Node and a browser engine | **Pass**, 12 Dec 2026 ([`proofs/g1-engine`](../proofs/g1-engine/README.md)); finding F1 decided (D-055) |
| G1-5 | One-owner enforcement and stale-coordinator rejection | Node | Node worker part **Pass** on Linux, macOS and Windows (GitHub-hosted), 13 Dec 2026, for the mechanism approved as D-056 (process lock, durable generation, fenced writes) ([`proofs/g1-5-ownership`](../proofs/g1-5-ownership/README.md)); stale-coordinator rejection waits for the Gate 4 design |
| G1-6 | Runtime registration, authentication and revocation | — | The runtime identity and pairing design (Open; threat model). Design options drafted 13 Dec 2026 (D-063, [`NEXUS-DEVICE-TRUST-OPTIONS.md`](NEXUS-DEVICE-TRUST-OPTIONS.md)); the owner chose all four recommendations, 14 Dec 2026 (D-064). Proof ([`proofs/g1-6-device-trust`](../proofs/g1-6-device-trust/README.md)): the signed device list, pairing and recovery passed 33 of 33 checks on Node 24 and 22, on Linux and on GitHub-hosted macOS and Windows, and the passkey page passed 10 of 10 in Chromium with a virtual passkey device; every safeguard was mutation-checked. **Pass for the candidate tested.** iPad passkey run **Pass**, 14 Dec 2026: works in the home-screen app, survives a reopen, uses Face ID, and keeps only a public key in the browser; held in iCloud Keychain. iPhone, 14 Dec 2026: the iPad's passkey was offered and used, so Apple syncs it, as D-064 accepted. **Choice 4A's condition is met** |
| G1-7 | macOS and Windows runtime lifecycle | Real macOS and Windows machines | OQ-T2: the owner has no desktop (D-018) |
| G1-8 | iOS/PWA background and storage limits | Owner's iPad and iPhone | — (proofs P-1 to P-3 exist but don't cover everything; Section N) |
| G1-9 | AI-provider authentication and credential isolation (EX-16) | Each proposed platform | Started 13 Dec 2026 (D-058). PWA: a candidate memory-only mechanism passed 18 of 18 checks with a fake provider in Chromium, and the iPad and iPhone home-screen apps passed every page check, sign-in hand-off included ([`proofs/g1-9-ai-auth`](../proofs/g1-9-ai-auth/README.md)). Fake-provider checks passed for the PWA, 13 Dec 2026, including the close-and-reopen check on the iPad and iPhone. Real OpenRouter test on the iPad passed, 13 Dec 2026 (browser calls, limit and expiry, revoked key refused, close and reopen). **PWA: Pass** (sign-out decided, D-061). PWA option chosen: OpenRouter sign-in, memory only (D-059). Desktop and server: started 14 Dec 2026 (D-066). A candidate passed with fake keys on Linux (owner-only file, 12 of 12), on GitHub-hosted macOS (Keychain, 11 of 11) and on Windows (DPAPI, 12 of 12), Node 24 and 22 ([`proofs/g1-9-desktop-keys`](../proofs/g1-9-desktop-keys/README.md)). The key stayed out of the data folder, logs, exports, backups, command lines and what workflow nodes see. Finding: on every platform the boundary is the OS user account, and on a Linux server the key is plain text at rest. Desktop and server storage stay Open until the EX-16 design review |
| G1-10 | Data placement: no unintended sync of credentials, device-bound files or ownership | Per runtime | Started 14 Dec 2026 (D-065). Node worker: a candidate passed 23 of 23 checks on Node 24 and 22 ([`proofs/g1-10-data-placement`](../proofs/g1-10-data-placement/README.md)). A copy made by a sync tool, a restored backup or a lost device record runs nothing until the user adopts it, and then every unfinished run is reviewed. Each side effect happened once. No credential is in the data folder or exports. Sync folders are spotted. Every safeguard was mutation-checked. **Pass for the candidate tested**; data location, backup and sync designs stay Open (findings F1 to F6) |
| G1-11 | Retention, export, deletion, backup and restore | Node; browser engine | Started 14 Dec 2026 (D-066). A candidate passed 26 of 26 checks on Linux, and on GitHub-hosted macOS and Windows, Node 24 and 22, and 8 of 8 in Chromium ([`proofs/g1-11-data-lifecycle`](../proofs/g1-11-data-lifecycle/README.md)). The checks cover export and import with preview, refusals and all-or-nothing import, the same bytes from Node and the browser, per-category retention that keeps unfinished and uncertain runs, deletion that leaves no trace in the store's files, and consistent snapshots with a safe restore preview. **Backup itself stays blocked by the encryption and key-recovery design (Open, OQ-D10); options drafted 14 Dec 2026 ([`NEXUS-BACKUP-ENCRYPTION-OPTIONS.md`](NEXUS-BACKUP-ENCRYPTION-OPTIONS.md), D-067); the owner chose 1A, 2A, 3A (D-068).** Backup encryption candidate: 12 of 12 on Node and 5 of 5 in Chromium ([`proofs/g1-11-backup-crypto`](../proofs/g1-11-backup-crypto/README.md)); the iPad run is outstanding. Not tested: Safari on the iPad and iPhone |
| G1-12 | Retry and reconciliation of HTTP and file side effects | Node | **Conditional Pass**, 12 Dec 2026 ([`proofs/g1-engine`](../proofs/g1-engine/README.md)); conditions: OQ-4, OQ-6 and findings F2 and F4 |
| G1-13 | Update interruption and recovery; duplicate-safe scheduling; priority fallback | Per runtime | Started 13 Dec 2026 (D-062). Node worker: a candidate scheduler passed 34 of 34 checks on Linux, and on GitHub-hosted macOS and Windows, Node 24 and 22 ([`proofs/g1-13-scheduling`](../proofs/g1-13-scheduling/README.md)): time zones and daylight saving, the device's time zone, the clock going back, downtime, kills at 4 points, overlap, a stale scheduler, and an update mid-run. Every safeguard was mutation-checked. **Pass for the candidate tested**; the scheduler design and every number stay Open (workflow spec §13.1), with findings F1 to F7. Priority fallback (started 14 Dec 2026, D-065): a candidate passed 31 of 31 checks on Node 24 and 22 ([`proofs/g1-13-fallback`](../proofs/g1-13-fallback/README.md)). Eligibility comes before preference in the approved order; workflow, workspace and default preferences apply; a queue with expiry tells the user; active runs are never moved; revocation uses the real G1-6 list; a stale coordinator is refused. Every safeguard was mutation-checked. **Pass for the candidate tested**; the coordinator mechanism stays Open (Gate 4), with findings F1 to F5. The first device fails mid-run (started 15 Dec 2026, D-069: first device, then others; the next device diagnoses, then continues only if safe, or pauses and asks): a candidate passed 24 of 24 checks on Linux and Windows, Node 24 and 22 ([`proofs/g1-13-takeover`](../proofs/g1-13-takeover/README.md)). It covers fencing, verified checkpoints, uncertain steps checked or paused, a silent first device that may still be running, and two devices racing. Every safeguard was mutation-checked (15 of 15). macOS wasn't run: no GitHub machine was available. **Pass for the candidate tested**; moving an active run stays staged and its mechanism Open (Gate 4), with findings F1 to F5. PWA: scheduling doesn't apply |

### 4.3 What can start first (Proposed)

G1-1, G1-2 and G1-8 need no open mechanism. They can start as soon as Gate 0 passes and each is approved. G1-7 needs hardware (OQ-T2). G1-5, G1-6, G1-9 and G1-13 wait for their designs. (G1-5, G1-9 and G1-13 have since started: D-056, D-058, D-062.)

## 5. Gate 2: reliable single-runtime engine

**First runtime (Proposed):** the Node runtime on Linux, because the container and CI can test it automatically. The shared engine also runs its conformance fixtures in a browser engine from the start (D-039; testing standards §4), so the PWA isn't an afterthought.

The phase names follow ADR-0003 §5, whose spec gates still apply. Each phase starts with approval and ends with a completion report (engineering rules §11).

| Phase | Delivers | Needs approved first | Accepted when (Proposed) |
|---|---|---|---|
| **1. Repository foundation** | The pnpm monorepo, TypeScript strict, Vitest, ESLint, Prettier, package-boundary checks, CI on every pull request; empty typed packages (ADR-0003 §1 to §2) | Gate 0; the exact dependency list (OQ-P2) | Clean install from the lockfile; type-check, lint and tests pass locally and in CI; a boundary violation fails; no workflow, execution or storage logic exists |
| **2. Workflow definition** | `packages/schema`: JSON Schema, validator, node-manifest meta-schema, templates, canonical hash, migration framework | Workflow spec; `ajv` (ADR-0003) | Workflow spec §15 fixtures pass; architecture proof 5, format part (D-039) |
| **3. Core engine** | `packages/engine` and `packages/nodes`: one node at a time, branching, error ports, skipped branches, capability checks, retries within the R3 cap, timeouts, cancellation, the eleven run states (D-046), Run and Attempt IDs (ESR-3); the five nodes (T3) | Execution and connector specs | Run fixtures pass in Node and a browser engine (proofs 1 and 6, D-039); no blind retry of uncertain operations |
| **4. Durable execution** | `packages/storage` contract and conformance suite; the SQLite adapter; checkpoints, operation records, recovery, reconciliation (execution spec §8 to §11) | Database spec; G1-1, G1-4, G1-12 passed | Every fault point in testing standards §5.1 passes; DB-P1 adopted |
| **5. Storage and security foundation** | Migrations, retention, export and import, redaction, audit events, network protections, import review | Security spec; threat model | Security spec §15 items that apply to this runtime pass |

**Detailed plan:** [`NEXUS-GATE-2-PLAN.md`](NEXUS-GATE-2-PLAN.md) (Approved 17 Dec 2026, D-073). **Phase 1 built**, 17 Dec 2026 ([report](NEXUS-GATE-2-PHASE-1-REPORT.md), D-074). **Phase 2 built**, 17 Dec 2026 ([report](NEXUS-GATE-2-PHASE-2-REPORT.md), D-076). **Phase 3 built**, 17 Dec 2026 ([report](NEXUS-GATE-2-PHASE-3-REPORT.md), D-077). **Phase 4 built**, 17 Dec 2026 ([report](NEXUS-GATE-2-PHASE-4-REPORT.md), D-078, D-079). **Phase 5 built**, 18 Dec 2026 ([report](NEXUS-GATE-2-PHASE-5-REPORT.md), D-080, D-081). **Gate 2 review: Conditional Pass**, 18 Dec 2026 ([completion report](NEXUS-GATE-2-COMPLETION-REPORT.md), D-082), for the owner's review.

**Gate 2 passes when:** a workflow using all five nodes runs end to end on the Node runtime, survives a crash at every fault point, leaves a complete and truthful history, and passes every critical conformance test (T5). Ownership on one runtime is enforced by the mechanism G1-5 selects.

## 6. Gate 3: platform adapters, in stages

Each platform is its own stage with its own evidence. The **order is Open** (OQ-P3); this is the recommendation:

| Stage | Platform | Why this order (Proposed) | Needs |
|---|---|---|---|
| **3a** | iOS/iPadOS PWA | The owner can test it; Section A makes it the initial mobile path | OQ-S7 settled; IndexedDB adapter (DB-P2); foreground-only execution; no secrets in browser storage (T6) |
| **3b** | User-owned server runtime | The only always-on runtime the owner can use without a desktop; first home for scheduled triggers (Q1) | A server the owner chooses and pays for (BYOI, T9); deployment approval |
| **3c, 3d** | macOS, Windows | First-class targets (T2), staged; which comes first is Open | Desktop hardware or runners (OQ-T2); G1-7 passed; packaging, signing and update designs |

**The UI** for 3a is the Simple Builder over the engine's contracts. React and Vite are approved for it (D-085, OQ-P4).

**Detailed plan for 3a:** [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) (Approved 22 Dec 2026, D-085). **Phase 1 built**, 22 Dec 2026 ([report](NEXUS-GATE-3A-PHASE-1-REPORT.md), D-086); the device check is open.

**Scheduled triggers** (Q1 B) ship only on a runtime that passed duplicate-safe scheduling (G1-13). The PWA never runs scheduled work in the background.

## 7. Gate 4: basic runtime network

Approved scope (Group A; Q1): registration of several runtimes, visible capability and availability, and assignment of **new** runs to explicitly enabled, eligible runtimes using the approved preference order (D-047). **Not in the first release:** active-run transfer, automatic coordinator failover, advanced federation, broad sync.

Blocked until these exist and pass Gate 1: runtime identity, pairing and revocation (G1-6); the coordinator and ownership mechanism (G1-5); data-placement tests (G1-10).

## 8. Gate 5: MVP hardening

**Approved targets (T5):**
- at least 4 of 5 first-time testers complete the basic journey unaided;
- 100% of critical conformance tests pass;
- 100% of high-risk approval tests respect approval boundaries;
- no blind retry of uncertain external operations;
- deterministic workflows stay usable without AI wherever possible.

**Approved security gates (T6):** the formal threat model, device trust, action-level permissions, secure runtime communication, AI credential isolation, connector isolation and network protections, prompt-injection defences, platform-specific validation and an independent review of major boundaries (OQ-T3). Critical security failures block the affected release.

**Release-readiness evidence (Proposed):** testing standards §11.2.

**Release:** passing tests don't authorize release (Group L). Release needs the product owner's approval of the final completion report.

**Release tasks (carried from roadmap Phase 15, reconciled; Proposed for the first release):**
- onboarding, user documentation and troubleshooting guides;
- a setup guide for a user-owned server runtime (replaces the "VPS deployment guide", D-044);
- clear disclosure of BYOI costs, providers and dependencies (T9);
- a privacy policy and terms where applicable, and the privacy center (S8);
- release packaging and signing per platform, the versioning and update strategy, upgrade and rollback procedures (S7);
- support and feedback channels;
- workflow templates, if the product owner approves shipping any.

## 9. Tracks that run beside the gates (Proposed)

| Track | Scope | When | Rule |
|---|---|---|---|
| **AI Supervisor** (T4) | Explanation, contextual help, evidence-based diagnosis, safe recovery recommendations, policy-bounded low-risk recovery | After Gate 2, on each platform once G1-9 passes there | No raw credentials reach AI or workflow nodes (EX-16) |
| **Frontend foundations** | The Handover's frontend milestones: tokens and themes, shared components, editor shell, canvas, node library and inspector, execution visualization, AI interface, quality validation | Milestones 1 to 3 can start after Gate 0 and approval; later milestones consume the engine contracts and follow Phase 2 and 3 | No fake execution; fixtures clearly labelled (Handover frontend plan) |
| **Preview** (T1; D-045) | The broader mock of the target product | After frontend foundations | Synthetic data, isolated state, the five D-045 labels, no credentials, no side effects; never acceptance evidence |

## 9A. After the first release (carried from roadmap Part III, reconciled)

Each item needs its own approval, and some need money or hardware. Order follows roadmap Part III priorities and the Handover's later-stage list; it is a recommendation (Proposed).

| Work | Status |
|---|---|
| AI workflow nodes and AI-generated workflows | Later stage (T4; D-044) |
| Webhook and external-event triggers | Staged until their reliability and security are proven (Q1) |
| Advanced workflow features: loops, merge, waits, sub-workflows | Deferred (D-027) |
| Visual canvas and advanced editor | After the foundation |
| Broader connector catalog; MCP client | Later stage |
| Synchronization between runtimes | Staged; sync carrier open (database spec §11.3) |
| Active-run transfer; automatic coordinator failover; advanced federation | Not in the first release (Group A) |
| Native Apple app | When feasible (Section A; D-033) |
| Android | Future-compatible, not an initial priority (T2) |

**Deliberately postponed (roadmap Part III, carried):** a public connector marketplace; arbitrary custom code execution (ADR-0004); advanced autonomous AI agents (T4); complex multi-device handoff; Kubernetes and microservices. "Multiple VPS workers" is **modified**: several registered runtimes are first-release direction, limited to new-run assignment (Group A).

## 10. Open questions

| ID | Question | Needed before |
|---|---|---|
| OQ-P1 | ~~How Gate 1 tests engine conformance before Gate 2 builds the engine~~ **Decided (D-054):** G1-3, G1-4 and G1-12 run against a throwaway proof engine in `proofs/`, then are repeated as Phase 3 and 4 acceptance tests. | — |
| OQ-P2 | The exact Phase 1 dependency list and versions (tools already chosen in ADR-0003) | Phase 1 |
| OQ-P3 | **Settled (D-085): the iPad and iPhone app first.** The platform order in Gate 3 (recommendation in §6) | Gate 3 |
| OQ-P4 | **Settled (D-085): React and Vite.** The UI stack | Frontend track |
| OQ-P5 | **Settled (D-085): yes.** Whether Gate 3a can start while Gate 4 designs are still open (recommendation: yes; the first release must work with one runtime) | Gate 3 |
| OQ-T1, OQ-T2, OQ-T3 | Browser test tools; desktop test hardware; independent security review (testing standards §13) | Gates 1 and 5 |
| OQ-S1, OQ-S7 | Workflow credentials; the PWA's web address (security spec) | Gate 0 |

## 11. How each phase runs (Approved, engineering rules §11)

1. **Before:** read the approved specs, inspect the repository, list risks and dependencies, propose a breakdown and get approval.
2. **During:** work on a branch through pull requests (`main` is protected), add tests with the code, record decisions.
3. **After:** a completion report: what was built; files changed; tests run with actual results; each acceptance criterion passed or failed; known limits, risks and deviations; the recommended next step. Merging into `main` stays with the product owner (D-032).

## 12. Progress tracker

A box is ticked only when the product owner approves that gate's completion report.

- [x] Gate 0: specifications reconciled and approved (12 December 2026, D-048)
- [x] Gate 1: feasibility proofs recorded — **Conditional Pass, approved by the product owner 16 Dec 2026 (D-071)** ([`NEXUS-GATE-1-REPORT.md`](NEXUS-GATE-1-REPORT.md)). Before real user data: the iPad and iPhone multi-day and screen-locked checks, and the iPad backup-encryption run with its security review. G1-7 and the Gate 4 coordinator items pass to later gates. G1-1: Linux evidence 12 Dec 2026; macOS and Windows evidence from GitHub-hosted machines 13 Dec 2026: **Conditional Pass for `better-sqlite3`** ([`proofs/g1-1-sqlite`](../proofs/g1-1-sqlite/README.md)); `better-sqlite3` adopted 13 Dec 2026 (D-057). G1-2 and G1-8: Chromium evidence recorded, iPhone and iPad runs 13 Dec 2026: **Conditional Pass** (storage full reported as `UnknownError`; eviction after days and screen-lock runs outstanding) ([`proofs/g1-pwa`](../proofs/g1-pwa/README.md)). G1-3 and G1-4 passed and G1-12 conditionally passed, 12 Dec 2026, with identical results on macOS and Windows, 13 Dec 2026 ([`proofs/g1-engine`](../proofs/g1-engine/README.md)). G1-13: the Node worker's candidate scheduler passed on Linux, macOS and Windows for duplicate-safe scheduling and update interruption, 13 Dec 2026 ([`proofs/g1-13-scheduling`](../proofs/g1-13-scheduling/README.md)); priority fallback passed for its candidate, 14 Dec 2026 ([`proofs/g1-13-fallback`](../proofs/g1-13-fallback/README.md)); the first-device-fails rule (D-069) passed for its candidate on Linux and Windows, 15 Dec 2026 ([`proofs/g1-13-takeover`](../proofs/g1-13-takeover/README.md)). G1-6 and G1-10 passed for their candidates, 14 Dec 2026. G1-11 passed for its candidate on Node and in Chromium, 14 Dec 2026, apart from backup, which stays blocked by its encryption design ([`proofs/g1-11-data-lifecycle`](../proofs/g1-11-data-lifecycle/README.md)). The G1-5 startup gap was fixed, 14 Dec 2026. G1-9 desktop and server key storage passed for its candidate on Linux, and on GitHub-hosted macOS and Windows, 14 Dec 2026 ([`proofs/g1-9-desktop-keys`](../proofs/g1-9-desktop-keys/README.md)); the storage design stays Open
- [ ] Gate 2: reliable single-runtime engine (Phases 1 to 5)
- [ ] Gate 3a: iOS/iPadOS PWA
- [ ] Gate 3b: user-owned server runtime
- [ ] Gate 3c and 3d: macOS and Windows
- [ ] Gate 4: basic runtime network
- [ ] Gate 5: MVP hardening and release approval

## Appendix A. Changes from the earlier unreviewed draft

| Area | Earlier draft | Now |
|---|---|---|
| Sequence | Two increments: Node worker, then PWA | The approved T8 gates 0 to 5 |
| Phase 1 start | Could start before Phase 0 was accepted (ADR-0003 §5) | Not before Gate 0 and approval (D-044; T10) |
| Desktop | Deferred until a computer is available | macOS and Windows are first-class, staged targets (D-044; T2); hardware is OQ-T2 |
| Persistent execution | A paid VPS | Any eligible persistent runtime: macOS, Windows or a user-owned server (D-044; BYOI, T9) |
| Runtime network | None in the MVP | Basic registration and new-run assignment (Group A) |
| AI | After the MVP | AI Supervisor is MVP scope (T4), gated by EX-16 |
| Ownership | Lease and fencing token | Mechanism Open; chosen by proof G1-5 |
| PWA credentials | Session-only credentials | Removed: no node accepts credentials (EX-16); OQ-S1 open |
| Preview | Not covered | A separate track with D-045 labels; never acceptance evidence |
| React | Treated as decided | Proposed when this was reviewed (D-005; D-030); approved since (D-085) |
| Gate checklists | Called approved | Section N proof areas Approved; audit checklists Proposed |
