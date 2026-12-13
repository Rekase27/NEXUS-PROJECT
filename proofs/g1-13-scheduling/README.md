# Gate 1 proof G1-13: duplicate-safe scheduling and update interruption (Node worker)

**Proof code only.** It isn't product code, and it selects nothing. The scheduler, schedule syntax, storage and every number stay **Open** (workflow spec §13.1). It tests one **candidate** for the approved scheduling direction, so the product owner can decide on evidence. It reuses the approved ownership mechanism (D-056) from [`../g1-5-ownership`](../g1-5-ownership/README.md). It uses synthetic data only, makes no network calls, and adds no dependency (`node:sqlite`, D-051).

Started on 13 December 2026 at the product owner's request ("start G1-13", D-062).

## What G1-13 covers, and what this proof covers

| Part of G1-13 (plan §4.2) | This proof |
|---|---|
| Duplicate-safe scheduling | **Yes,** on the Node worker |
| Update interruption and recovery | **Yes,** on the Node worker: the worker is stopped mid-run and an engine of another version starts |
| Priority fallback | **No.** Fallback picks another runtime when the preferred one isn't available (architecture §15.2). That needs at least two registered runtimes, which wait for runtime identity and pairing (G1-6) and the Gate 4 coordinator design. |

The PWA never runs schedules (workflow spec §13.1; C-101), so the scheduling part doesn't apply to it. Updating the PWA mid-run, when a new service worker replaces the old one, isn't covered here.

## The candidate (Proposed; ASSUMPTION where marked in the code)

Every rule below comes from the approved direction in workflow spec §13.1. How each rule is carried out is the candidate under test.

1. **Explicit time zone.** A schedule names an IANA zone. Occurrences are worked out in that zone, never the device's.
2. **Stable occurrence identity.** Each occurrence is identified by `<schedule>@<local date>T<local time>[<zone>]`. The same occurrence gets the same identity however often, or wherever, it is worked out.
3. **Occurrence first, then the request.** The occurrence and the decision about it ("due" or "missed") are written first. The run request comes after, in a separate transaction. Two independent layers stop a second request for one occurrence:
   - the occurrence's status, which changes from "due" to "requested" in the same transaction as the request;
   - a UNIQUE key on the request's occurrence.
4. **The cursor only moves forward.** Each schedule records how far it has been evaluated. A clock that goes back leaves the cursor where it is.
5. **Missed occurrences are skipped and recorded by default.** An occurrence is "missed" when the scheduler sees it more than a grace period after it was due. The grace period is **ASSUMPTION: 60 s**. Catch-up is off by default. When it is on, at most N of the most recent missed occurrences within a set age run, one run each (**ASSUMPTION:** the numbers are the test's own).
6. **Overlap queues.** A new run waits while a run of the same workflow is running, waiting for approval, or needing attention.
7. **One owner per store, with fencing** (D-056). Every write checks the owner generation inside its own transaction.
8. **An interrupted run is never restarted automatically** (execution spec §11.2). On startup, a run left "running" by an earlier owner becomes:
   - "awaiting approval" if this engine supports the node-type versions the run was pinned to;
   - "needs attention", with the reason, if it doesn't.

   The run continues only after the user approves.

**ASSUMPTION: schedule syntax.** "Daily at HH:MM" is the only form tested.

**ASSUMPTION: daylight saving.** A local time skipped by a forward change runs at the same offset after the gap, so 02:30 becomes 03:30. A local time that happens twice runs once, at the first instance. Workflow spec §13.1 requires defined behaviour but doesn't choose one.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-13: duplicate-safe scheduling and update interruption, Node worker |
| Date | 13 December 2026 |
| Approved by | Product owner, 13 December 2026 ("start G1-13", D-062) |
| Environment | Linux x64 container; Node v24.24.0 and v22.23.5 (ICU 78.3, tzdata 2026e). Also GitHub-hosted macOS (arm64), Windows (x64) and Ubuntu, Node 24 and 22: see "Other platforms" |
| Run | `node run.mjs`; evidence in `evidence-node<major>-<platform>.json`. Mutation check: `python3 mutate.py` |
| Result | **34 of 34 checks pass** on both Node versions, on every machine |

| Check | Result |
|---|---|
| **A. Time zones.** New York, London, Lord Howe (30-minute change), Jakarta, Chatham, Santiago; daily at 01:30 and 02:30 through 2026 | One occurrence on each of 365 local days, in order, with distinct identities. Daylight-saving cases found and handled: New York 02:30 skipped (8 Mar) and 01:30 repeated (1 Nov); London 01:30 skipped (29 Mar) and repeated (25 Oct); Lord Howe 01:30 repeated (5 Apr). New York's skipped 02:30 runs at 07:30 UTC (03:30 local), and the repeated 01:30 runs at 05:30 UTC (the first one). |
| **B. Device time zone.** The same schedules worked out in processes running in UTC, Jakarta, Los Angeles and Kiritimati (UTC+14) | Identical occurrences everywhere (one digest) |
| **C. Normal running.** Hourly ticks for 10 days | 10 requests, 10 runs, one per occurrence |
| **D. Clock set back** by 3 hours, a day and 1 s, after a run | Nothing new; nothing runs twice; the cursor stays at the latest time |
| **E. 3 days offline** | Default: the 3 missed occurrences are recorded as missed, and only the one due now runs. Catch-up on (at most 1, within 2 days): one extra run, and 2 recorded as missed. |
| **F. Killed (`SIGKILL`) at 4 points,** restarted 10 s later and 2 h later (8 cases) | After the occurrence or after the request: one request, one run, even 2 h later, because the occurrence was already recorded as due. After the run started, or after its side effect: one request; the run waits for approval and isn't rerun; the side effect happened at most once. |
| **G. Overlap** | The new run queues behind the running one, then starts once it ends |
| **H. Two schedulers** | A second scheduler is refused while the first holds the store. After the lock is lost (deleted, or a second path on Windows) and a new owner takes over, the old one is stopped at its first write: `stale scheduler 2, current 3`. One request and one run. |
| **I. Update mid-run.** The worker is killed after its side effect under engine A; an engine of another version starts | Engine B supports the pinned node versions: the run waits for approval, then finishes after approval without repeating its side effect. Engine C doesn't support them: the run needs attention, and the note names the node versions. |
| **J. Repeated request.** The run request for one occurrence is raised again (a retry after a lost reply) | Ignored; one request, one run |

### Mutation check (`mutate.py`)

Each safeguard was broken in a temporary copy, and the proof run was checked to see whether it failed.

| Safeguard removed | Caught by |
|---|---|
| UNIQUE request key and idempotent insert | J |
| Fencing | H |
| Ask-before-resuming (interrupted runs requeued) | F, 4 checks |
| Engine-version check on resume | I |
| Forward-only cursor | D |
| Occurrence-status guard alone | **Not caught, as designed.** The UNIQUE key stops the duplicate. With both removed, F and J fail (10 checks). |
| Stable occurrence identity alone | **Not caught, as designed.** The forward-only cursor never evaluates an occurrence twice. With both removed, D fails. |

So each duplicate safeguard is either tested directly or backed up by a second, independent layer that is.

## Other platforms

The `Gate 1 proofs` workflow ran this proof on GitHub-hosted machines on 13 December 2026. These aren't the owner's hardware.

| Machine | Node | Result |
|---|---|---|
| macOS 26 (Darwin 25.6), arm64 | v24.24.0, v22.24.0 | 34 of 34 |
| Windows Server 2025 (build 26100), x64 | v24.24.0, v22.24.0 | 34 of 34 |
| Ubuntu, x64 | v24.24.0, v22.24.0 | 34 of 34 |

Every run had ICU 78.3 and tzdata 2026e, and gave the same occurrence digest (`e4fed18427290f5a`) as the Linux container. On Windows, the kill is `TerminateProcess`, and the lost lock is simulated by a second path to the store, as in G1-5.

## Findings

- **F1. Daylight-saving behaviour must be chosen.** The candidate shifts a skipped time forward and uses the first of a repeated time. The alternatives are to skip the occurrence, or to run at both instances. Workflow spec §13.1 requires defined behaviour, and the choice is Open. Whichever is chosen, users should see it in the schedule's next-occurrence display.
- **F2. Changing a schedule changes its identities.** An identity contains the local time and the zone, so editing either starts a new series. The editing rules aren't specified: whether a pending or missed occurrence of the old series is kept, cancelled or shown. They belong with the schedule representation (Open).
- **F3. The lateness grace decides between "runs late" and "missed".** A worker that restarts within the grace runs the occurrence. After it, the occurrence is skipped, unless it was already recorded as due before the crash. A recorded "due" still runs, late (F: 2 h). The grace and whether a recorded-due occurrence should expire are Open (§13.1: "age, count, coalescing, expiry").
- **F4. A clock set forward looks like downtime.** A wrong clock that jumps ahead marks occurrences missed, or runs the one that seems due, early. The proof can't tell this from real downtime. A clock that goes back does no harm (D).
- **F5. An interrupted run blocks its workflow's queue.** With overlap queuing, a run waiting for approval stops later scheduled runs of the same workflow from starting. They wait, and later ones may be recorded as missed. The candidate does this on purpose (ASSUMPTION), and the user should be told. The alternative, letting new runs start beside an interrupted one, needs the parallel-run safety §13.1 requires.
- **F6. A stale scheduler is stopped at its first write, not before.** A stale scheduler with nothing to write does no harm, because reading is harmless. Every write it attempts is refused and recorded (D-056 pattern).
- **F7. Version compatibility on update.** The candidate pins each run to its node-type versions and checks them on resume. The real compatibility rules belong to the safe-checkpoint rules (execution spec §11.2, OQ-7, Open).

## Classification

- **Node worker (Linux, and GitHub-hosted macOS and Windows):** duplicate-safe scheduling and update interruption, **Pass for the candidate tested.** This is evidence only: the scheduler design, syntax, storage and numbers stay Open (workflow spec §13.1), and findings F1 to F7 go to that design.
- **Priority fallback: not started.** It needs several runtimes (G1-6, Gate 4).
- **PWA:** scheduling doesn't apply. An update mid-run isn't covered.
- **Not tested:** power loss; the owner's own hardware (OQ-T2), as the macOS and Windows runs were on hosted machines; real operating-system sleep and wake; system time-zone database updates while running.
