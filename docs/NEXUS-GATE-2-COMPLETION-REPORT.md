# NEXUS Gate 2 Completion Report: a reliable single-runtime engine

**Status:** Review completed 18 December 2026 (D-082). **Recommendation: Conditional Pass.** It is recorded as such under the product owner's standing instruction, and flagged back for the owner's review. Items marked **for review** need the owner's look.
**Format:** engineering rules §11, with the Gate 1 report's structure for the gate decision.
**Phase reports:**
- [Phase 1](NEXUS-GATE-2-PHASE-1-REPORT.md) (D-074);
- [Phase 2](NEXUS-GATE-2-PHASE-2-REPORT.md) (D-076);
- [Phase 3](NEXUS-GATE-2-PHASE-3-REPORT.md) (D-077);
- [Phase 4](NEXUS-GATE-2-PHASE-4-REPORT.md) (D-079);
- [Phase 5](NEXUS-GATE-2-PHASE-5-REPORT.md) (D-081).

---

## 1. Verdict

| Exit criterion (implementation plan §5) | Result | Evidence (§3) |
| --- | --- | --- |
| A workflow using all five nodes runs end to end on the Node runtime | **Pass** | E1, E2 |
| It survives a crash at every fault point | **Pass** | E2, E3 |
| It leaves a complete and truthful history | **Pass** | E1, E2, E4 |
| It passes every critical conformance test (T5) | **Pass** on Linux | E5 to E9 |
| Ownership on one runtime is enforced by D-056, proved in G1-5 | **Pass** | E3, E10 |

**Why Conditional and not a full Pass:**
1. **For review:** macOS has no Gate 2 evidence. GitHub hasn't assigned a macOS runner to this repository: every macOS job so far has waited without starting. Linux and Windows pass the full check on Node 24 and 22 (E11, E12).
2. **For review:** the decisions taken under the standing instruction (D-078, D-080) and their ASSUMPTIONS are flagged back to the owner, not yet reviewed.

Neither blocks Gate 3a's planning. Real user data still waits for Gate 1's three conditions (D-071), and backup encryption with it.

## 2. What the review did

The review mapped each exit criterion, and every item of execution spec §16 and database spec §12 that applies to the Node runtime, to a test that runs on product code. It found four gaps and closed three:

| Gap found | Closed by |
| --- | --- |
| The interruption matrix's workflow used three node types; Condition and Transform/JSON were never interrupted | The matrix workflow now uses **all five** node types, with a branch that is skipped. Every runtime that runs the matrix covers them: Node with memory and SQLite, Chromium and WebKit, and the real `SIGKILL` runs. The matrix grew from 33 to **45 cases**, and the real-kill points from 20 to **26** |
| No test ran a workflow end to end on the **worker itself**, with real HTTP, a real folder and SQLite | `apps/worker/test/gate2.test.ts`: all five nodes against a local HTTP server through the protected network adapter, into a real folder; the history checked and re-read after a restart |
| No test showed that a run whose checkpoint is no longer compatible doesn't continue (database spec §12.8; execution spec §16.5, "capability lost") | Three tests on the worker:<br>• a capability is gone after a restart;<br>• the stored workflow was edited on disk;<br>• the runtime changed between plan and approval.<br>Each stops for the user and sends nothing |
| No interrupted-import test (database spec §12.9) | A real `SIGKILL` part-way through an import's transaction leaves nothing behind, and the import then runs cleanly. Export was shown to leave the source history unchanged |
| Gate 2 code had never run on Windows or macOS | **Windows closed.** The first Windows run failed 11 of 456 tests. It found **one product bug**: Windows refuses to flush a file opened read-only, so upgrading any existing store failed there. The safety copy is now opened for writing. It also found a test technique Windows forbids: deleting a held lock file to simulate a lost lock. There the old owner now runs without the lock, and the fence is still checked. The SQLite matrix got a timeout that fits 45 cases. All 456 tests then passed on Windows. **macOS not closed** (§1, condition 1) |

Every new test was checked by breaking the thing it guards:
- the compatibility check removed at inspection;
- the compatibility check removed at approval;
- the import's transaction removed.

All three breakages were caught and reverted.

## 3. Evidence

| ID | Check | Where | Result |
| --- | --- | --- | --- |
| E1 | All five nodes end to end on the worker: Manual Trigger, HTTP GET, Condition, Transform/JSON, HTTP POST, Save File, with a skipped branch | Node 24 and 22, Linux; SQLite; real folder; real HTTP to a local server | Succeeded. GET then POST, each once; the POST body built by Transform; one file with the server's answer. Every node started before it finished; the skipped node never started; each effect was recorded as dispatched before its outcome. The same history after a restart |
| E2 | Interruption matrix: a crash and a failed write at each of the six fault points, on every node they apply to, plus a crash between the temporary file and its name | Node: memory and SQLite (closed and reopened). Chromium 158 here; Chromium 153 and WebKit 26.6 in CI | **45 of 45** everywhere, the same results as Node. The POST arrived once; the run ended as a clean run did; history was only appended; every recovery was approved on the latest plan; no node blamed for a write failure |
| E3 | The worker killed with a real `SIGKILL` at each crash point, on all five node types, and at G1-5's four points | Node, child processes, SQLite, real folder | **26 of 26**: generation 2 took over, recovered with approval and finished; the POST arrived once; one file |
| E4 | History checks on every case of E2 and E3 | as E2, E3 | Legal state changes only; no rerun of an uncertain step without the user's word (R2); no POST without an open dispatch record (R1) |
| E5 | Run fixtures (G1-3 on product code): spec example, retries, timeouts, cancellation, ignoring the signal, Retry-After, duplicate submission, size limits, file conflicts | Node, Chromium, WebKit | **74 of 74**, the same digest `sha256:44b0d9d4…` in every runtime since Phase 3 |
| E6 | Workflow spec §15 fixtures (valid, invalid, graph, template, node, migration, hash) and the definition hash across runtimes | Node; hashes also in Chromium and WebKit | All pass; 3 of 3 hashes match a separate implementation |
| E7 | No blind retry of an uncertain operation (T5) | fixtures F07, F09, P01, P03, P04, P09, P11, P18, P23; matrix; engine guard tests | Never retried. The user decides, and the decision is audited |
| E8 | Incompatible checkpoints (§12.8, §16.5) | Worker, SQLite | Capability lost, stored workflow edited, runtime changed before approval: each stops for the user; nothing sent |
| E9 | Security spec §15 items for the Node runtime (Phase 5): secrets, SSRF, files, connectors, migrations, imports, audit | Node, Linux | All pass ([Phase 5 report](NEXUS-GATE-2-PHASE-5-REPORT.md) §7). An interrupted import also leaves nothing behind |
| E10 | Ownership (D-056, G1-5): simultaneous starts of 2 and 4 workers × 8 rounds; paused owner; busy with no live holder; dropped handle; six stale-owner cases | Node, child processes | One owner every round; the stale owner stopped at its next write or dispatch every time |
| E11 | Other operating systems | GitHub-hosted runners, by hand (`workflow_dispatch`, run 50276314071) | **Windows: 456 of 456** on Node 24 and 22, after the fix in §2. **macOS: no runner assigned** (§6) |
| E12 | `pnpm run check` (typecheck, lint, format, every test) | Linux, Node 24.24.0 and 22.24.0 | **456 of 456** on both |
| E13 | Dependency audit (testing standards §7, Proposed) | pnpm audit | No known vulnerabilities |

**The checks catch what they guard.** Across the phases, 31 deliberate breakages were each caught:
- Phase 4: 7 of 7;
- Phase 5: 18 of 18;
- this review: 3 of 3;
- Phases 2 and 3 tested their own checks the same way.

## 4. Coverage against the specs' test lists

**Execution spec §16:**

| Item | Status |
| --- | --- |
| 1. Scheduler conformance | Met (E5, E6) |
| 2. Crash points, and persistence failure at each | Met (E2, E3) |
| 3. Ownership | Met for worker processes (E3, E10). PWA contexts are Gate 3a |
| 4. Side effects | Met: safe-read retries, a lost response after possible receipt, timeouts, intent failure, redirects, Save File at each stage, the retry ceiling and window, audited reconciliation |
| 5. Cancellation and capability | Met: cancel before, during a read and during an effect; a node ignoring its signal; capability missing at validation, before dispatch and after a restart (E8) |
| 6. Data protection | Met on Node: redaction, large output, storage low and full. PWA storage denial is Gate 3a |
| 7. Cross-runtime equivalence | Met for Node, Chromium and WebKit (E2, E5, export package) |
| 8. SQLite and IndexedDB proofs | SQLite: met on Linux (E2, E3, Phase 4 storage tests) and in Gate 1 on macOS and Windows (G1-1). IndexedDB is Gate 3a |

**Database spec §12:**

| Item | Status |
| --- | --- |
| 1. Adapter conformance | Met: memory and SQLite in Node, memory in browsers |
| 2. DB-P1 | Met in Gate 1 (G1-1, D-057) |
| 3. DB-P2 (IndexedDB) | Gate 3a |
| 4. Rollback, conditional writes, duplicates | Met: fenced, all-or-none appends; one run per submission |
| 5. Storage full and busy at each point | Met by injected write failure at every point. A real full disk was not tested |
| 6. Artifacts | Met for Save File (temporary name, verification, leftovers removed). There is no other artifact store in Gate 2 |
| 7. Migrations | Met: interrupted (real `SIGKILL`), failed, newer refused. **Restoring from the safety copy has no command yet:** the copy is a checked SQLite file the user can put back by hand |
| 8. Incompatible checkpoints | Met (E8) |
| 9. Export and import | Met: versions, malformed and damaged packages, interrupted import, the source preserved. Partial artifacts: packages carry no files in Gate 2 |
| 10. Retention | Met: unfinished and unsettled runs survive cleanup; nothing is deleted by default |

**Not measured:** the coverage floor (testing standards §7, Proposed, OQ-T4). Measuring it needs a coverage tool that isn't an approved dependency. The mutation checks above are the stronger evidence, and they are recorded.

## 5. Risks carried forward (for review)

1. **The worker has no command that runs a workflow.** The engine runs workflows, and the tests drive it; the user-facing command and trigger come with Gate 3.
2. **Copies and exports are not encrypted,** and a package checksum is not a signature (Phase 5 §6). Encrypted backup waits on D-071's condition 3.
3. **The window between the last ownership check and the send** (G1-5 F3) remains. R4 covers it: the request becomes uncertain and the user decides.
4. **ASSUMPTIONS awaiting review:**
   - storage thresholds of 256 MiB and 64 MiB;
   - an identical file counts as the interrupted write;
   - the extra blocked address ranges;
   - Windows reserved names are refused everywhere;
   - 50 MB packages;
   - the run time limit restarts per attempt.
5. **No concurrency or memory limit** (Open). The worker starts no run on its own yet.
6. **macOS** (§1).

## 6. Other operating systems (E11)

| Run | Windows (Node 24, 22) | macOS (Node 24, 22) |
| --- | --- | --- |
| 50275698143, review commit c393999 | **Failed:** 11 of 456 tests, explained in §2 | Queued; never started |
| 50276314071, with the fix (514bacc) | **Passed:** typecheck, lint, format and 456 of 456 tests | Queued; no runner assigned |

The weekly scheduled run includes macOS, and so will any later run by hand. The Windows result was a reminder that the platforms job ran only on a schedule or by hand, never on a pull request. **Since then (D-083):** at the owner's request, Windows on Node 24 and 22 now runs on every pull request and every push to main. macOS stays weekly and by hand.

**Pull request #74 CI** (run 50277206721): `linux (24)`, `linux (22)` and `browsers` passed. Chromium 153 and WebKit 26.6 passed 74 of 74 fixtures with the same digest as Node, and the matrix 45 of 45, the same as Node. Each read Node's export package byte for byte and refused a damaged one.

## 7. Recommended next step

1. **The owner reviews this report, D-078 and D-080,** and confirms or changes the Conditional Pass.
2. **Plan Gate 3a, the PWA.** Its own approval comes first, as Gate 2's did. The PWA move (D-050) comes before Gate 3a holds real data.
3. **macOS evidence when a runner is available.** The weekly scheduled run tries every Monday.
