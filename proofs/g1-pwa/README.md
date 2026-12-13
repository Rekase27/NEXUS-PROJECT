# Gate 1 proofs G1-2 (iPad storage, DB-P2) and G1-8 (iPad app lifecycle)

**Proof code only.** It isn't shipped and isn't product code (D-052). Synthetic data only, so it may run on the shared `rekase27.github.io` origin before NEXUS moves to its own (D-050).

- `index.html`: the test page. It is a standalone file with no dependencies and no outside requests, in the same style as `proofs/platform/` (D-036).
- `auto.mjs`: the automated run in Chromium, using the Playwright already installed on the machine. Nothing is added to this folder.

## How the product owner runs it on the iPad and iPhone

1. Open the page from GitHub Pages in Safari, at the `proofs/g1-pwa/` path of the repository's Pages site, the same way as the earlier `proofs/platform/` page.
2. Share → **Add to Home Screen**, then open **NEXUS G1** from the Home Screen. Only runs from the home-screen app count (D-036).
3. Tap **Request persistent storage** (proof 5).
4. Run proofs 1 to 4 and 6, following the steps on the page. Repeat proofs 1, 2 and 6 a few times; for proof 6, try leaving the app for under 10 seconds, for a minute, locking the screen, and force-quitting.
5. **Copy report** and paste it back to Claude.
6. Open the app again after a few days and after a device restart: proof 5 shows whether the data is still there.

## What each proof checks

| # | Proof | Pass condition |
|---|---|---|
| 1 | Force-quit during writes | Every batch confirmed before the quit is there afterwards; no batch is partial |
| 2 | Reload during writes | Same, after a reload at a random moment |
| 3 | Aborted and failed saves | A cancelled transaction and one that fails on a duplicate leave none of their records |
| 4 | Storage full | Refusal is reported as `QuotaExceededError`; earlier data is intact; the test data is then deleted |
| 5 | Persistence and eviction | Persistent-storage result; a dated marker shows whether data was removed over days |
| 6 | Run recovery (G1-8) | Each of 20 steps is saved as started and then done. After leaving, reloading or force-quitting, the saved progress is consistent: done steps form an unbroken sequence, and at most one step is started but not done (in the product, that step would need checking before it repeats). Resume completes the run. The report shows whether any step completed while the app was hidden. |

**Acknowledgements are kept in IndexedDB,** each in its own transaction after the data's transaction completes. A copy also goes to localStorage, but only to measure whether localStorage survives the same event.

## Evidence record (testing standards §2): automated part

| Field | Value |
|---|---|
| Proofs | G1-2 (DB-P2) and G1-8, automated subset |
| Approved by | Product owner, 12 December 2026 (D-052) |
| Date run | 12 December 2026 |
| Environment | Headless Chromium 158.0.8127.88 through Playwright 1.63.0; Node 22.23.5; Linux x64 cloud container |
| How to repeat | `node proofs/g1-pwa/auto.mjs 10` |
| Raw results | `evidence-chromium-linux.json` |

| Check | Result |
|---|---|
| Aborted and failed transactions leave nothing | Pass |
| Reload at a random moment during writes, 10 rounds, about 2,900 confirmed batches | Pass: none missing, none partial |
| Browser process killed (SIGKILL) during writes, 10 rounds, about 2,800 confirmed batches | Pass: none missing, none partial. The harness also recorded acknowledgements outside the browser; the page never recorded fewer. |
| Storage full | Pass: `QuotaExceededError` after about 820 to 1,010 MB, and earlier data intact. The attempt to lower the quota to 40 MB through DevTools had no effect, so the real headless quota was hit. |
| Run recovery after a reload mid-run, 5 rounds | Pass: progress consistent, resume completed |
| Run recovery after the browser process is killed mid-run, 5 rounds | Pass: the run showed as interrupted on reopen, progress consistent, resume completed |

**Classification:** Chromium on Linux: Pass. **G1-2 and G1-8 overall: not yet classifiable.** They need the home-screen app on the owner's iPad and iPhone (Safari/WebKit); the iPhone and iPad records are below. Chromium is not Safari, and the iPad's suspension, eviction and quota behaviour can't be reproduced here.

## Evidence record (testing standards §2): iPhone

| Field | Value |
|---|---|
| Proofs | G1-2 (DB-P2) and G1-8 |
| Date | 13 December 2026, 04:50 to 05:45 UTC |
| Run by | Product owner, home-screen app |
| Device | iPhone, iOS 18.7, Safari 27.2 |
| Storage | Persistent storage granted. Strict durability supported. 18 MB used of a reported 39,322 MB. |
| Evidence | The owner's Copy report, condensed by the owner's assistant. The full report wasn't kept in the repository because of its length. |

| Proof | Runs | Result | Detail |
|---|---|---|---|
| 1 Force-quit during writes | 5 | **Pass** | Confirmed and found: 725/725, 690/690, 379/379, 226/227, 169/169. One batch was committed but its confirmation was lost in the quit; that is allowed. No batch missing or partial. |
| 2 Reload during writes | 8 | **Pass** | Confirmed and found: 198/199, 83/84, 166/166, 118/119, 116/117, 115/115, 79/80, 82/83. No batch missing or partial. |
| 3 Aborted and failed saves | 5 | **Pass** | Abort and `ConstraintError` both left nothing behind. |
| 4 Storage full | 1 + 13 | **Fail** on the error name; data safe | With no limit: refused after 1,643 MB and 41 s with **`UnknownError`, not `QuotaExceededError`**; earlier data intact. The reported quota stayed 39,322 MB, so the estimate didn't predict the refusal. The 13 runs with 50, 250 and 1,000 MB limits weren't refused, and data stayed intact. |
| 5 Persistence and eviction | 1 | **Pass so far** | Request granted; persisted. Eviction needs another look after some days and after a restart. |
| 6 Run recovery (G1-8) | 3 | **Pass** | Reopened with 10 and with 5 steps done and the next step interrupted. Progress was consistent both times, and resume finished all 20 steps. One hidden period of 3 s, with 0 steps completed while hidden. **Third run (05:51 UTC), leaving the app three times, longest 55 s:** the app resumed from memory each time and was never restarted; 8 of the 20 steps completed while it was hidden; all 20 finished with no recovery needed. |

**localStorage on the iPhone** was kept in every force-quit and reload, at most one batch behind. That differs from Chromium, where a process kill lost it in all 10 runs. The rule below still stands: it has to hold on every platform.

**Classification, iPhone: Conditional Pass.**
- IndexedDB kept every confirmed write through force-quits and reloads, and run recovery was consistent.
- **Condition:** Safari reported storage full as `UnknownError`, not `QuotaExceededError`, and its quota estimate didn't predict the refusal. The PWA must treat a failed write with `UnknownError` as possibly storage-full: stop consequential work, keep the records needed to reconcile, and tell the user (EX-15). It can't rely on the error name or on the reported quota.
- **Still needed:**
  - the iPad run;
  - proof 5 after a few days and after a restart;
  - proof 6 with a screen lock and absences longer than a minute. The 55 s run shows iOS can keep the app running for a short time in the background, but the product can't count on it: the iOS background limits stay as the platform constraints describe them.

## Evidence record (testing standards §2): iPad

| Field | Value |
|---|---|
| Proofs | G1-2 (DB-P2) and G1-8 |
| Date | 13 December 2026, 07:32 to 07:35 UTC |
| Run by | Product owner, home-screen app |
| Device | iPad, iPadOS. It reports itself as desktop Safari: Safari 27.2, WebKit 605.1.15. |
| Storage | Persistent storage granted. Strict durability supported. 19 MB used of a reported 39,322 MB. |
| Evidence | The owner's Copy report, pasted in full into the session. |

| Proof | Runs | Result | Detail |
|---|---|---|---|
| 1 Force-quit during writes | 4 | **Pass** | Confirmed and found: 2,311/2,311, 277/277, 137/137, 52/52. No batch missing or partial. |
| 2 Reload during writes | 3 | **Pass** | Confirmed and found: 462/462, 93/94, 37/37. One batch was committed but its confirmation was lost in the reload; that is allowed. |
| 3 Aborted and failed saves | 4 | **Pass** | Abort and `ConstraintError` both left nothing behind. |
| 4 Storage full | 4 | **Pass with limits only** | Limits of 1,000 MB and 50 MB (three times): not refused, earlier data intact. The no-limit run that showed `UnknownError` on the iPhone wasn't run on the iPad. |
| 5 Persistence and eviction | 2 | **Pass so far** | Request granted; persisted. Needs another look after some days and after a restart. |
| 6 Run recovery (G1-8) | 2 | **Pass** | First run: the app was left for 10 s and resumed from memory; 3 steps completed while hidden. Second run: the app was reopened twice, first with 14 steps done and step 14 interrupted, then with 18 done and step 18 interrupted. Progress was consistent both times, and all 20 steps finished. |

localStorage was kept in every force-quit and reload, at most four batches behind IndexedDB. That matches the iPhone and differs from Chromium.

**Classification, iPad: Pass** for proofs 1, 2, 3, 5 so far, and 6. Storage full was tested only with limits.

**G1-2 and G1-8 overall: Conditional Pass** (testing standards §2). IndexedDB with strict durability kept every confirmed write through 9 force-quits and 11 reloads on the two devices. Run recovery after reopening was consistent every time.
- **Condition:** on the iPhone, Safari reports storage full as `UnknownError`, and its quota estimate doesn't predict the refusal (database spec §6.1, Proposed rule).
- **Still outstanding:**
  - proof 5 after some days and after a restart;
  - proof 6 with the screen locked and with absences of several minutes;
  - power loss, which can't be tested by hand. The force-quit is the nearest available test.

## Finding (Proposed rule)

**localStorage is not durable across a crash.** In all 10 browser kills, the localStorage copy of the acknowledgement was lost, while IndexedDB kept every confirmed batch. The first version of this page kept its acknowledgements in localStorage and so couldn't verify anything after a kill. Proposed for the database spec: **the PWA must never keep execution state, acknowledgements or anything needed for recovery in localStorage;** IndexedDB only (database spec §6.1).

## Limitations

1. Chromium, not WebKit or Safari. Playwright's WebKit isn't installed on this machine.
2. Headless, so the tests don't cover tab suspension, timer throttling or back-forward-cache behaviour; the device runs cover those.
3. A browser process kill is close to a force-quit, but not identical to how iOS ends an app.
