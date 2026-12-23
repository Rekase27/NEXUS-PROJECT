# NEXUS Gate 3a Phase 3 Report: building workflows

**Status:** Built 22 December 2026 (D-089), under the approved plan (D-085). Four behaviours are flagged for the owner's review (§3). Published as version 0.3.0 on 23 December 2026 with the owner's approval (D-090).
**Plan:** [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) §3, Phase 3.

The app can now build, change and save workflows. It can't run one from its screens yet; that is Phase 4.

## 1. Acceptance

| Criterion | Result | Evidence |
| --- | --- | --- |
| A workflow with all five nodes is built from nothing on the iPad and the iPhone, by touch alone and by keyboard alone | **Met in browser tests** at both sizes. **Open on the real devices** until the owner has tried it there | `test:pwa`, "five kinds of step from nothing": touch at three sizes, keyboard at two |
| What the editor saves is exactly what the engine validates and runs | **Met** | The saved document is taken from the app's database and run on the engine unchanged. The sample runs both of its branches. 2,000 random edits always leave a tree the validator accepts |
| A workflow the app can't run says why before it is run | **Met** | An `http://` address is reported beside the field and above the steps |
| Closing the app mid-edit loses at most the last change | **Met at typing speed** (§5) | The page is closed while typing at 25 characters a second; at most the last character is missing |

## 2. What was built

- **The workflow list**: create, rename, duplicate, delete, and the state of each workflow.
- **The Simple Builder**: steps in a list with their branches, a plus between them, and a read-only diagram. On a wide screen the settings open beside the steps, otherwise as a sheet.
- **The step library**: search, and the Handover's categories.
- **The inspector**: Overview, Configuration, Input mapping, Output, Permissions, and Advanced (closed). The same for every kind of step.
- **Values from earlier steps** are picked, and shown as "Start › spent" instead of a template. Only steps that surely ran before are offered.
- **What is still to do** is said in plain words, beside the field and in one list. The rules are the engine's own validator.
- **Undo and redo**, up to 100 changes, with typing in one field counted as one.
- **The sample**: checks what was spent against a budget and saves a note. No account, no internet.
- **Drafts** in the app's database: upgrade step 2. Data from version 0.2.0 is kept.
- No new packages.

## 3. For the owner's review

| Behaviour | Taken |
| --- | --- |
| Drafts and versions | Every change is kept at once as a draft, finished or not. **Save version** makes the next numbered version, only when nothing is left to finish. Only a saved version can run |
| Deleting a step | The one path after it moves up. Other branches go with it, after a question that names them. Undo brings all back |
| Deleting a workflow | Deletes its draft and every version, after a question. It can't be undone |
| Changed in two windows | The stored one wins, and the app says that the last change here wasn't kept |

Every saved version is kept for now. How many to keep is still Open (W-6).

## 4. Found while building

- On an iPhone, choosing a value also closed the step's settings. Fixed.
- With the arrow keys, passing over "From an earlier step" opened the value picker. It now opens from its own button.
- With text at twice the size, the narrowest iPhone scrolled sideways, and the wide sidebar cut off two names. Fixed.

## 5. Limits and risks

- **Not tried on a real iPad or iPhone**, nor with VoiceOver. WebKit in CI is not Safari on an iPhone.
- **Keyboard in WebKit**: choosing from a list opens the system's own menu, which the test can't operate. The test reaches the list with the keyboard and then sets the choice directly.
- **Changes made within a few milliseconds of each other** are stored together, so a faster burst than typing could lose more than one.
- **No backup and no export yet** (Phase 5). The Workspace says so, and says not to rely on it for anything important (D-071's conditions).
- **From the Handover but not in this phase:** project collections in the step library, the canvas, and variables. An imported workflow's variables are kept and shown.
- A step's file type and what to do when a file exists aren't offered in the app, because the browser decides the second and the first follows from the kind of file.
- Two steps after one result ("at the same time") can be shown but not made here.

## 6. Tests

- `pnpm run check`: 496 tests in 27 files, 22 of them new.
- `pnpm run test:pwa`: 37 checks in Chromium and 36 in WebKit, 15 of them new. Every new screen is checked for contrast, touch targets and width at five sizes, in both themes, with a wide font and with text at twice the size.
- **Nine deliberate breakages, all caught:** a sheet closed by the picker; late saving; wrong version numbers; typing in a second window; a missing upgrade step; no device check; the picker opened by arrow keys; a failed save forgotten; the focus lost after deleting.

CI on this change (pull request #80): Linux and Windows on Node 24 and 22 passed. On the built app, 37 of 37 checks passed in Chromium and 36 of 36 in WebKit. The first CI run failed on Windows, because two files differed only in a capital letter; they were renamed.
