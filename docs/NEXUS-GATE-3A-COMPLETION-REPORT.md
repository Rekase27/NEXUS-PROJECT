# NEXUS Gate 3a Completion Report: the iPad and iPhone app

**Status:** **Draft, 24 December 2026. No result is recommended yet:** the device checks in §3 are open, and they are the gate's acceptance.
**Format:** engineering rules §11.
**Plan:** [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) (D-085).
**Phase reports:** [1](NEXUS-GATE-3A-PHASE-1-REPORT.md), [2](NEXUS-GATE-3A-PHASE-2-REPORT.md), [3](NEXUS-GATE-3A-PHASE-3-REPORT.md), [4](NEXUS-GATE-3A-PHASE-4-REPORT.md), [5](NEXUS-GATE-3A-PHASE-5-REPORT.md).

## 1. Where the gate stands

| Phase | Built | Published |
| --- | --- | --- |
| 1. App foundation | D-086 | with 0.2.0 |
| 2. Browser runtime | D-087 | 0.2.0 (D-088) |
| 3. Building workflows | D-089 | 0.3.0 (D-090) |
| 4. Running and history | D-091 | 0.4.0 (D-092) |
| 5. Data, settings and first use | D-093 | 0.5.0 (D-094) |

## 2. What is needed to finish

1. The steps in §3 on the owner's iPad and iPhone.
2. D-071's three conditions, before any real user data: kept data after 2 to 3 days and a restart; recovery after about 5 minutes with the screen locked; and the backup-encryption run with its review. For the second, the iPad's evidence is in item 6 below; the iPhone's is Open.

## 3. Testing standards §8.1, item by item

"In browsers" means automated checks in Chromium, and in WebKit in CI. WebKit isn't Safari on an iPad, so it doesn't replace the device. Device results come from the owner's screenshots and messages. The update from 0.4.0 to 0.5.0 on the iPad kept its workflows (the owner's report, 23 December).

| Item | In browsers | iPad | iPhone |
| --- | --- | --- | --- |
| 1. Install; storage granted or denied is shown | Both messages: passes | Installed, and its device check passed (22 December, 0.2.0). The storage message: Open | As iPad |
| 2. A Safari tab warns about separate storage | Passes | Open | Open |
| 3. Create, edit and save with all five steps | Passes | Open | Open |
| 4. Run it; see result and history | Passes | Passes: a three-step workflow finished, and its result and the list of runs were shown (24 December, 0.5.0) | Open |
| 5. A host that blocks browser requests is explained | Passes | Open | Open |
| 6. Leave during a run and come back | Passes | Pauses and continues: started 9:25, and at 9:34 it was paused before the second request, with the first kept. After approval only the second request ran (24 December, 0.5.0). That this run then finished: to be confirmed | Open |
| 7. Force-quit during a run | Passes | Passes: shown as interrupted, and finished after approval (24 December, 0.5.0). The notice on Home: Open | Open |
| 8. Save File, save to Files, open it | Passes up to the download | Open | Open |
| 9. No browser storage holds a secret | Passes, by names of fields. No step accepts credentials (D-049) | Can't be seen on the device | Can't be seen on the device |
| 10. Export, delete, import | Passes | Passes: the export was read back undamaged (screenshot), and a deleted workflow came back by import (the owner's report) (23 to 24 December, 0.5.0) | Open |
| 11. External keyboard | Passes | Open | Open |
| 12. Restart the device | Can't be tested | Open | Open |

## 4. For the owner's review

The behaviours taken in each phase are listed in the phase reports, §3: four in Phase 3, five in Phase 4 and seven in Phase 5, and D-087 item 2 for Phase 2.

## 5. Known limits

- Runs only while NEXUS is open. A user-owned computer or server removes that (Gate 3b).
- Many services refuse requests from browser apps.
- Exports aren't encrypted, and there is no sync.
- VoiceOver hasn't been tried on a device.
- Speed with thousands of runs wasn't measured.
