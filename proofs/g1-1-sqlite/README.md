# Gate 1 proof G1-1: SQLite (DB-P1)

**Proof code only.** It isn't shipped and isn't product code (D-051). It tests the EX-05 list in database spec §6.2 for both candidate libraries.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-1 / DB-P1: SQLite durability, transactions, crash recovery, concurrency, storage-full, backup and restore |
| Why | Gate 1 proof area "database crash durability" (Section N); database spec §6.2 (EX-05) |
| Approved by | Product owner, 12 December 2026 (D-051) |
| Date run | 12 December 2026 |
| Environment | Linux x64 (kernel 6.18), 4 CPUs, ext-family file system on a virtual disk, in a cloud container |
| Runtimes | Node.js 22.23.5 and Node.js 24.24.0 (ADR-0003 pins Node 24) |
| Libraries | `node:sqlite` (built into Node); `better-sqlite3` 13.2.0. Both bundle SQLite 3.54.1. |
| Settings tested | WAL journal; `synchronous=FULL` and `NORMAL`; `busy_timeout` 5 s for writers. Settings are still Open (database spec §6.2); these are test settings, not a selection. |
| How to repeat | `cd proofs/g1-1-sqlite && npm ci`, then `G1_DRIVER=node-sqlite node run.mjs 40` and `G1_DRIVER=better-sqlite3 node run.mjs 40` |
| Raw results | `evidence-<library>-node<major>-linux.json` in this folder |

## Results (Linux)

All four combinations (two libraries × Node 22 and 24) passed 11 of 11 checks, in each of several full repeat rounds.

| Check | EX-05 item | What it shows | Result |
|---|---|---|---|
| A | Commit and rollback | Rollback and a failed multi-write transaction leave nothing; commit keeps everything | Pass |
| B-FULL, B-NORMAL | Crash and restart | 40 runs each: the writer is killed with SIGKILL at a random moment. Every commit acknowledged before the kill is present, no batch is partial and integrity holds. About 50,000 to 120,000 acknowledged batches per check. | Pass |
| C1 | Concurrency | Two writer processes in tight loops: durability holds, but in some runs one writer made no progress before the kill (0 to 4 runs of 20) | Pass for durability; **fairness finding** (below) |
| C2 | Concurrency | Same, with 1 ms between commits: durability holds and both writers progress in every run | Pass |
| D | Concurrency with a guard | Four processes race to claim 500 records with a conditional update; every record has exactly one owner, and all four won some | Pass |
| E | Concurrency | A second connection gets a clear "busy" error while another holds the write lock, then succeeds | Pass |
| F | Storage full | Simulated with a page limit: the failing transaction rolls back, earlier commits stay, integrity holds, writing resumes after space is freed | Pass |
| F2 | Storage full | A real 1 MB disk filling up: same outcome, and the database reopens cleanly | Pass |
| G | Backup and restore | Online backup while another process writes; the copy has integrity and no partial batches; restore from the copy and `VACUUM INTO` match | Pass |
| H | Checkpoint and workload | Measurements only (no targets yet, OQ-T4): about 0.1 to 0.17 ms per committed transaction with FULL and about 0.02 ms with NORMAL; 10,000 rows in one transaction in 14 to 35 ms; a WAL checkpoint emptied a 2.4 MB WAL in 6 to 9 ms | Measured |

## Classification

- **Linux: Pass** for both libraries, under the conditions above.
- **G1-1 overall: not yet classifiable.** EX-05 requires the same checks on macOS and Windows. They haven't run, because no machine is available (OQ-T2; D-018). Until then G1-1 is neither Pass nor Conditional Pass.

## Limitations (must be stated with the result)

1. **Process crash, not power loss.** SIGKILL proves durability against a crashed process. It doesn't prove durability against an OS crash or power cut. Commits with FULL took about 0.1 ms, which suggests the virtual disk acknowledges flushes from a cache. Power-loss behaviour can only be tested on real hardware.
2. **One platform.** Linux x64 only. macOS and Windows are untested (OQ-T2).
3. **One SQLite version** (3.54.1), bundled by both libraries.
4. **The "disk full" test used a memory-backed file system,** not a physical disk.

## Findings and recommendations (Proposed)

1. **Keep `better-sqlite3` as the library** (the approved conditional direction, database spec §6.2), pending macOS and Windows runs. Both libraries behaved identically here. `better-sqlite3` 13.2.0 ships prebuilt binaries for macOS, Windows and Linux on x64 and arm64, with no install-time compile, which lowers the build-compatibility risk. `node:sqlite` stays a fallback candidate. It prints an "experimental" warning on Node 22 but not on Node 24.24.0; its current stability level should be checked in the Node.js documentation before relying on it.
2. **Use `synchronous=FULL` at execution durability points** (Proposed for database spec §6.2, which leaves settings Open). NORMAL also survived process kills, but SQLite documents that in WAL mode it can lose the most recent commits on power loss. The cost measured here was about 0.1 ms per commit.
3. **Use one writer process per store, with short transactions.** SQLite's busy waiting isn't fair: a process writing in a tight loop can starve another for seconds (C1). This supports the approved rule that only one worker owns a store (database spec §6.2; execution spec §9). The product shouldn't rely on `busy_timeout` to share a store between busy writers.
4. **Conditional updates work as a claim primitive within one machine** (D). That doesn't settle the ownership mechanism across runtimes, which is still Open (G1-5).

## Next

- Run the same commands on macOS and on Windows (OQ-T2), and record the results here.
- Then the product owner classifies G1-1 and decides the library and settings.
