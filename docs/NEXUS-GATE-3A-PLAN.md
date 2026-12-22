# NEXUS Gate 3a Plan: the iPad and iPhone app (PWA)

**Status:** **Approved by the product owner, 22 December 2026 (D-085)**, with the four recommendations in §4.1. Drafted the same day (D-084). Later decisions (§4.2 on) stay open until their phase. Publishing needs its own approval each time. **Phase 1 is built** ([report](NEXUS-GATE-3A-PHASE-1-REPORT.md), D-086); its device check is open. **Phase 2 is built** ([report](NEXUS-GATE-3A-PHASE-2-REPORT.md), D-087).
**Purpose:** The "before" step of engineering rules §11 for Gate 3a. It covers:
- the starting point in the repository;
- the work in each of five phases;
- the decisions the owner must make, and when;
- the risks.

It expands implementation plan §6 (stage 3a) and replaces none of it.

**Labels:** **Approved**, **Proposed** and **Open** as in the specs (D-042). Anything this plan adds is Proposed until the owner approves it.

---

## 1. What Gate 3a delivers

An app the owner installs from Safari to the Home Screen. In it they can create a workflow, run it, see what happened and recover it safely, on the engine built in Gate 2.

**Gate 3a passes when** (Proposed):
- a workflow using all five nodes is created, run and inspected in the installed app on the owner's iPad and iPhone;
- the IndexedDB store passes the same conformance suite and interruption matrix as SQLite;
- every item in testing standards §8.1 passes on both devices;
- the app never claims something it can't do: background runs, durable storage that was refused, or a host that blocks browser requests;
- no secret is in any browser storage area (security spec §15 item 1).

**Not in Gate 3a:**
- **AI.** The AI Supervisor is its own track (implementation plan §9). PRD v0.3 requires an AI connection for *full* activation, so the app says that AI isn't available yet, and everything else works without it.
- **Scheduled or background runs.** A PWA can't do them (C-101).
- **Workflows that need a password or key** (D-049).
- **Other devices:** connecting to the worker, sync and pairing (Gate 4).
- **Encrypted backup,** which waits for its security review (D-071 condition 3).

## 2. Starting point (inspected 22 December 2026)

**Ready to reuse:**
- `schema`, `engine` and `nodes` already run in Chromium and WebKit with the same results as Node: 74 of 74 fixtures and 45 of 45 interruption cases (D-082).
- The storage contract and its conformance suite were written for any adapter.
- The export package has the same bytes in the browser and in Node.
- IndexedDB kept every confirmed write through 9 force-quits and 11 reloads on the owner's devices (G1-2).

**Missing:**
- `apps/pwa` doesn't exist. There is no user interface of any kind.
- There is no IndexedDB adapter, browser network adapter, download adapter or browser ownership guard.

**Findings that shape the work:**

| # | Finding | Consequence |
| --- | --- | --- |
| F1 | The data-lifecycle rules (retention, deletion, import review, audit) are in `apps/worker/src/data.ts`. That code calls SQLite directly and synchronously; IndexedDB is asynchronous. | Phase 2 moves the rules into a shared package behind an asynchronous contract, so both runtimes follow one set of rules. The worker's existing tests must still pass. |
| F2 | A browser hides why a request failed. A blocked host, a lost connection and an unreachable server look the same (C-131), and a POST may already have reached the server. | A POST that fails this way is recorded as **uncertain**, never as "not sent", and is never retried. More runs will ask the user than on the worker. |
| F3 | A browser doesn't let the app see the address behind a host name, or each redirect. | The worker's private-address checks can't be repeated here. The browser's own rules apply instead, and the app must not claim the worker's protection. |
| F4 | Safari's quota estimate didn't predict the real limit, and storage-full arrived as `UnknownError` (G1-2). | The app treats a failed write as possibly storage-full, and doesn't trust the estimate alone. |
| F5 | Some of the Handover's provisional colours fail the usual contrast minimum (WCAG AA, 4.5 to 1 for text). Measured: warning 2.5, success 3.4 and error 3.7 on white; indigo 3.1 on the dark surface; grey text 4.3 on the light canvas. | The Handover asks for the colours to be validated before they are final. Phase 1 keeps the hues and adds a darker or lighter shade for text in each theme. |
| F6 | GitHub Pages can't send security headers (C-503). | The security policy goes in the page itself (security spec §10.2). Protection against being framed by another site isn't possible that way, and is recorded as a limit. |

## 3. The phases

Each phase runs on its own branch with pull requests and ends with a completion report. The order follows the Handover's frontend plan: design tokens, then shared components, then screens.

### Phase 1: App foundation

**Builds:**
- `apps/pwa`, with a boundary rule: no Node code, and no import of `@nexus/storage/node`;
- design tokens for light and dark, from Quiet Precision;
- the shared components the later phases need;
- the app shell for iPad landscape, iPad portrait and iPhone, with the Handover's areas. An area that isn't built is labelled as planned (D-045 labels);
- installing to the Home Screen, and opening offline;
- the content security policy.

**Accepted when:**
- the app installs and opens offline on the iPad and iPhone;
- every text and control colour meets WCAG AA in both themes, checked by a test;
- the main navigation works by touch and by keyboard;
- a boundary violation fails CI;
- the app stores no user data.

**Needs before it starts:** decisions 1 to 4 (§4.1).

### Phase 2: The browser runtime

**Builds:**
- the IndexedDB adapter, with strict durability, versioned upgrades and the audit history;
- the one-owner guard: Web Locks (EX-06 C) with D-056's durable generation, checked in every write and before every side effect;
- the network adapter (`fetch`) and the download adapter for Save File (D-038);
- the shared data-lifecycle rules (F1);
- recovery when the app reopens.

**Accepted when:**
- the storage conformance suite and all 45 interruption cases pass on IndexedDB in Chromium and WebKit;
- two windows on one store: one owner, and the other can't write;
- a request that fails after it may have been sent is uncertain, and never sent twice;
- an interrupted upgrade loses nothing;
- the worker's tests still pass.

**Needs before it starts:** what a second window does, and how a frozen window gives up ownership (Open, execution spec §9.2).

### Phase 3: Building workflows

**Builds:**
- the workflow list: create, rename, duplicate, delete;
- the editor, as chosen in decision 3;
- the node library, with search and the Handover's categories;
- the inspector: overview, configuration, input mapping, output, permissions, and advanced (closed by default);
- picking a field from an earlier step, instead of typing a template;
- validation while editing, in plain language, and undo.

**Accepted when:**
- a workflow with all five nodes is built from nothing on the iPad and the iPhone, by touch alone and by keyboard alone;
- what the editor saves is exactly what the engine validates and runs;
- a workflow the app can't run says why before it is run;
- closing the app mid-edit loses at most the last change.

### Phase 4: Running and history

**Builds:**
- the review before a first run: hosts, permissions and effects;
- live progress, as a visual path and as data, with selection shared between them;
- history, with inputs, outputs, timing and errors in plain language;
- cancelling;
- recovery: what is known, what is uncertain, and the plan the user approves.

**Accepted when:**
- all five nodes run end to end in the app;
- leaving, reloading and force-quitting during a run each lead to a truthful result;
- an uncertain POST asks the user, and approving a changed plan is refused;
- content from a server is only ever shown as text.

### Phase 5: Data, settings and first use

**Builds:**
- first use: install first, storage permission, and a first workflow with no account;
- the dashboard: recent runs, what needs attention, and storage status;
- export, import with review, retention and deletion;
- a storage-full prompt, and a reminder to export;
- clear warnings when opened in a Safari tab or when storage permission is refused.

**Accepted when:** every item in testing standards §8.1 passes on the owner's iPad and iPhone, and the Gate 3a completion report is written.

## 4. Decisions for the owner

### 4.1 Now, to start Phase 1

**Decision 1: the platform order (OQ-P3, OQ-P5).**
Recommendation: the iPad and iPhone app first, starting while Gate 4's designs are still open. It is the only platform the owner can test today, and it works with one runtime.

**Decision 2: the UI tools (OQ-P4).**
The Handover's 8 December snapshot lists React as approved; this repository lists it as Proposed (D-005, D-030). This decision settles it.

| Package | Version | Why | Ships to users |
| --- | --- | --- | --- |
| `react`, `react-dom` | 19.3.1 | The direction in the Handover and ADR-0003; can be shared with a later desktop app | Yes |
| `vite` | 8.4.4 | Builds the app. Already installed as part of Vitest; this makes it a named dependency | No |
| `@types/react`, `@types/react-dom` | 19.3.4, 19.3.0 | Types for strict TypeScript | No |
| `eslint-plugin-react-hooks` | 7.1.1 | Catches the most common React mistakes | No |

All are MIT-licensed and free. Versions were checked on the npm registry on 22 December 2026. **Nothing else is added:** no canvas, router, state, icon, font, database or offline library. The app uses the device's own font for now; Inter stays a proposal.

**Decision 3: the first editor.** The sources disagree:
- PRD v0.3 and the Handover describe a visual canvas with freely placed, connected nodes.
- The approved implementation plan says stage 3a's interface is the **Simple Builder**, with the canvas "after the foundation".

| Option | What you get | Trade-off |
| --- | --- | --- |
| **A. Simple Builder first, with a picture of the workflow (recommended)** | Steps in a clear vertical list with branches, edited by tapping. A read-only diagram shows the shape. The canvas comes after Gate 3a. | No dragging nodes around yet |
| B. Simple Builder and canvas, both in 3a | The full vision at once | Phase 3 grows considerably, and it needs a canvas library (another decision) |
| C. Canvas only | Closest to the pictures in the Handover | Hard on an iPhone. The Handover also requires an alternative to dragging, so a list is needed anyway |

A is recommended because the list is needed in every option, it suits both screen sizes, and first-release workflows are trees. Every editor edits the same workflow, so nothing is thrown away when the canvas arrives.

**Decision 4: how the app reaches its own address** (`nexus-conductor.github.io`, D-050).

| Option | How | Trade-off |
| --- | --- | --- |
| **A. A small publishing repository in the organization (recommended)** | It fetches a chosen version of this public repository, builds it and publishes it. | No password or key passes between the two. The owner creates one repository and gives this session access to it |
| B. Move this repository into the organization | One place for everything | Every link, setting and the old test page's address changes |
| C. This repository pushes to the organization | Automatic | Needs a stored key that can write to another repository |

Publishing is a separate step with its own approval each time, at least until Gate 3a passes. Until the address works, the app is tested in CI's browsers and holds no real data. How Pages starts a build in option A is checked in Phase 1.

### 4.2 Before later phases

| When | Decision | Recommendation |
| --- | --- | --- |
| Phase 2 | What a second window does | It opens read-only and says where the app is running. It takes over only when the first window has closed or let go. |
| Phase 2 | How a run behaves when the user leaves the app | It stops at the next safe point, and the app offers recovery on return. Nothing promises a background run. |
| Phase 3 | Starter workflows (PRD v1.0 Q4) | One small sample that needs no account. **Approved and built (D-089).** |
| Phase 5 | When to remind the user to export | After the first workflow, then when 7 days have passed with unexported changes |

### 4.3 Still open from earlier gates

- **Gate 2's result** (D-082) and the assumptions in D-078 and D-080 await the owner's review.
- **D-071's three conditions** come before any real user data: saved data after 2 to 3 days and a restart; recovery after about 5 minutes with the screen locked; the backup-encryption run and its review. The first two can run on the new app from Phase 2, with test data.

## 5. Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Many services block browser requests | HTTP steps fail for reasons the app can't see | Say so before and after the run; suggest the worker; the user-owned server (3b) removes the limit |
| iOS removes stored data or refuses storage permission | Workflows are lost | Ask on first use, show the answer, remind to export, and detect a missing store on opening |
| CI's WebKit isn't Safari on an iPad | A passing test hides a device problem | Device checks in every phase that touches storage, running or installing |
| Moving the lifecycle rules (F1) breaks the worker | A regression in Gate 2 | The worker's tests must pass unchanged, on Linux and Windows |
| The old and new address both work | Someone keeps data at the old one | The app is never published at the old address |
| An update arrives during a run | A run is cut off | The new version waits until no run is active and the app is reopened |

## 6. Order

**1 → 2 → 3 → 4 → 5 → the Gate 3a completion report.** Each phase has its own report, and starts only after the decisions it needs are made.

The owner's part: the decisions above, creating one repository (decision 4), and device checks at the end of Phases 1, 2, 4 and 5.
