# NEXUS Gate 3a Phase 4 Report: running and history

**Status:** Built 23 December 2026 (D-091), under the approved plan (D-085). Five behaviours are flagged for the owner's review (§3). Published as version 0.4.0 on 23 December 2026 with the owner's approval (D-092).
**Plan:** [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) §3, Phase 4.

The app can now run a saved workflow, show how it goes, keep every run, and continue one that was interrupted.

## 1. Acceptance

| Criterion | Result | Evidence |
| --- | --- | --- |
| All five nodes run end to end in the app | **Met in browser tests. Open on the real devices** | `test:pwa`, "all five steps built, run and read": by touch at three sizes and by keyboard at one, from an empty app to the saved file |
| Leaving, reloading and force-quitting during a run each lead to a truthful result | **Met in browser tests. Open on the real devices** | Leaving pauses before the next step. After a reload or a closed app, the run says it was interrupted, and nothing runs until the user approves |
| An uncertain POST asks the user, and approving a changed plan is refused | **Met** | The connection is cut after the POST. "It happened" never sends it again; "It didn't happen" sends it once more, after a warning and approval. A plan changed behind the page is refused and nothing runs |
| Content from a server is only ever shown as text | **Met** | An answer holding an image, a script and a false "Continue the run" link is shown as plain characters |

## 2. What was built

- **Run**, in the editor and on a run's page. Only a saved version runs. One press makes one run (D-075, OQ-9), and one run goes at a time (execution spec §4).
- **The review before a first run** (connector spec §11): the hosts, what is sent, and the files. It returns when a later version does something the user hasn't agreed to, and marks what is new. The agreement is in the audit log.
- **The run page**: progress as steps or as a diagram, with one selection for both. Each step shows its result, time, input, output and error.
- **Executions**: every run, with those waiting for the user first. Home says when a run is waiting.
- **Recovery in plain words**: what is done, what starts over, what comes next, and what can't be known.
- **Cancelling** a run that is going, waiting to start or paused.
- **Files** a run made can be saved from its page.
- No new packages, and no change to the stored data's format.

**Changed in shared code:** the engine can cancel a paused run. The approved transitions (execution spec §6.3) already allow it; the engine didn't offer it. The data rules gained the review and its memory.

## 3. For the owner's review

| Behaviour | Taken |
| --- | --- |
| When the review returns | Only for a new host, sending somewhere new, or a new permission. Agreement is per workflow, and lasts |
| Two runs at once | Refused, with a message to wait. Nothing is queued |
| "It happened" | The user may add the status and answer they know of, because later steps may need them. Left alone, it is status 200 with an empty answer |
| Declining to continue | "Don't continue" closes the run as cancelled. It can't be continued later |
| Interrupted runs | NEXUS checks a run only after a tap on "Check the run", and continues only after a second tap that approves the plan |

## 4. Found while building

- A message about a wrong status appeared twice. Fixed.
- Two starts at the same moment could each have stored a run. The place is now taken at once, and a test covers it.
- After closing a step's settings, the focus came back one frame late. A quick Tab and Enter could then press the wrong thing. It showed as one failed keyboard check in CI's WebKit, and was reproduced in Chromium by varying the delay. The focus now returns at once, with a check. This was in version 0.3.0 too.
- **After publishing 0.4.0:** on a reload, WebKit cuts a request before the page is gone, and the app sometimes recorded that as the step failing. Nothing was lost or sent twice, but the service was blamed for it. A request cut while the page is leaving now waits, so the run is found as interrupted. This isn't in the published 0.4.0; it is in 0.5.0 (D-094).

## 5. Limits and risks

- **Not tried on a real iPad or iPhone**, nor with VoiceOver. WebKit in CI is not Safari on an iPhone.
- **The service worker in WebKit.** The run checks have it turned off there, because the test tool can't play an outside service on a page it controls. Chromium runs them with it on. The worker leaves requests to other sites alone. A run on a real iPad or iPhone will show it.
- **D-071's lock-screen check** (recovery after about 5 minutes) can now be done on the devices.
- **Runs only while NEXUS is open.** A step under way when the user leaves may finish; the next one waits.
- **Input:** a run uses the starting values saved in the workflow. They can't be changed for a single run.
- **Long values** show their first 20,000 characters. The whole value stays stored.
- **Deleting runs, how long they are kept, and export** come with Phase 5. Imported history isn't shown yet.
- The list reads every unfinished run and, once per opening, every finished one. With thousands of runs it may become slow; this wasn't measured.

## 6. Tests

- `pnpm run check`: 506 tests in 28 files, 10 of them new.
- `pnpm run test:pwa`: 55 checks in Chromium and 54 in WebKit, 18 of them new. The new pages are checked for contrast, touch targets and width, also with text at twice the size.
- **Nine deliberate breakages.** Eight were caught: no review; a stale plan accepted; "It happened" sent again; a failed write forgotten; no pause on leaving; server text shown as a page; new permissions not asked about; a second window that can act. The ninth, removing the guard against a double tap, wasn't noticed, because a second guard stood behind it. Looking into it found the fault in §4.
