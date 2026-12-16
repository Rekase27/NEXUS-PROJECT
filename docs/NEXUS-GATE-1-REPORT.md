# NEXUS Gate 1 Completion Report

**Status:** **Gate 1 passed as a Conditional Pass, 16 December 2026 (D-071).** Approved by the product owner on the terms in §1: conditions 1 to 3 (§8.1) must close before real user data; items 4 to 6 pass to later gates (§8.2). Drafted 15 December 2026 (D-070).
**Purpose:** The Gate 1 completion report (engineering rules §11). It covers the feasibility proofs G1-1 to G1-13 (implementation plan §4; testing standards §11.1): what each proved, on what, with what evidence, and what stays open.

**Labels:** **Approved**, **Proposed** and **Open** as in the specs (D-042). Every mechanism a proof tested is a **candidate**: passing a proof does not approve a design. The evidence classes are Pass, Conditional Pass and Fail (testing standards §2).

---

## 1. Verdict (Approved, D-071)

**Recommended outcome: Gate 1 Conditional Pass.** No proof failed. No safety, data-loss or duplicate-execution failure was found that the candidates could not handle.

Conditions to close **before real user data** (§8.1):
1. **iPad and iPhone storage over days:** the saved data survives 2 to 3 days without use, and a restart (G1-2, G1-8).
2. **iPad and iPhone screen-locked run recovery:** about 5 minutes with the screen locked (G1-8).
3. **Backup encryption on the iPad:** passkey with Face ID, saving the file, timing; then a security review of the design (G1-11).

Handed to later gates (§8.2):
4. **G1-7, the desktop app lifecycle on a real Mac and PC:** blocked by hardware (OQ-T2). It must pass before any desktop app ships.
5. **Gate 4 coordinator design:** stale-coordinator rejection (G1-5), and moving an active run (G1-13 part 4, staged by the Handover).
6. **Designs still Open:** desktop and server key storage (G1-9), retry values and outcome rules (G1-12: OQ-4, OQ-6), the scheduler, backup and sync details.

If the owner approves on these terms, Gate 2 (a reliable single-runtime engine) can be planned. Gate 2 does not depend on items 4 to 6.

## 2. Implemented functionality (what was built)

Proof code only, in [`proofs/`](../proofs) (D-051, D-052, D-054). None of it is product code, and none of it ships.

| Proof | Folder | What it is |
| --- | --- | --- |
| G1-1 | [`g1-1-sqlite`](../proofs/g1-1-sqlite/README.md) | SQLite durability, crash and concurrency harness for `better-sqlite3` |
| G1-2, G1-8 | [`g1-pwa`](../proofs/g1-pwa/README.md) | Home-screen test app for IndexedDB durability, eviction, storage full and run recovery; automated Chromium runner |
| G1-3, G1-4, G1-12 | [`g1-engine`](../proofs/g1-engine/README.md) | A throwaway proof engine run on Node and Chromium: conformance, fault injection at every checkpoint, retry and reconciliation |
| G1-5 | [`g1-5-ownership`](../proofs/g1-5-ownership/README.md) | Process lock, durable generation and fenced writes (D-056) |
| G1-6 | [`g1-6-device-trust`](../proofs/g1-6-device-trust/README.md) | Signed device list, pairing with QR and words, recovery code, passkey page (D-064) |
| G1-9 | [`g1-9-ai-auth`](../proofs/g1-9-ai-auth/README.md), [`g1-9-openrouter`](../proofs/g1-9-openrouter/README.md), [`g1-9-desktop-keys`](../proofs/g1-9-desktop-keys/README.md) | Memory-only AI sign-in in the PWA with a fake provider and with real OpenRouter; desktop and server key storage (Keychain, DPAPI, owner-only file) |
| G1-10 | [`g1-10-data-placement`](../proofs/g1-10-data-placement/README.md) | Copies, restores and lost devices run nothing until adopted; no credentials in data |
| G1-11 | [`g1-11-data-lifecycle`](../proofs/g1-11-data-lifecycle/README.md), [`g1-11-backup-crypto`](../proofs/g1-11-backup-crypto/README.md) | Export and import, retention, deletion, snapshot and restore; backup encryption to 1A, 2A, 3A (D-068) |
| G1-13 | [`g1-13-scheduling`](../proofs/g1-13-scheduling/README.md), [`g1-13-fallback`](../proofs/g1-13-fallback/README.md), [`g1-13-takeover`](../proofs/g1-13-takeover/README.md) | Duplicate-safe scheduling and update interruption; priority fallback for new runs; the first device failing mid-run (D-069) |

CI: [`.github/workflows/gate1-proofs.yml`](../.github/workflows/gate1-proofs.yml) runs every Node proof on GitHub-hosted Linux, macOS and Windows, with Node 22 and 24. It has read-only permissions and uses no third-party actions.

## 3. Files created or modified

- `proofs/**`: the proof folders above, each with a README, its code, and evidence JSON files.
- `.github/workflows/gate1-proofs.yml`.
- `docs/`: decision log D-048 to D-070; the implementation plan's Gate 1 rows; the security spec (§6.2, §11.1, OQ-S11); the threat model; the database spec (OQ-D10); [`NEXUS-DEVICE-TRUST-OPTIONS.md`](NEXUS-DEVICE-TRUST-OPTIONS.md); [`NEXUS-BACKUP-ENCRYPTION-OPTIONS.md`](NEXUS-BACKUP-ENCRYPTION-OPTIONS.md); this report.
- The roadmap was not changed.

## 4. Architecture changes

None to the approved architecture. The owner made these decisions during Gate 1:

| Decision | What |
| --- | --- |
| D-055 | Engine fault-injection finding F1 decided |
| D-056 | Ownership mechanism: process lock, durable generation, fenced writes |
| D-057 | `better-sqlite3` adopted |
| D-059, D-061 | PWA AI sign-in: OpenRouter, key in memory only; sign-out behaviour |
| D-064 | Device trust: all four recommended choices |
| D-068 | Backup encryption: 1A, 2A, 3A |
| D-069 | Preferred device first, then others; the next device diagnoses, then continues only if safe |

Each is recorded in the [decision log](NEXUS-PHASE-0-DECISION-LOG.md). Their detailed mechanisms stay Proposed until a design review.

## 5. Tests run and actual results

"Mutation-checked" means each safeguard was broken on purpose in a temporary copy, and the proof had to catch it.

| Proof | Where it ran | Result | Class |
| --- | --- | --- | --- |
| **G1-1** SQLite | Linux; GitHub-hosted macOS and Windows | Every check passed | **Conditional Pass** for `better-sqlite3`. Conditions: install without install scripts; one writer per store. Not tested: power loss, the owner's hardware |
| **G1-2** IndexedDB | Chromium (Linux); owner's iPhone and iPad (home-screen app) | Chromium: all passed. iPhone and iPad: every confirmed write kept through 9 force-quits and 11 reloads; aborted saves left nothing | **Conditional Pass.** Storage full shows as `UnknownError` on the iPhone; the iPad was tested only with limits; eviction after days is outstanding |
| **G1-3** Engine conformance | Node 24, Node 22, Chromium | Same results on each, and the same on macOS and Windows | **Pass.** A Safari run on the iPad is recommended |
| **G1-4** Fault injection | Node, Chromium | Every checkpoint, before and after dispatch | **Pass** |
| **G1-5** One owner | Linux, macOS, Windows | All passed, including the startup gap fixed on 14 Dec (12 checks) | **Pass** for the Node worker. Stale-coordinator rejection waits for Gate 4 |
| **G1-6** Device trust | Node on Linux, macOS, Windows; Chromium; owner's iPad and iPhone | 33 of 33; passkey page 10 of 10; iPad passkey with Face ID passed; the passkey synced to the iPhone | **Pass** for the candidate. Mutation-checked |
| **G1-7** Desktop lifecycle | — | Not run | **Not started.** No Mac or PC (OQ-T2, D-018) |
| **G1-8** iOS and PWA limits | Owner's iPhone and iPad | Run recovery after reopening was consistent every time | **Conditional Pass.** Screen locked and absences of several minutes are outstanding |
| **G1-9** AI authentication | Chromium; owner's iPad and iPhone; real OpenRouter on the iPad; Linux, macOS (Keychain), Windows (DPAPI) | PWA 18 of 18, with every page check on the devices. Real OpenRouter passed. Desktop and server: 12, 11 and 12 checks, all passed | **PWA: Pass.** Desktop and server: **Pass for the candidate**; the storage design stays Open (boundary: the operating-system user account; plain file at rest on a Linux server) |
| **G1-10** Data placement | Node 24 and 22 | 23 of 23 | **Pass** for the candidate. Mutation-checked |
| **G1-11** Lifecycle | Node on Linux, macOS, Windows; Chromium | 26 of 26; 8 of 8 in Chromium; 18 of 18 mutations caught | **Pass** for the candidate |
| **G1-11** Backup encryption | Node on Linux, macOS, Windows; Chromium | 12 of 12; 5 of 5 in Chromium; 9 of 10 mutations caught (the tenth is blocked by the platform itself) | **Pass** for the candidate. The iPad run is outstanding |
| **G1-12** Retry and reconciliation | Node | The approved rules R1 to R4 behaved as specified | **Conditional Pass.** Conditions: OQ-4, OQ-6, findings F2 and F4 |
| **G1-13** Scheduling and update interruption | Node on Linux, macOS, Windows | 34 of 34 | **Pass** for the candidate. Mutation-checked |
| **G1-13** Priority fallback | Node 24 and 22 | 31 of 31 | **Pass** for the candidate. Mutation-checked |
| **G1-13** First device fails mid-run | Node on Linux and Windows | 24 of 24; 15 of 15 mutations caught | **Pass** for the candidate. macOS not run: no GitHub machine was assigned |

The evidence for each run is in its proof folder (`evidence-*.json`).

## 6. Known limitations

- **Proofs are candidates, not designs.** Every number in them (timeouts, limits, expiries) is an ASSUMPTION.
- **Desktop: only CI machines.** It has run only on GitHub-hosted machines, never on a real desktop with sleep, updates or user sessions (G1-7).
- **The iPad and iPhone are the only Apple devices tested.** Safari behaviour on other devices and other iOS versions is untested.
- **Simulated coordinator.** The runtime network uses one fenced ledger to stand in for the Gate 4 coordinator, with no real transport between devices.
- **No power-loss test.** Power loss was not tested for SQLite or IndexedDB.

## 7. Remaining risks

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| iOS evicts the PWA's data after days unused | Workflows and history on the iPad or iPhone could be lost | Persistent storage was granted. The multi-day check (condition 1) and backups (D-068) |
| An uncertain side effect, such as a POST or an email, can't be verified | The user has to decide; this affects the experience | Pause and ask (Approved). Idempotency keys later (connector spec §8.2). G1-12 F2; G1-13 takeover F3 and F5 |
| The desktop key boundary is the operating-system user account | Other software running as the same user can read the key | Recorded as G1-9 finding F1; decided in the EX-16 design review |
| A silent device may still be running | Moving its run could repeat a side effect | Continue only where services deduplicate, otherwise pause (D-069; G1-13 takeover F2) |
| Losing the backup code loses the backups | By design (2A) | The recovery kit and its wording (D-068) |

## 8. Acceptance criteria

The criterion for Gate 1: each proof area (testing standards §11.1) is recorded as Pass, Conditional Pass or Fail, with reproducible evidence (implementation plan §4).

**Passed** (Pass or Conditional Pass, with evidence):
- engine conformance;
- the SQLite proof;
- the IndexedDB proof (conditional);
- fault injection;
- one-owner tests (Node worker);
- runtime registration and revocation (candidate);
- iOS and PWA suspension (conditional);
- AI-provider authentication (PWA; desktop candidate);
- data placement;
- retention and backup (candidate);
- retry and reconciliation (conditional).

**Failed:** none.

**Not yet met:**
- **macOS and Windows lifecycle (G1-7):** not run.
- **Stale-coordinator rejection:** deferred to Gate 4.

### 8.1 Conditions to close before real user data

1. **G1-2:** proof 5 (persistence) on the iPad and iPhone after 2 to 3 days without use and after a restart. Only real time proves this.
2. **G1-8:** proof 6 (run recovery) with the screen locked for about 5 minutes, and with absences of several minutes.
3. **G1-11:** the backup-encryption page on the iPad (passkey signing with Face ID, saving the file, timing for 20 MB), then a security review of the design.

The restart check (part of 1) and condition 2 can be done today.

### 8.2 Handed to later gates

4. **G1-7:** desktop lifecycle on a real Mac and PC (OQ-T2), before any desktop app ships.
5. **Gate 4:**
   - stale-coordinator rejection (G1-5);
   - moving an active run (D-069, staged; not a first-release promise);
   - a macOS rerun of G1-13 part 4.
6. **Designs still Open:**
   - desktop and server key storage (EX-16 review);
   - OQ-4 and OQ-6 retry values and outcome rules, before Phase 4;
   - the scheduler design and its numbers;
   - backup destinations, schedule and retention;
   - sync (not in the first release).

## 9. Deviations from the approved architecture

None. Two things the proofs showed need recording in the specs when their designs are reviewed:
- an uncertain email always needs the user;
- connector actions will need to declare whether they can be looked up and deduplicated (G1-13 takeover F3).

## 10. Recommended next step

1. **The owner reviews this report** and approves Gate 1 as a **Conditional Pass** with the conditions in §8.1, or asks for changes.
2. **The owner runs the device checks:**
   - today: the restart check and the 5-minute screen-locked test;
   - in 2 to 3 days: the reopen check;
   - when convenient: the backup-encryption page on the iPad.
3. **Gate 2 planning:** after approval, plan Gate 2, a reliable single-runtime engine. This needs the owner's approval to start (engineering rules §3), and its first step is to decide OQ-4 and OQ-6.
4. **The PWA moves to `nexus-conductor.github.io`** before any real data (D-050).
