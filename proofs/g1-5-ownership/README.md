# Gate 1 proof G1-5: one owner per store (Node worker)

**Proof code only.** It isn't product code. **The mechanism it tests was approved for the Node worker on 13 December 2026 (D-056).** It tested one candidate for the approved direction EX-07 C, "a process-level lock plus fencing" (execution spec §9.1), so the product owner can decide on evidence. It reuses the G1-3 proof engine in [`../g1-engine`](../g1-engine/README.md). Synthetic data only, and no network.

## The mechanism (Approved, D-056)

1. **A process lock.** The worker opens a small SQLite file, `store.lock`, and holds an exclusive transaction on it for as long as it runs.
   - The operating system releases the lock when the process ends, however it ends.
   - A second worker is refused. If two workers start at the same instant, both can lose SQLite's lock escalation, so a refusal is retried for 300 ms with random waits.
   - No new dependency: `node:sqlite` (D-051), or `better-sqlite3` in the product.
2. **A durable owner generation.** On taking the lock, the worker increments a generation number stored in the same database as the run journal.
3. **Fencing.** Every journal write checks, inside its own transaction, that the worker's generation is still current. The engine also checks right before any side effect leaves the runtime: a POST, or a file write. A worker whose generation is out of date can write nothing and send nothing. Its refused attempts are themselves recorded.

The lock stops two workers running at once. The generation and fencing catch the case where the lock is lost while the old worker is still alive. For example, the lock file is deleted or copied by a user, a backup or a sync tool, or the data folder is reached by two paths. A lease alone isn't relied on (engineering rules §6.8).

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-5, Node worker part |
| Date | 13 December 2026 |
| Approved by | Product owner, 13 December 2026 ("yes start G1-5") |
| Environment | Linux x64 container; Node v24.24.0 and v22.23.5. Also, on 13 December 2026, GitHub-hosted virtual machines (not the owner's hardware): macOS 26 on arm64 and Windows Server build 26100 on x64, with Node v24.24.0 and v22.24.0, 50 rounds each |
| Run | `node run.mjs [rounds]`; evidence in `evidence-node<major>-<platform>.json` (`linux`, `darwin`, `win32`) |

| Check | Result |
|---|---|
| 2 and 4 workers started at the same moment, 100 rounds each | Exactly one owner every round |
| Store busy past the 300 ms window, with no live holder (added 14 December 2026) | The starting worker kept trying and got the store once it was free. The old code gave up, and failed this check. |
| A paused owner keeps the store | A second worker is refused |
| Owner killed (`SIGKILL`) at 4 points: during a GET, before a POST is sent, with the POST in flight, before the file write | The OS released the lock; the next worker took generation 2, recovered with the user's approval and finished. The POST arrived once. |
| **Stale owner,** 6 cases: lock lost while the old owner is paused, a new owner takes over and finishes the run, then the old owner resumes | The old owner was stopped at its very next write or dispatch every time. There were no old-generation writes after the takeover and no send or file write by the old owner. The POST arrived once, and there is one file. |

**The checks were tested:**
- Removing the fencing check made all 6 stale-owner cases fail.
- Removing the check before dispatch let the old owner send the POST a second time; that case failed.

## Findings

| # | Finding | What it needs |
|---|---|---|
| F1 | **Simultaneous start can leave no owner.** Two workers starting at the same instant both lost SQLite's lock escalation and both reported the store as taken. Never two owners, but the run didn't start. A short retry with random waits fixed it in every round. **Update, 14 December 2026:** in one CI run on a GitHub-hosted Windows machine (Node 24), 1 of 50 rounds with 4 workers still ended with no owner within the 300 ms window. That's safe, since there was never a second owner, but nothing ran. The rerun passed all 50 rounds. **Fixed, 14 December 2026:** the holder now writes its process ID next to the lock. After the window, a refused worker reports the store as taken only if that process is still running; otherwise it keeps retrying, up to 10 s (ASSUMPTION). The SQLite lock alone still decides ownership, so the file can't create a second owner. A new check covers this. Locally, and on GitHub-hosted Linux, macOS and Windows machines (Node 22 and 24, CI run of 14 December 2026), 50 rounds of 2 and 4 workers had one owner every round, and the new check passed. | Keep the retry in the product's lock. The window (300 ms here) is Open. **Also:** a worker refused at startup should check that another worker really holds the lock, and keep retrying if none does, rather than give up after a fixed window. Starting is never blocked for long, and two owners stay impossible. |
| F2 | **An unreferenced lock handle can be released by garbage collection.** On Node 24, a test worker that took the lock and dropped its handle lost the lock, and a second worker became owner too. The mechanism now holds every lock for the life of the process. | A product rule: the lock handle is owned by the process, never by a short-lived object. A unit test should cover it. |
| F3 | **One window remains between the final check and the send.** If a worker is paused after its last ownership check but before its request leaves, it can still send after losing ownership. Fencing can't close this without the destination's help. The R4 reconciliation rules cover it: the new owner sees the operation as dispatched, marks it uncertain and asks the user (case "POST in flight"). | Nothing for the first release. Idempotency keys (post-MVP) would close it at the destination. |
| F4 | **On Windows, a held file can't be deleted.** The "lock file deleted" scenario can't happen there, but a different path to the same folder or a copied folder still can. Fencing covers both. Done on GitHub-hosted machines: on Windows the stale-owner cases reach the same folder through a second lock path, since the held lock file can't be deleted. All passed. |

## Classification

- **Node worker one-owner enforcement (EX-07 C): Pass on Linux, macOS and Windows,** with findings F1 and F2 built into the candidate. macOS and Windows ran on GitHub-hosted virtual machines; the owner's own hardware is still recommended before release (OQ-T2).
- **Stale-coordinator rejection: not covered.** The first release has one runtime and no coordinator (Group A). The coordinator's authority, lease and election are a Gate 4 design, open in architecture §15. The generation-plus-fencing pattern shown here is the candidate for it, but this proof doesn't test it across devices.
- **PWA (EX-06 C, Web Locks): not covered here.** The installed app and a Safari tab are separate stores (C-114). The PWA guard needs its own small device check.

**Decided (D-056, 13 December 2026):** the product owner adopted this mechanism (process lock, durable generation, fenced writes and a check before dispatch) as the Node worker's ownership mechanism for Phase 4.
