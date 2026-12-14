# Gate 1 proof G1-13, part 3: priority fallback for new runs

**Proof code only.** It isn't product code and selects nothing: the coordinator, its lease or election, the transport, the message format and every number are Gate 4 design (Open; architecture §15.1). It tests a **candidate** for the approved runtime-selection rules (architecture §15.2; Handover Section E; D-047). It uses simulated runtimes, with trust taken from the real G1-6 signed device list ([`../g1-6-device-trust`](../g1-6-device-trust/README.md)). Synthetic data only, no network, no dependency.

Started on 14 December 2026 (D-065). It completes the three parts of G1-13, alongside [`../g1-13-scheduling`](../g1-13-scheduling/README.md).

## The approved rules tested

- **Eligibility always comes before preference.** In order:
  1. the workflow's requirements;
  2. capability and connector compatibility;
  3. trust and permissions;
  4. locality;
  5. fresh availability.

  An ineligible runtime is skipped whatever its priority.
- **Then preference:** the workflow's own preference overrides the workspace's, which overrides the default fallback. There is no hard-coded ranking.
- **If none qualifies,** the run is queued under an expiry policy and the user is told.
- **Fallback never moves an active run.** Losing or revoking a runtime pauses its run for reconciliation.
- **Every assignment binds** the workspace, Run ID, attempt, workflow version, runtime, coordinator authority, capabilities and authorization.

## The candidate (Proposed; ASSUMPTION where marked)

- **Fresh** means the runtime was seen in the last **2 minutes** (ASSUMPTION), and its status is Available or Limited.
- **Preference lists are joined in order:** workflow, then workspace, then default. A runtime in none of them is never picked. **ASSUMPTION:** whether a workflow's list should be exclusive ("only these") is Open. See F1.
- **The queue expires after 1 hour** (ASSUMPTION; the expiry policy is Open).
- **One assignment ledger with generation fencing** (the D-056 pattern) stands in for the Gate 4 coordinator: only the current coordinator can write.
- **Runtimes check offers too.** A runtime re-checks each offer against its own capabilities, refuses offers from an older coordinator than the newest it has seen, and runs each run and attempt once.
- **Immediate fallback.** If a runtime rejects an offer, the coordinator offers the run to the next eligible runtime in the same pass. Each later pass starts afresh.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-13 part 3: priority fallback for new runs |
| Date | 14 December 2026 |
| Approved by | Product owner, 14 December 2026 ("continue", D-065) |
| Environment | Linux x64 container, Node v24.24.0 and v22.23.5. Also GitHub-hosted machines, 14 December 2026 (not the owner's hardware): macOS on arm64, Windows Server 2025 on x64 and Ubuntu on x64, each with Node 24 and 22: 31 of 31 on every one |
| Run | `node run.mjs`; evidence in `evidence-node<major>-<platform>.json`. Mutation check: `python3 mutate.py` |
| Result | **31 of 31 checks pass** on both Node versions; **17 of 17 mutations caught** |

| Area | Checks (all pass) |
|---|---|
| **Eligibility** | Each step excludes a runtime, with its reason: missing verified capability (1); incompatible connector version (2); not on the trusted device list, or paired but not allowed to run workflows (3); a folder on another machine (4); not seen recently, or Unavailable (5). Requirements are checked before trust. |
| **Preference** | The workspace preference picks when the workflow has none. A workflow preference overrides it. An ineligible preferred runtime is skipped, down to the default order. The default order is the user's, and changing it changes the pick. A runtime in no list is never picked. |
| **Queue** | With no eligible runtime, the run is queued and the user is told why, per runtime. It's assigned when one becomes eligible. It expires after the limit, the user is told, and it never runs. |
| **Assignment** | A runtime that lost a capability rejects the offer, and the coordinator falls back to the next at once. A rejected run is offered again later once the runtime can do it. The assignment carries every bound field. An offer delivered twice is acknowledged but not run again. A run request raised again creates no second assignment. |
| **No moving active runs** | The preferred runtime goes offline mid-run: its run is paused for reconciliation, not moved, while a new run falls back. |
| **Revocation (real device list)** | A runtime removed from the G1-6 list fails the trust step and gets no new runs. Its active run is paused, not moved. |
| **Stale coordinator** | The old coordinator's ledger writes are refused. A runtime that heard from the new coordinator refuses old offers. The run ran once. |

### Mutation check (`mutate.py`)

Each safeguard was broken in a temporary copy, and **all 17 were caught**:
- preference applied before eligibility;
- each eligibility step: trust, run permission, freshness, locality and connector compatibility;
- the order of workflow and workspace preferences;
- a hard-coded ranking;
- the queue never expiring;
- the user not told;
- an active run moved;
- the ledger not fenced;
- runtimes not re-checking offers;
- a repeated offer run again;
- runtimes ignoring the coordinator generation;
- no immediate fallback;
- rejected runtimes never retried.

## Findings

- **F1. Is a workflow's preference "these first" or "only these"?** The candidate treats it as "these first", then the workspace's and the default lists. A user who picks one device for privacy or locality might expect "only this one". Locality (step 4) covers data that must stay put, but not a stated wish. **Open:** a product question for the runtime-selection design.
- **F2. A runtime alone can't stop a stale coordinator it hasn't heard about.** A runtime refuses offers from a coordinator older than the newest it has seen. A runtime that hasn't yet heard from the new coordinator would accept an old one's offer delivered directly (recorded as a finding check). In this candidate, the fenced assignment ledger is what prevents a duplicate. That works only while there is one ledger. How a ledger survives the loss of its machine, and how a runtime learns the current generation, are the Gate 4 coordinator design (architecture §15.1, open). Until then, coordinator failover stays out of the first release, as approved.
- **F3. A lost runtime's run waits for the user.** Pausing is the approved rule, and fallback never moves it. If the runtime never returns, the user must decide, and the review needs to show what is known about that run's side effects (execution spec §11).
- **F4. Freshness and expiry are trade-offs.** A short freshness limit skips a runtime that's merely slow to report. A long one sends work to a runtime that's gone. The expiry decides how long a queued run may still run late. Both numbers are Open, and the user is told in both cases.
- **F5. Runtimes report capabilities; the coordinator's view can be stale.** The runtime's own re-check at the offer catches a capability lost since the last report. This is why declared capabilities are not trusted until verified (architecture §15.2).

## Classification

- **Node (Linux, and GitHub-hosted macOS and Windows):** **Pass for the candidate tested.** Evidence only: the coordinator mechanism, transport and every number stay Open (Gate 4), and findings F1 to F5 go to that design.
- **Not tested:** real runtimes on separate machines, real networks and partitions, coordinator failover (not in the first release), and the owner's hardware (OQ-T2).
