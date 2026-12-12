# NEXUS Platform Constraints

**Status:** Approved v1.0 (product owner, 8 December 2026). Proofs P-1 to P-3 recorded the same day (§6.1). Reconciliation note added 11 December 2026.  
**Sources checked:** 7 December 2026  
**Scope:** Verified limits of the runtimes and services the MVP depends on: Safari home-screen web apps (the PWA), the Node worker, GitHub Codespaces and GitHub Pages. Other specifications must design around these limits rather than assume them away.

> **Reconciliation note, 11 December 2026.** The constraints below are facts and stay in force. Two things around them changed: D-034's zero-cost requirement is superseded by the BYOI cost model (D-043), so references to "breaking D-034" now mean "creating a cost the product owner hasn't approved"; and macOS and Windows are first-class runtime targets delivered in stages (D-044). Their constraints are not yet researched here and must be added, with sources, before any specification relies on them. No new proof result is claimed.

## How to read this document

Each constraint has a **confidence** level:

| Level | Meaning |
|---|---|
| **Documented** | Stated in official documentation from the vendor (Apple/WebKit, GitHub, Node.js) or a standards reference (MDN). |
| **Reported** | Seen in bug reports, compatibility tables or third-party guides, but not confirmed by the vendor's own documentation, or sources disagree. |
| **To prove** | Plausible but unverified. Must be confirmed by a proof on the owner's iPad before a specification relies on it (§6). |

Browser behaviour changes between OS releases. Re-check every **Reported** and **To prove** row before Increment 2 (the PWA) starts, and whenever a new major iPadOS version ships.

---

## 1. Safari home-screen web app (PWA)

### 1.1 Execution and background

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-101 | Safari on iOS doesn't support Periodic Background Sync. [caniuse][ciu-pbs], [web-features][wf-pbs] | The PWA can't run scheduled workflows. Schedules need the Node worker or a VPS (since D-044: any eligible persistent runtime, which may include macOS, Windows or a user-owned server once their capabilities are researched and validated; that evidence doesn't exist yet). | Documented (compatibility data) |
| C-102 | One-off Background Sync is reported as unsupported on Safari for iOS; one caniuse page disagrees. [caniuse][ciu-bs], [web-features][wf-bs], [WebKit bug 201866][wk-201866] | The PWA can't finish a workflow after the user leaves the app. Treat it as unsupported. | Reported |
| C-103 | When the user leaves the app, iOS suspends its JavaScript. | Any execution in the PWA can stop between two steps without warning. Execution in the PWA is foreground-only (ADR-0002 §3) and must checkpoint as if every step could be its last. | **Proven** (P-1, §6.1) |

### 1.2 Storage

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-111 | Since Safari 17 / iOS 17, a home-screen web app gets the same per-origin and overall storage quota as Safari. [WebKit][wk-storage] | Quota is unlikely to limit the MVP. iPadOS/iOS 17 is the minimum version this relies on. | Documented |
| C-112 | An origin can be protected from eviction if it is in **persistent mode**, requested with `navigator.storage.persist()` and checked with `navigator.storage.persisted()`. WebKit grants the request by heuristics, such as whether the site is running as a home-screen web app. [WebKit][wk-storage], [MDN][mdn-quota] | The PWA must request persistent mode and show the user whether it was granted. Without it, workflows and history can be evicted. | Documented. **Proven** on the owner's iPad: granted in the home-screen app, refused in a Safari tab (P-2, §6.1) |
| C-113 | Safari's seven-day cap on script-writable storage applies to Safari itself; home-screen web apps keep their own days-of-use counter. Reports of the real behaviour are inconsistent. [Apple forum][af-710157], [WebKit bug 211775][wk-211775] | Don't rely on Safari tabs for data. Use the installed app only. | Reported |
| C-114 | A home-screen web app and Safari don't share storage, even on the same origin. [WebKit bug 181849][wk-181849] | Data created in a Safari tab won't appear in the installed app. The PWA should tell users to install it before creating workflows. | **Proven** (P-2, §6.1) |
| C-115 | The Origin Private File System is available from iOS 15.2. Writing through `createSyncAccessHandle()` works only inside a worker. [WebKit][wk-opfs], [WebKit bug 231706][wk-231706] | A possible store for larger data or a future SQLite-in-WebAssembly adapter. Not needed for the MVP (IndexedDB, D-008). | Documented |
| C-116 | Browser storage is tied to the site's origin. GitHub Pages serves every Pages site of an account from `rekase27.github.io`, so they share one origin. (ADR-0003 §3) | Changing the PWA's address later loses stored data. Any other Pages site under the account could read NEXUS's browser storage, so NEXUS must not store secrets there (see SECURITY-SPEC). | Documented (web origin model) |

### 1.3 Concurrency

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-121 | The Web Locks API is supported from Safari 15.4 / iOS 15.4. [caniuse][ciu-locks] | It can provide the one-runner-per-device lock (consistency review M-9) between tabs and the installed app on the same origin. The execution specification decides whether to use it. | Documented (compatibility data) |

### 1.4 Network

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-131 | Browsers apply CORS: a page can read a cross-origin response only if the server allows it. [MDN][mdn-cors] | The PWA's HTTP Request node reaches only services that allow browser requests. The MVP adds no proxy (D-026). The node must report a CORS failure as "this service blocks browser requests", not as a generic error. | Documented |
| C-132 | A page served over HTTPS can't call plain-HTTP addresses (mixed content). [MDN][mdn-mixed] | The PWA can't call a plain-HTTP worker on the local network. Consistent with D-017 (no PWA-to-worker control in the MVP). | Documented |

### 1.5 Files

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-141 | Safari on iOS doesn't support `showSaveFilePicker` or `showOpenFilePicker`, and WebKit opposes them on security grounds. [caniuse][ciu-save], [web-features][wf-fsa] | The PWA can't write into a folder the user picks. Save File in the PWA offers a download or share sheet (D-026). | Documented (compatibility data) |
| C-142 | How a download from a home-screen web app reaches the Files app (download attribute, share sheet) wasn't confirmed by the sources checked. | Save File's PWA behaviour must be proved before the workflow spec fixes it. A download from the home-screen app opens the file; the user then taps to save it to Files (confirmed by the owner). In a Safari tab one download opened the file and one saved straight to Downloads. The share sheet also saves to Files. Save File keeps the download (D-038). | **Proven** (P-3, §6.1) |

### 1.6 Notifications

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-151 | Web Push works on iOS/iPadOS 16.4+ only for web apps added to the home screen, and the permission request must follow a user tap. It needs HTTPS, a service worker and a web app manifest. [WebKit][wk-push] | Possible later, but sending a push needs a server. Without a VPS nothing can send one (consistency review M-12). Not in the MVP. | Documented |

## 2. Native Apple capabilities not available to the PWA

These are unavailable to a Safari web app and are deferred with a native app (ADR-0001, D-028, D-033): Shortcuts and App Intents; EventKit (Calendar, Reminders); Contacts; Keychain; CloudKit; native background tasks; security-scoped access to the Files app. Product copy must not promise them.

## 3. Node worker

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-301 | The worker is a normal Node.js process. CORS and browser storage limits don't apply to it. | HTTP Request and Save File have full behaviour in the worker (ADR-0002 §4). | Documented (Node runs outside the browser) |
| C-302 | Node's built-in `node:sqlite` module is marked **Release candidate** (stability 1.2) since Node 24.15 / 25.7, not Stable. [Node.js docs][node-sqlite] | It is a candidate for the worker's SQLite library, with no extra dependency. The database specification must choose between it and an alternative, and justify the choice against a release candidate's risk of change. | Documented |
| C-303 | The worker runs only while its host runs. | Its durability guarantees depend on the host (§4, and later the VPS). | Documented |

## 4. GitHub Codespaces (development host)

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-401 | A codespace stops after 30 minutes of inactivity by default; the setting can be 5 to 240 minutes. [GitHub][gh-timeout] | The worker in Codespaces is for development and testing only (ADR-0002 §2). It can't be a 24/7 host. | Documented |
| C-402 | A codespace has a maximum lifetime of 12 hours regardless of the idle setting. [GitHub][gh-lifecycle] | Long-running tests and reliability runs must fit in 12 hours. | Documented |
| C-403 | Stopped codespaces are deleted after 30 days of inactivity by default (configurable 0–30 days). [GitHub][gh-delete] | Anything worth keeping, including a worker's SQLite database used for testing, must be committed or exported. | Documented |
| C-404 | GitHub Free includes 120 core hours and 15 GB-month of storage per month. A 2-core machine uses 2 core hours per hour, so 60 hours a month. [GitHub][gh-billing], [GitHub changelog][gh-free] | Usage beyond this is billed, which would break D-034 (no-cost MVP; superseded by D-043, but any spend still needs the owner's approval). Use 2-core machines, stop codespaces after use, and avoid prebuilds, which consume storage. | Documented |
| C-405 | Codespaces can't build or sign Apple apps. | Consistent with ADR-0001 and D-033. | Documented (workspace review R3) |

## 5. GitHub Pages (PWA hosting)

| # | Constraint | Effect on NEXUS | Confidence |
|---|---|---|---|
| C-501 | Pages is free for public repositories on GitHub Free. Private repositories need a paid plan. [GitHub][gh-plans] | The repository must stay public for D-034 (superseded by D-043; making it private would add a cost that needs approval). | Documented |
| C-502 | A published site may be at most 1 GB; bandwidth has a soft limit of 100 GB per month; deployments time out after 10 minutes. [GitHub][gh-pages] | Far above a single user's PWA. No design change. | Documented |
| C-503 | Pages serves static files only. | The PWA has no server-side code, which matches the MVP (no proxy, no push). | Documented |

## 6. Proofs required before specifications rely on them

These are small experiments on the owner's iPad, recorded with device, iPadOS version and result. They are part of the architecture's Phase 0 proof 2 (PWA storage durability).

| # | Proof | Needed by |
|---|---|---|
| P-1 | Start a long-running step in the installed PWA, switch apps, return: confirm where execution stopped and that stored state is intact. | EXECUTION-SPEC |
| P-2 | In the installed PWA: call `navigator.storage.persist()` and record the result; confirm data written in a Safari tab doesn't appear in the installed app; confirm data survives a device restart. | DATABASE-SPEC, EXECUTION-SPEC |
| P-3 | Save a generated file from the installed PWA by download and by the share sheet; record where it lands in the Files app. | WORKFLOW-SPEC (Save File) |

Running these proofs needs a test page hosted on GitHub Pages. That is a small piece of code, so it needs the product owner's approval before it is written.

### 6.1 Results

Run by the product owner on 8 December 2026 from the page `proofs/platform/` served by GitHub Pages. Device: iPad, Safari 27.2 (the user agent reports desktop mode, so the exact iPadOS version isn't shown). Only runs opened as the home-screen app count as proof. Safari-tab runs are listed for comparison.

| Proof | Home-screen app (counts) | Safari tab (comparison) | Conclusion |
|---|---|---|---|
| **P-1** Leaving the app | Nine breaks of 1.7–68.3 s: at most 6 ticks ran each time, against 7–273 expected (the 68.3 s break: 5 of 273). Saved progress intact every time. Twice restored from the back-forward cache. | Five breaks of 1.6–26.3 s: 0–3 ticks ran each time. Saved progress intact. Once the page was reloaded while away. | Execution stops within about a second of leaving the app, and the page may be reloaded. Saved state survives. A run left going at 09:18 did not continue after the restart; only its saved progress remained. Confirms C-103: the PWA runs only in the foreground, must save progress before each step, and must resume from saved state rather than expect a run to continue. |
| **P-2** Keeping data | Persistent mode **granted**. A marker saved in a Safari tab at 09:12:51 was **not** visible in the app at 09:14. | Persistent mode **refused** in every attempt. | Confirms C-112's heuristic (granted only to the installed app) and C-114 (separate storage). After the owner restarted the iPad, a fresh launch at 09:22 still had both copies of the 09:21:09 marker, and persistent mode was still granted. |
| **P-3** Saving a file | Download opened the file; the owner confirmed it can then be saved to Files with a tap. **Share sheet saved the file to Files** (09:16:48). | One download opened as a page; a later one saved to Files → Downloads. One share attempt was cancelled (AbortError). | Both routes reach Files with one user action: a download opens the file and the user taps to save it; the share sheet lets the user pick a folder. Save File keeps the download (D-038); the workflow spec decides whether to also offer the share sheet. |

A preview run inside Claude's artifact viewer was also made. It doesn't count: the frame refused persistent mode and blocked database writes, as expected.

## 7. Minimum versions

| Target | Minimum | Because |
|---|---|---|
| iPadOS / iOS | 17 | C-111 (equal storage quota for home-screen apps). Also covers C-115 and C-121. |
| Browser | Safari, installed to the home screen | C-113, C-114 |
| Node.js | 24 LTS (as installed in the Codespace, ADR-0003) | C-302 if `node:sqlite` is chosen |


## Approval

| Field | Value |
|---|---|
| Reviewed by | Product owner |
| Approved on | 8 December 2026 |
| Changes requested | None |
| Proof results | P-1, P-2 and P-3 recorded 8 December 2026 (§6.1), including the restart check. None pending. |

## Sources

- WebKit, *Updates to Storage Policy*: https://webkit.org/?p=14403
- WebKit, *Web Push for Web Apps on iOS and iPadOS*: https://webkit.org/?p=13878
- WebKit, *The File System API with Origin Private File System*: https://webkit.org/?p=12257
- WebKit bugs: [181849](https://bugs.webkit.org/show_bug.cgi?id=181849), [201866](https://bugs.webkit.org/show_bug.cgi?id=201866), [211775](https://bugs.webkit.org/show_bug.cgi?id=211775), [231706](https://bugs.webkit.org/show_bug.cgi?id=231706)
- Apple Developer Forums thread 710157: https://developer.apple.com/forums/thread/710157
- MDN, *Storage quotas and eviction criteria*: https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- MDN, *Cross-Origin Resource Sharing*: https://developer.mozilla.org/docs/Web/HTTP/CORS
- MDN, *Mixed content*: https://developer.mozilla.org/docs/Web/Security/Mixed_content
- caniuse: [Periodic background sync](https://caniuse.com/wf-periodic-background-sync), [Background Sync API](https://caniuse.com/background-sync), [Web Locks](https://caniuse.com/mdn-api_navigator_locks), [showSaveFilePicker](https://caniuse.com/mdn-api_window_showsavefilepicker)
- web-features explorer: [Periodic background sync](https://web-platform-dx.github.io/web-features-explorer/features/periodic-background-sync/), [Background sync](https://web-platform-dx.github.io/web-features-explorer/features/background-sync), [File system access](https://web-platform-dx.github.io/web-features-explorer/features/file-system-access)
- Node.js, *SQLite* API documentation: https://r2.nodejs.org/api/sqlite.html
- GitHub Docs: [Timeout period](https://docs.github.com/en/enterprise-cloud@latest/codespaces/setting-your-user-preferences/setting-your-timeout-period-for-github-codespaces), [Codespace lifecycle](https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle), [Automatic deletion](https://docs.github.com/en/codespaces/setting-your-user-preferences/configuring-automatic-deletion-of-your-codespaces), [Codespaces billing](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces), [Codespaces for Free and Pro accounts](https://github.blog/changelog/2022-11-09-codespaces-for-free-and-pro-accounts/), [GitHub's plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans), [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

[wk-storage]: https://webkit.org/?p=14403
[wk-push]: https://webkit.org/?p=13878
[wk-opfs]: https://webkit.org/?p=12257
[wk-181849]: https://bugs.webkit.org/show_bug.cgi?id=181849
[wk-201866]: https://bugs.webkit.org/show_bug.cgi?id=201866
[wk-211775]: https://bugs.webkit.org/show_bug.cgi?id=211775
[wk-231706]: https://bugs.webkit.org/show_bug.cgi?id=231706
[af-710157]: https://developer.apple.com/forums/thread/710157
[mdn-quota]: https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
[mdn-cors]: https://developer.mozilla.org/docs/Web/HTTP/CORS
[mdn-mixed]: https://developer.mozilla.org/docs/Web/Security/Mixed_content
[ciu-pbs]: https://caniuse.com/wf-periodic-background-sync
[ciu-bs]: https://caniuse.com/background-sync
[ciu-locks]: https://caniuse.com/mdn-api_navigator_locks
[ciu-save]: https://caniuse.com/mdn-api_window_showsavefilepicker
[wf-pbs]: https://web-platform-dx.github.io/web-features-explorer/features/periodic-background-sync/
[wf-bs]: https://web-platform-dx.github.io/web-features-explorer/features/background-sync
[wf-fsa]: https://web-platform-dx.github.io/web-features-explorer/features/file-system-access
[node-sqlite]: https://r2.nodejs.org/api/sqlite.html
[gh-timeout]: https://docs.github.com/en/enterprise-cloud@latest/codespaces/setting-your-user-preferences/setting-your-timeout-period-for-github-codespaces
[gh-lifecycle]: https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle
[gh-delete]: https://docs.github.com/en/codespaces/setting-your-user-preferences/configuring-automatic-deletion-of-your-codespaces
[gh-billing]: https://docs.github.com/en/billing/concepts/product-billing/github-codespaces
[gh-free]: https://github.blog/changelog/2022-11-09-codespaces-for-free-and-pro-accounts/
[gh-plans]: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
[gh-pages]: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
