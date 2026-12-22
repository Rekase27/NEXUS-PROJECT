# NEXUS Gate 3a Phase 2 Report: the browser runtime

**Status:** Built 22 December 2026 (D-087), under the approved plan (D-085). Two behaviours were taken from the plan's recommendations and are flagged for the owner's review (§3).
**Plan:** [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) §3, Phase 2.

The app can now store, run and recover workflows with the same engine as the worker. Its screens can't make or start one yet; that is Phases 3 and 4.

## 1. Acceptance

| Criterion | Result | Evidence |
| --- | --- | --- |
| The storage suite and all 45 interruption cases pass on IndexedDB in Chromium and WebKit | **Met** in both engines | `test:pwa`, "the store suite and all interruption cases on IndexedDB" |
| Two windows on one store: one owner, the other can't write | **Met** in both engines | Two real windows: the second opens read-only, its write is refused, and it takes over when the first closes. Separately, a window whose ownership is taken in the middle of a run sends nothing |
| A request that fails after it may have been sent is uncertain, and never sent twice | **Met** in both engines | The connection is cut after the POST arrives, and the app is closed in the middle of a POST. The service counts one POST each time |
| An interrupted upgrade loses nothing | **Met** in both engines | An upgrade that deletes data and then fails: the old data is all there afterwards. The browser undoes the whole step |
| The worker's tests still pass | **Met** | No worker test was changed |

## 2. What was built

- **`packages/data`**: the settings, retention, deletion, audit, export and import rules, moved out of the worker. The worker and the app now run the same code. SQLite answers at once and IndexedDB later; each rule is written once and works with both.
- **The IndexedDB store** (`@nexus/storage/browser`). A write counts as saved only when its transaction is complete, with strict durability. Every write checks the owner generation in the same transaction, and refused writes are recorded (D-056).
- **The one-owner guard**: a Web Lock per database, held while the window lives, with the generation behind it.
- **The network adapter**: https only, without the user's cookies or sign-ins, with a 10 MiB limit on answers. A browser doesn't say why a request failed, so after sending, a failure always counts as "may have arrived".
- **Save File**: the file is kept in the store until the user saves it with a tap, so closing the app doesn't lose it. Deleting the run deletes the waiting file.
- **Recovery when the app reopens**: interrupted runs are found and wait for the user's approval. Home says so.
- **Home** shows whether this window can save, and whether the browser promised to keep the data when space runs low.
- **Device check**, in Settings: runs the storage, interruption, ownership and upgrade tests on the owner's own device, with made-up data in separate databases, and makes a report to copy. It sends nothing. It leaves one small record to show, days later, whether the device kept it.
- **The content policy** now lets the app connect to any `https:` address, as security spec §10.2 says. Scripts still come only from the app.

## 3. For the owner's review

| Behaviour (execution spec §9.2, Open until now) | Taken |
| --- | --- |
| A second window | Opens read-only and says why. It takes over only when the first window closes or lets go, never by force |
| Leaving the app during a run | The step under way may finish; the next one waits. On return, the run is paused and can be continued. The app never promises to run in the background |
| When the browser puts the window away or closes its store | The window lets go at once and opens again on return |

ASSUMPTIONS in the build: the lock is named after the database, and taking it is retried for half a second, because a reloaded page can take a moment to let go.

## 4. Found while building

- **Chromium no longer tells an app how much space is left.** With a 300 kB limit set, it still reported 10 GB free. Safari's figure was already known to be wrong (plan F4). So on a browser the "nearly full" warning (D-073) can't be relied on, and the 64 MiB reserve can't be promised. What works: when a real write fails for lack of space, NEXUS says so, keeps everything already saved, and starts no new run until a larger test write succeeds.
- The first version of that rule cleared "full" after any small write. The test found it before release.

## 5. Tests

- `pnpm run check`: 474 tests in 26 files, 6 of them new.
- `pnpm run test:pwa`: 22 checks in Chromium and 21 in WebKit, 13 of them new. Only Chromium lets a test set a storage limit.
- **Nine deliberate breakages, all caught:** no ownership check on writes; every window an owner; a failed POST reported as never sent; no pause on leaving; "full" ignored; a failed upgrade kept; a deleted run's file left behind; no limit on answers; wrong record numbering. Two checks had to be sharpened first: one breakage crashed the checker, and one was hidden by the engine's own size limit.

CI on this change (pull request #78): Linux and Windows on Node 24 and 22 passed. On the built app, 22 of 22 checks passed in Chromium and 21 of 21 in WebKit.

## 6. Limits and risks

- **WebKit in CI is not Safari on an iPhone.** The device check exists for that, and needs the app to be published.
- **Not testable here:** a power cut. Strict durability is asked for, but the check can only prove that a write waits for the browser's "complete".
- **iOS can still clear the app's data** (D-071's conditions). No real user data until they are met.
- A browser hides the address behind a name, so the app can't refuse private addresses the way the worker does (plan F3). The browser's own rules apply.
- A service must allow requests from web apps (CORS), or the HTTP Request step can't reach it from the app.
- The app now contains the test suites for the device check. They load only when Settings opens.

## 7. Publishing

Version 0.2.0 was published on 22 December 2026 with the owner's approval (D-087, D-088), at `https://nexus-conductor.github.io/Nexus-app/`. Every live file matches a separate build of the same commit. The owner's device checks passed on 22 December 2026, all five on each device: an iPad (Safari 27.2) and an iPhone (Safari 27.3), both from the Home Screen, both with the promise to keep the data. The iPad's report names the device "Macintosh", as iPads do; that it was the iPad is an ASSUMPTION. Still open: the same check days later and after a restart, opening in Airplane Mode, and VoiceOver. Later publishes each need their own approval.
