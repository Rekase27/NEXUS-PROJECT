# NEXUS Gate 2, Phase 5 Completion Report: storage and security foundation

**Status:** Built, 18 December 2026, for the product owner's review (D-081). Phase 5 was built under D-080. That decision records the owner's instruction "keep everything by default" (18 December 2026), which confirms D-073's retention default. It also puts the security spec's Proposed controls in place in the Node worker, under the owner's standing instruction. Items marked **for review** need the owner's look.
**Format:** engineering rules §11.

---

## 1. Implemented functionality

Phase 5 gives the worker its storage and security foundation:
- it refuses requests to local and private networks;
- it writes files only where it should;
- it never stores header secrets;
- it records an audit history;
- it upgrades its store safely;
- it keeps everything unless the user chooses otherwise, and deletes without leaving a trace;
- it exports and imports, with a review before anything imported can run.

**Network protections** (security spec §8.2, controls Proposed; `apps/worker/src/http.ts`):

- **A real HTTP adapter for the worker,** on `node:http` and `node:https`. No new dependency.
- **Blocked by default:**
  - loopback, unspecified, private, shared (100.64/10), link-local (the cloud metadata address included), multicast and reserved ranges, for IPv4 and IPv6;
  - IPv4 addresses hidden inside IPv6: IPv4-mapped, IPv4-compatible, NAT64 and 6to4;
  - unusual spellings of an address, such as `2130706433` and `0x7f.1`, after the URL parser normalizes them.
- **Checked on the address actually used:**
  - the adapter resolves the host itself and checks **every** address;
  - it connects only to a checked address, so there is no second DNS lookup;
  - a host with even one blocked address is refused.
- **Redirects:**
  - followed by hand, at most five (workflow spec §6.2);
  - each new host is resolved and checked again, which catches DNS rebinding;
  - `Authorization`, `Cookie` and secret-named headers are dropped when the redirect goes to another origin;
  - 303 (and 301 or 302 after a POST) becomes a GET without a body.
- **Only `http:` and `https:`.**
- **A refusal happens before anything is sent:**
  - the adapter returns the new reason `host-not-allowed`;
  - HTTP Request reports it as `HOST_NOT_ALLOWED` (security spec §16), category `network`, outcome `none`;
  - after a redirect, the first request did reach a server, so a POST is then uncertain, and never retried blindly.
- **The private-network setting:**
  - off by default;
  - read on every request;
  - opens loopback, private and shared addresses only;
  - **ASSUMPTION:** link-local (cloud metadata) and the rest stay blocked whatever the setting.
- **"Sent" is reported exactly as the engine needs (R1):**
  - a request that fails before its connection opens is `sent: false`;
  - after it opens, `'maybe'`.
- **Responses:**
  - bodies over 10 MiB are cut off and reported as too large;
  - cancellation and timeouts abort the request.

**File limits** (security spec §8.3, Proposed; `apps/worker/src/files.ts`):

- **Save File's name rules are checked again in the adapter.** It also refuses what Windows refuses:
  - reserved names (`CON`, `NUL`, `COM1`, `LPT9`…, with any extension);
  - a trailing dot or space;
  - `< > : " | ? *`.

  **ASSUMPTION:** refused on every platform, so a workflow behaves the same everywhere.
- **Files go only into the folder's real path:**
  - the path is resolved on first use and must resolve the same way at every write;
  - a folder swapped for a link to somewhere else is refused.
- **Never written through a link:**
  - the temporary file is created exclusively;
  - "fail" and "rename" use `link()`;
  - "overwrite" uses `rename()`, which replaces a link instead of following it;
  - recovery's check ignores links, so a link to an identical file elsewhere doesn't count as the write.

**Redaction** (security spec §11.3, Proposed; `packages/engine/src/redact.ts`):

- **What is redacted:**
  - every value under `Authorization`, `Proxy-Authorization`, `Cookie` or `Set-Cookie`, at any depth;
  - every registered secret, wherever it appears in a string.

  Both are replaced with `[redacted]` before the engine stores any journal event: node outputs, errors, operation records, recovery plans.
- **Downstream nodes read the stored value,** so a run sees the same thing live and after recovery.
- **The run's own definition and input are not touched.** They are stored once, at creation, and the definition hash depends on them.
- **Secrets are refused at validation** (D-049), so nothing registers a secret yet. The register is there so a secret is redacted from the moment it is loaded (§11.3 rule 3).
- **The log sink and the audit history** go through the same redactor.

**Migrations** (database spec §8; `packages/storage/src/node/migrations.ts`):

- **Explicit schema versions:**
  - version 1 is Phase 4's;
  - version 2 adds four tables: the audit history, settings, saved workflows, and imported history.
- **Before an existing store changes,** a full, consistent copy is made with `VACUUM INTO`. It is flushed, integrity-checked and kept as `nexus.db.pre-v2-<time>`.
- **One transaction for every step.** It is checked before it commits:
  - `quick_check`;
  - a SHA-256 over every journal row, before and after, which must be the same.

  If anything fails, or the worker is killed, the store stays at its old version and the next start tries again.
- **Forward only.** A store from a newer NEXUS is refused and left byte-for-byte untouched.
- **SQLite's `secure_delete` is on.**

**The audit history** (security spec §12):
- It is a table in the store; each write is fenced by the owner like the journal.
- Details are redacted before they are written.

| Audit event | When |
| --- | --- |
| `network.blocked` | A request was refused. Records the host, address, class and redirect number only; no path, query or headers. |
| `setting.changed` | The private-network or debug-logging setting changed. |
| `retention.changed` | A retention setting changed. |
| `data.exported` | Data was exported. |
| `data.imported` | A package was imported. |
| `data.import-refused` | A package was refused. |
| `data.copied` | The data folder was copied: the local-folder copy, Gate 2's stand-in for backup. |
| `data.deleted` | A run, a workflow or diagnostics were deleted, by the user or by retention. |
| `workflow.first-run-confirmed` | The user confirmed an imported workflow's first run. |
| `workflow.run-refused` | An unconfirmed workflow was refused. |
| `operation.resolved` | The user settled an uncertain operation. Records the decision only, never the result the user typed or a note. |

**Retention and deletion** (D-073 and D-080; database spec §10; `apps/worker/src/data.ts`):

- **Categories:** history, diagnostics, workflow definitions, outputs and AI memories.
- **The default for every category is "kept until you delete it".** With the default, NEXUS deletes nothing, at startup or ever.
- **The user can set history and diagnostics in days.** The other categories are deleted only by the user:
  - workflow definitions, one by one;
  - outputs are the user's own files in the output folder, which NEXUS never deletes;
  - AI memories don't exist yet.
- **Shortening retention asks for a copy first** (D-073). The command refuses until the user says a copy was made (`--copy-made`). Lengthening needs nothing.
- **Unfinished runs are always kept** (database spec §3), whatever the setting or request.
- **Retention also keeps a finished run with an unsettled operation.** That is a run the user closed as failed. The user can still delete it by choice.
- **Deletion:**
  - removes the run's records with `secure_delete` on;
  - then empties the write-ahead log (`wal_checkpoint(TRUNCATE)`);
  - is audited.
- **Every deletion says what it can't reach:**
  - earlier copies and export packages;
  - the safety copies made before upgrades, named;
  - files the run saved;
  - backups, snapshots and cloud sync outside NEXUS;
  - what the disk itself keeps.

**Export and import** (D-073 format; database spec §11.1; security spec §10.3; G1-11):

- **The package** (`packages/storage/src/package.ts`) is platform-neutral:
  - one canonical JSON document;
  - a manifest with `format: "nexus-export"`, `formatVersion: "1.0"`, the package ID, the time, and a SHA-256 and size for each part;
  - two parts: workflows and runs;
  - a manifest list of what a package never holds: credentials and secrets, device trust, ownership, permissions and settings, the audit history.
- **Building a package:**
  - the same content gives the same bytes, in Node and in Chromium;
  - it refuses to build if a header secret shows through.
- **Reading a package refuses, before anything is imported, one that is:**
  - too large (**ASSUMPTION:** 50 MB, from G1-11);
  - not an export;
  - malformed;
  - damaged (a checksum or size mismatch);
  - of a newer major version;
  - carrying a header secret, even with valid checksums.

  A newer minor version is read, with a warning.
- **Import, in the worker, also refuses:**
  - a workflow that fails validation (an unknown node type, for example);
  - a workflow whose ID, version or definition hash doesn't match;
  - run history that doesn't start with `run.created`.
- **The preview shows, for each workflow:**
  - whether it is new, already here (`same`) or different under the same ID and version (`conflict`);
  - the review: hosts, hosts decided at run time from templates, permissions, what changes outside NEXUS, and credentials (none, D-049).
- **Applying is all or nothing,** in one fenced transaction:
  - new workflows are added **switched off** until the user confirms their first run;
  - new history goes into a separate table that the engine never reads, so imported unfinished runs are never continued;
  - same items are skipped, and conflicts are reported and not imported.
- **Running an imported workflow before confirmation is refused** and audited.

**`@nexus/schema`:**
- `reviewWorkflow()`: what a workflow would do, for import review.
- `isRedactedHeaderName()`: the four header names redaction covers.

**Commands (`nexus-worker`):**
- `export --to <file>`;
- `import --from <file>`, which previews only, then `--apply`;
- `audit`;
- `retention`, with `--set history|diagnostics --days <n>|forever [--copy-made]`;
- `delete --run <id>`.

`openRuntime()` now:
- gives the engine the protected HTTP adapter (unless a test passes its own);
- reads the private-network setting from the store;
- audits refusals;
- applies the user's retention settings at startup. With the default, that deletes nothing.

Still, no command runs a workflow. The engine and `data.runWorkflow()` can.

## 2. Files created or modified

| Area | Files |
| --- | --- |
| Worker | `apps/worker/src/http.ts`, `data.ts` (new); `files.ts`, `runtime.ts`, `main.ts`; `test/http.test.ts`, `data.test.ts`, `test/children/migrate.mjs` (new); `test/files.test.ts` |
| Storage | `packages/storage/src/package.ts`, `src/node/migrations.ts` (new); `src/node/sqlite.ts`, `driver.ts`, `index.ts`; `src/index.ts` |
| Engine | `packages/engine/src/redact.ts` (new); `engine.ts` (redaction before every write), `types.ts` (`host-not-allowed`), `index.ts` |
| Nodes | `packages/nodes/src/http-request.ts` (`HOST_NOT_ALLOWED`) |
| Schema | `packages/schema/src/review.ts` (new); `secrets.ts`, `index.ts`; `manifests/core.http-request@1.json` (declares `HOST_NOT_ALLOWED`); `src/generated/validators.ts` (regenerated) |
| Testing | `packages/testing/scripts/browser-conformance.mjs` (export package compared with Node) |
| Repository | `tests/packages.test.ts` |
| Docs | this report; Gate 2 plan (status, Phase 5 decision and result); decision log D-080 and D-081; implementation plan; document index |

## 3. Architecture changes

- **No new dependency.** The network adapter uses `node:http`, `node:https`, `node:dns` and `node:net`.
- **The engine now takes a `Redactor`** (optional; a fresh one by default) and redacts every journal event it appends.
- **`HttpResult` has a fifth failure reason,** `host-not-allowed`. The HTTP Request manifest declares `HOST_NOT_ALLOWED` in its error list. This is an addition only; the node's configuration and outputs are unchanged.
- **The SQLite store has a migration framework and schema version 2.** Its new parts are Node-only:
  - audit, settings, saved workflows and imported history;
  - `atomically()`;
  - `deleteRun()`.

  The platform-neutral storage contract is unchanged.
- **The export package format is in the platform-neutral part of `@nexus/storage`,** so the PWA can use it later.

## 4. Tests run and actual results

| Check | Where | Result |
| --- | --- | --- |
| `pnpm run check` (typecheck, lint, format, all tests) | Linux, Node 24.24.0 and Node 22.24.0 | **445 of 445** tests pass on both (362 in Phase 4, plus 83) |
| SSRF (§15 item 3): 42 addresses classified; the setting's effect; names resolving to private addresses; a name with one blocked address among several; address literals, IPv6, IPv4-mapped, decimal and hex spellings; the real resolver refusing `localhost`; redirect to the metadata address; DNS rebinding between redirects; more than five redirects; schemes other than http and https | Node, a local server | All pass. Nothing reached the server when refused before sending |
| HTTP behaviour: `sent: false` before connecting, `'maybe'` after; 303 POST→GET; credentials dropped across origins; the 10 MiB limit (tested at 1,000 bytes) | Node | All pass |
| End to end: a POST to `169.254.169.254` in a workflow | Node, engine and real adapter | Node fails `HOST_NOT_ALLOWED`, outcome `none`; no uncertain operation |
| Files (§15 item 4): traversal, separators, dot names, reserved names, trailing dot or space, Windows characters, long names, control characters; a link at the target (fail, rename, overwrite); a link at the temporary name; the folder swapped for a link; a link to identical content during recovery | Node, real folder | All pass; nothing outside the folder changed |
| Redaction (§15 item 1): `Set-Cookie` and `Authorization` in a response, and a registered secret inside a string | Node, SQLite | Stored as `[redacted]`. The marker values appear nowhere in `nexus.db` or its WAL |
| Migrations: v1 → v2 with a checked safety copy; history unchanged; a second open does nothing; a failure inside the migration; **a real `SIGKILL`** after the safety copy and after the steps but before commit; a newer store refused, byte-for-byte unchanged | Node, SQLite, child processes | All pass. After a failure or kill, the store is v1 and intact, and the next start upgrades it |
| Deletion (G1-11): a run with a unique marker deleted, another kept | Node, SQLite | The marker is in no file of the store afterwards; the kept run is still there; an unfinished run is refused |
| Retention (D-073, D-080) | Node, SQLite | Default: nothing deleted, now or 10,000 days later. Shortening refused without a copy; lengthening allowed; only expired, settled runs deleted; unfinished and unsettled runs kept with reasons |
| Export and import (§15 item 9) | Node, SQLite | Preview imports nothing; the review lists hosts, run-time hosts, permissions and effects. Import is all or nothing; workflows off until confirmed; history never seen by the engine; same items skipped; conflicts reported. 12 bad packages refused with the right reason and nothing changed; a newer minor version warns |
| Audit (§15 item 11): every event the worker has, read back through `nexus-worker audit` | Node, SQLite | All recorded. The audit output holds none of the test secrets, not even the word `Bearer` from a resolution note |
| Commands: export, import preview, import with `--apply`, retention, refused shortening, delete | Node | All pass |
| Run fixtures (G1-3), unchanged | Node 24, Chromium 158 | **74 of 74**, digest `sha256:44b0d9d4…`, the same as Phases 3 and 4 |
| Interruption matrix and storage suite | Node and Chromium 158 | **33 of 33** and **8 of 8**, the same as Node |
| Export package across runtimes | Node and Chromium 158 | Chromium builds the same bytes as Node, reads Node's package and refuses a damaged one |
| CI on pull request #73 (GitHub-hosted Linux) | `linux (24)`, `linux (22)`, `browsers` | **All passed.** In `browsers`: Chromium 153 and WebKit 26.6 each 74 of 74 fixtures with the same digest as Node, the interruption matrix 33 of 33 (the same as Node), the storage suite 8 of 8, and the export package the same bytes as Node, Node's package read, a damaged one refused |

**The checks were themselves tested.** Eighteen deliberate breakages were each caught:

| Breakage | Caught by |
| --- | --- |
| Only the first resolved address checked | the mixed-address test |
| IPv4-mapped IPv6 not unwrapped | 5 address tests |
| A redirect followed without a new check | 3 redirect tests |
| Links counted as the write during recovery | the link test |
| The folder's real path not checked again | the swapped-folder test |
| Reserved names allowed | the name test |
| Redaction removed from the engine | the redaction test |
| `secure_delete` off | the deletion test |
| No checkpoint after deleting | the deletion test |
| The migration committed before its check | the failure and `SIGKILL` tests |
| No safety copy | the upgrade and `SIGKILL` tests |
| Imported workflows switched on | the import test |
| Shortening retention without a copy | the retention and command tests |
| Unfinished runs deletable | the deletion and retention tests |
| Packages with a cookie accepted | the package and export tests |
| A newer major version accepted | the bad-package test |
| A definition hash mismatch accepted | the bad-package test |
| Blocked requests not audited | the audit test |

Every breakage was reverted, and the tree was checked for leftovers.

**Not run here:**
- WebKit ran in CI (the `browsers` job), not in this container.
- macOS and Windows were not run in Phase 5. Windows-only behaviour (reserved names) is refused on every platform, so it is tested on Linux.

## 5. Known limitations

- **Redaction is by header name and registered value.** A secret copied into an ordinary field under another name is caught only if it is registered. No secret is registered in the first release, because no node accepts credentials (D-049).
- **`secure_delete` can't reach what the disk keeps.** SSD wear levelling, file-system snapshots and backups outside NEXUS may still hold deleted data. Every deletion says so.
- **The safety copies made before upgrades are kept and hold older data.** Deleting a run doesn't reach them, and the deletion names them. Clearing them is left to the user for now.
- **The address ranges beyond the spec's list are an ASSUMPTION** (OQ-S4: the exact reserved-range list is Open). They are the IANA special-purpose blocks, including documentation, benchmarking, Teredo and ORCHID.
- **Proxies:** the adapter connects directly and ignores proxy settings (OQ-S4: proxy behaviour is Open).
- **Imported run history can't be deleted by retention yet.** It is kept until the user deletes it (there is no command for that yet).
- **Debug logging is a stored, audited setting with nothing behind it yet.** The worker has no log output to turn up.
- **No command runs a workflow.** Running a saved workflow, and the first-run confirmation, are available to code (`data.runWorkflow`, `data.confirmFirstRun`), not yet as commands.

## 6. Remaining risks

- **For review: a checksum is not a signature** (G1-11 finding F2). A package's checksums show it isn't damaged, not who made it. Someone who edits a package can recompute them. The import review and the "switched off until confirmed" rule are the protection, and the preview says so.
- **For review: copies and exports are not encrypted.** They have the same protection as the live data. Encrypted backup still waits for D-071's condition 3 and a security review.
- **For review: the private-network setting.** Switching it on lets workflows reach the local network, which is right for local testing and wrong on an internet-facing server (§8.2 control 3). It is off by default, audited, and never opens link-local.
- **The window between the check and the connection is closed for DNS** (the checked address is the one used), but not for routing changes outside NEXUS.

## 7. Acceptance criteria (Gate 2 plan, Phase 5)

"The security spec §15 items that apply to the Node runtime pass":

| §15 item | Result |
| --- | --- |
| 1. Secrets: none survives any path in §11.3 | **Met for the worker's paths:** journal, outputs, errors, operation records, logs, audit, exports. Browser storage and AI context are not built yet |
| 2. Secret checks for headers, query parameters and variables | **Met** in Phase 2; unchanged |
| 3. SSRF: each blocked range, via redirects and via names | **Met** |
| 4. Files: traversal, absolute paths, links, reserved names, check/use races | **Met** (the folder is re-resolved at every write; names never contain a separator) |
| 5. Connectors | **Partly applicable.** The file and network boundaries, malicious outputs (redacted, size-limited) and resource limits are tested. There are no third-party connectors and no credentials in the first release |
| 8. Updates: tampered or downgraded update rejected; interrupted update recovers | **Met for store migrations:** a newer store is refused; an interrupted migration (real `SIGKILL`) leaves the old version, and the next start upgrades. App update signing is not in Gate 2 |
| 9. Imports: malicious and malformed workflow and package imports | **Met** |
| 11. Audit: every event in §12 recorded, without secrets | **Met for every §12 event the worker has.** Device, AI-provider, connector and permission events wait for those features |

Items 6 (rendering), 7 (devices), 10 (AI) and 12 (independent review) don't apply to the Node runtime in Gate 2.

## 8. Findings and assumptions for the owner

1. **Your instruction "keep everything by default" is recorded (D-080).** NEXUS deletes nothing unless you set a shorter time for history or diagnostics, and it asks for a copy first.
2. **Decided under your standing instruction (D-080), for review:** the security spec's Proposed controls for §8.2, §8.3, §10.3, §11.3 and §12, as built above.
3. **ASSUMPTION:** the private-network setting never opens link-local (cloud metadata) or the other special ranges.
4. **ASSUMPTION:** Windows' reserved file names are refused on every platform.
5. **ASSUMPTION:** packages up to 50 MB (G1-11).
6. **ASSUMPTION:** redaction by name covers the four headers in §11.3; other secret-looking names are already refused at validation.
7. **Risk:** a package checksum isn't a signature; copies and exports aren't encrypted (§6).

## 9. Recommended next step

Review D-080 and the items above. Phase 5 is the last Gate 2 build phase in the plan. Next is the Gate 2 review against the plan's acceptance items. Backup encryption stays blocked on D-071's condition 3.
