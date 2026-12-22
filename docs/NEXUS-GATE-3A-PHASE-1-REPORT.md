# NEXUS Gate 3a Phase 1 Report: app foundation

**Status:** Built 22 December 2026 (D-086), under the approved plan (D-085). **One acceptance item is open:** installing and opening offline on the owner's iPad and iPhone, which needs the app to be published first.
**Plan:** [`NEXUS-GATE-3A-PLAN.md`](NEXUS-GATE-3A-PLAN.md) §3, Phase 1.

## 1. Acceptance

| Criterion | Result | Evidence |
| --- | --- | --- |
| Installs and opens offline on the iPad and iPhone | **Open** | The offline part passes in desktop browser engines with the server really stopped. Only the owner's devices can confirm installing |
| Every text and control colour meets WCAG AA in both themes, checked by a test | **Met** | `apps/pwa/test/tokens.test.ts` checks every token pair. `apps/pwa/scripts/check.mjs` measures the text on every area and component as drawn |
| Main navigation works by touch and by keyboard | **Met in browser engines** | Tab, Enter, Option 1 to 6, Escape and focus return; every control is at least 44 by 44 points |
| A boundary violation fails CI | **Met** | `tests/boundaries.test.ts`: Node code, the SQLite store and the worker are refused in the app, and the app in the packages |
| The app stores no user data | **Met** | The check finds no database, cookie or session storage; only the theme choice is kept |

## 2. What was built

- **`apps/pwa`**, with React and Vite and no other new library in the app.
- **Design tokens** from Quiet Precision, for light and dark. Surfaces, main text, borders and the indigo accent are the Handover's values.
- **Shared components:** buttons, fields, checkbox, switch, segmented control, panel, rows, dialog and phone sheet, status, the five D-045 labels, notices, empty and loading states. Tabs, menus, tooltips, drawers and node cards come with the phase that first uses them.
- **The shell:** tabs along the bottom on iPhone; a slim rail on iPad; a sidebar that collapses on the largest iPad. The areas are Home, Workspace, Executions, AI, Integrations and Settings. Unbuilt areas say "Planned".
- **Offline:** the app's own files are kept on the device. A new version waits until every NEXUS window is closed, so an update can't cut off a run.
- **The content policy** in the page. No script, style or connection from another site.

## 3. Choices made while building

| Choice | Why |
| --- | --- |
| Shades for text differ from the Handover: secondary, success, warning and error in light; accent and error in dark. A darker red is used for delete buttons, and a new colour for control edges | The Handover asked for validation. The proposed values gave 2.2 to 4.9 to 1; text needs 4.5. The hues are kept |
| `connect-src` is `'self'`, stricter than security spec §10.2's `https:` | Nothing connects anywhere yet. Phase 2 opens it for the HTTP Request node |
| On a phone, AI and Integrations are under "More" | Six tabs don't fit; both areas are unbuilt |
| Option 1 to 6 opens an area | Safari skips links when Tab is pressed, unless a setting is changed |
| The theme choice is in `localStorage` | It must be known before the first paint. It is a display preference; lint refuses `localStorage` anywhere else in the app |
| Lint refuses showing content as HTML or running text as code | Security spec §10.2, enforced from the start |

## 4. Tests

- `pnpm run check`: 468 tests in 25 files, 12 of them new.
- `pnpm run test:pwa`: nine checks per browser engine, on the built app. Five screen sizes, two themes, every area and every component; text at twice the size; keyboard; the phone sheet; offline and update; storage; the content policy; no console errors. The CI `browsers` job runs it in Chromium and WebKit.
- **Deliberate breakages, all caught:** an update that doesn't wait; a loosened content policy; links the keyboard can't reach; the Handover's original grey text; data written to session storage; a file missing from the offline list.
- **Found by CI:** its default font is wider than the one used while building, and cut off three navigation labels. The labels got more room, and every area is now also checked with a wide font, because the app uses each device's own font.

CI on this change (pull request #77): Linux and Windows on Node 24 and 22 passed, and all nine app checks passed in Chromium 153 and WebKit 26.6.

## 5. Limits

- **WebKit in CI is not Safari on an iPhone.** Installing, safe areas, VoiceOver and Safari's own behaviour need the owner's devices.
- The policy can't stop another site from showing NEXUS in a frame, because Pages can't send that header (C-503).
- Clearing Safari's website data removes the offline copy.
- The screens show no real workflow yet; the five steps in Workspace are a labelled example.

## 6. Publishing (not done)

Under D-085, the app gets a small publishing repository in the owner's organization, and each publish needs the owner's approval.

**Checked in this phase:** GitHub's documentation says that commits pushed by a workflow using `GITHUB_TOKEN` don't start a Pages build. So the workflow there can't build into a branch and push it. It will use GitHub's own Pages deployment instead (Pages source "GitHub Actions"), started by hand with the exact commit to publish. It needs no key to this repository, which is public.

**Needed from the owner:** the repository, this session's access to it, the Pages setting, and approval of the first publish.
