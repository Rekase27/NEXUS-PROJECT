# NEXUS Gate 3a Phase 5 Report: data, settings and first use

**Status:** Built 23 December 2026 (D-093), under the approved plan (D-085). Seven behaviours are flagged for the owner's review (§3). Published as version 0.5.0 on 23 December 2026 with the owner's approval (D-094).
**Plan:** [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) §3, Phase 5. The whole gate is reviewed in [`NEXUS-GATE-3A-COMPLETION-REPORT.md`](NEXUS-GATE-3A-COMPLETION-REPORT.md).

The app now guides a first use, shows what matters on Home, and lets the user copy, bring back and delete their data.

## 1. Acceptance

| Criterion | Result | Evidence |
| --- | --- | --- |
| Every item in testing standards §8.1 passes on the owner's iPad and iPhone | **Open** | Browser tests cover what they can. The device steps need version 0.5.0 on the devices: completion report §3 |
| The Gate 3a completion report is written | **Draft** | It can only be finished with the device results |

## 2. What was built

- **First use:** a short guide on Home (install, make a workflow, run it) until the first run. The sample needs no account.
- **Home as the dashboard:** what needs attention, the last three runs, and how the device keeps the data and how much space is used.
- **Warnings:** opened in a browser tab, where data is separate from the installed app; and storage permission refused, with a button to ask again.
- **Export** (Settings, Home): one `.nexus.json` file in the approved format (D-073) that the user saves where they like. It says what is in it, what stays behind and that it isn't encrypted.
- **Import with review:** what is in the file, and what each new workflow would contact, send or save, before anything is stored. All of it comes in, or none. An imported workflow asks before its first run (security spec §10.3).
- **Imported runs** are listed and can be read, never continued.
- **Keeping:** how long runs and diagnostic records are kept. Forever unless the user says otherwise. Shortening it says how many runs would go and offers an export first.
- **Deleting one run**, with the files it still held.
- **Running out of space** (D-073): no new run starts, nothing is deleted, and the user is asked to export and make room.
- **The export reminder** (plan §4.2): after the first saved workflow, then when a saved version has gone 7 days without being exported.
- No new packages, and no change to the stored data's format.

**Changed in shared code:** the data rules gained the export status and reminder, an export without runs, a preview of what a time limit would delete, and deletion of imported runs. The worker's store supports the same.

## 3. For the owner's review

| Behaviour | Taken |
| --- | --- |
| What an export holds | Saved versions and runs. Changes not yet in a saved version, files made by runs, settings and the audit history stay behind; the first is said by name |
| Runs in an export | Included, unless the user unticks it. They can hold what services answered |
| "Not now" on the reminder | It comes back after 7 days |
| What counts as unexported | Saved workflow versions made here. New runs alone don't cause a reminder |
| The same version, but different, in an import | What is on the device stays; the other is left out and counted |
| Choices for keeping runs | Until deleted, a year, 90, 30 or 7 days. Old runs go when it is chosen, and each time NEXUS opens |
| The age of an imported run | Counted from its import, so that a copy just brought back isn't deleted at once |

## 4. Found while building

- **Exporting from the reminder closed its own window.** The reminder disappeared the moment the export was recorded, and the confirmation with it. Fixed, with a check.
- Imported runs couldn't be deleted at all, and a time limit passed them by. Both now work.
- An imported run whose name isn’t text would have stopped the list of runs from being drawn. Such a run is now shown as unreadable. Any page that can't be drawn now says so, with the rest of the app still working.
- A status label didn't fit the smallest iPhone with text at twice the size. Fixed.

## 5. Limits and risks

- **Not tried on a real iPad or iPhone.** Saving the export to Files or iCloud Drive, and choosing it again, are the parts most likely to differ.
- **NEXUS can't see whether the export was really saved.** It records the export when the file is handed over, and says to check.
- **An export isn't encrypted.** Encrypted backup waits for its security review (D-071, condition 3). So does real user data.
- **A checksum shows damage, not who made a file.** The review and the question before the first run are the protection.
- **An export is limited to 50 MB,** as an import is. Above that, the app says to leave runs out.
- **Deleting reaches this app's own records only,** not saved files, earlier exports or device backups. The app says so.

## 6. Tests

- `pnpm run check`: 513 tests in 29 files, 7 of them new.
- `pnpm run test:pwa`: 68 checks in Chromium and 67 in WebKit, 13 of them new. The new pages are checked for contrast, touch targets and width, also with text at twice the size on two iPhone sizes.
- **Nine deliberate breakages.** Six were caught at once. Three got through: deleting the new run instead of the old one, naming the wrong workflow as unsaved, and not checking an imported run. The tests for those were strengthened, and then caught them.
