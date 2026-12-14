# Gate 1 proof G1-11: retention, export, deletion, backup and restore

**Proof code only.** It isn't product code and selects nothing. The export format, every retention default and period, and the deletion mechanics stay Open (OQ-D8). So do backup encryption and key recovery (OQ-D10). It tests one **candidate** for the approved rules:
- **Retention is local-first, per category and user-controlled** (EX-13; database spec §10).
  - Records needed to understand or reconcile an active or uncertain run are never deleted, and the user is told why.
  - Deletion from the store is kept apart from deletion in backups, exports and copies. No universal deletion is claimed.
- **Export and import** (F6; §11.1) use a versioned format with:
  - version checks, an integrity check, a preview and safe failure;
  - no credentials, private keys, pairing secrets or device-trust material;
  - no transfer of run ownership and no permissions on import.
- **Backup** is separate from sync, and restore shows a preview first (§11.2).

**Backup encryption is not tested.** Section J and database spec §11.2 say encryption and key recovery must be designed and approved before any backup is implemented. This proof's snapshots are plain files in a temporary test folder, holding synthetic data. It shows that a consistent snapshot and a safe restore are feasible. It doesn't make backup buildable: that still waits for the encryption design.

Synthetic data and fake credentials only. No network and no new dependency (`node:sqlite`, D-051). Chromium comes from the machine's Playwright. Started on 14 December 2026 at the owner's request ("all of it", D-066).

## The candidate (Proposed; ASSUMPTION where marked)

**Export format** (`pack.mjs`, the same file in Node and the browser):
1. A package is JSON holding a format name, version, date, categories, body and a SHA-256 checksum. The checksum covers the canonical JSON, so the same content gives the same bytes on every runtime.
   - The checksum finds damage, not a deliberate edit, since anyone can recompute it (finding F2).
2. A reader refuses a newer version and says to update. Refusal reasons: damaged, not a NEXUS export, newer version, malformed, contains a secret, and too large (ASSUMPTION: 50 MB).
3. Export strips credentials, credential references, permissions granted on a device, ownership, and secret-shaped values. It does this by field name and value shape, ASSUMPTION (finding F3). Import refuses a package that still has any.
4. Import shows a preview, then applies all of it or nothing:
   - new workflows are added, switched off, with no credentials and no permissions;
   - the same ID and version with the same content is skipped;
   - anything else with the same ID is a conflict. It is reported and never overwritten.
   - History comes in as history only; a run unfinished at export can't run.

**Node store** (`lifecycle.mjs`):

5. **Retention** has one setting per category: history (with its operation records), diagnostics, and AI memories. Each is "keep N days" or "keep forever" (the default here). Cleanup keeps every run that is unfinished, or has a side effect that is uncertain or unknown, and says why.
6. **Deletion** overwrites freed space (SQLite `secure_delete`) and then checkpoints and truncates the write-ahead log. ASSUMPTION: always on.
   - A workflow with unfinished runs can't be deleted.
   - The result says what deletion didn't reach: exports, backups, sync copies, and data already sent to AI providers or connectors.
7. **Backup** takes a snapshot with `VACUUM INTO`, never a file copy, and writes the snapshot's SHA-256 beside it.
8. **Restore** first checks the checksum, SQLite's integrity check and the schema version, then shows a preview:
   - what comes back and what is lost;
   - which runs stop for review;
   - what isn't restored: credentials, device trust, ownership.

   It keeps the current store as a safety copy. Every run unfinished in the backup waits for review (needs attention), as in G1-10, so nothing restored reruns by itself.

**Browser store** (`idb.mjs`): the same format on IndexedDB. Import is one readwrite transaction.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-11: Node worker, and the browser export format in Chromium |
| Date | 14 December 2026 |
| Approved by | Product owner, 14 December 2026 ("all of it", D-066) |
| Environment | Linux x64 container, Node v24.24.0 and v22.23.5; Chromium from the machine's Playwright (headless). GitHub-hosted macOS and Windows, Node 24 and 22: see "Other platforms" |
| Run | `node run.mjs` (Node checks; evidence in `evidence-node<major>-<platform>.json`) and `node browser.mjs` (Chromium; `evidence-chromium-linux.json`). Mutation check: `python3 mutate.py` |
| Result | **Node: 26 of 26 checks pass** on both Node versions, on Linux, macOS and Windows. **Chromium: 8 of 8.** |

| Area | Result |
|---|---|
| **Export** | No fake credential, credential reference or device permission in the package. A secret-shaped string inside a run summary was also removed. The source store was unchanged. A run unfinished at export went out as history only. |
| **Import** | The preview came first, listing what isn't included. The same workflows arrived with the same checksums, switched off, with no credentials and no permissions. Unfinished history wasn't runnable. A second import changed nothing. |
| **Conflicts** | Same ID with another version, and same version with other content, were reported and not overwritten. |
| **Bad packages, 10 kinds** | Each was refused before anything was written: a changed byte, a cut-off file, not an export, a newer format, a missing field, a duplicated workflow, a credential, a credential reference or a private key added by hand (checksum recomputed), and too large. |
| **Interrupted import** | The process was ended abruptly after 3 rows. The store was exactly as before and passed SQLite's integrity check. The same import then succeeded. |
| **Retention** | With nothing set, nothing was deleted. History older than 30 days went, with its operation records. Kept, each with a reason: a run waiting for approval, a finished run with an uncertain side effect, and one whose outcome was never recorded. Diagnostics had their own setting; AI memories were untouched. |
| **Deletion** | A workflow with a running run wasn't deleted, and the user was told why. After it was cancelled and deleted, the text was in none of the store's files, database or WAL. Before deletion it had been in the WAL. The result named what it didn't reach, and an earlier export still had the text. |
| **Backup** | 5 snapshots taken while another process kept committing were each whole and self-consistent, and grew between snapshots. |
| **Restore** | The preview listed the workflow and run that would be lost, the run that would stop for review, and what isn't restored. A damaged backup and one from a newer NEXUS were refused, leaving the store unchanged. After the restore, the run unfinished in the backup needed attention, and the store from before the restore was kept as a safety copy. |
| **Chromium (IndexedDB)** | The preview of a Node export matched the Node preview. The imported data matched the Node import, checksums included. Exporting again from the browser and from Node gave the same bytes, and a browser export imported into Node. An import aborted part-way left IndexedDB exactly as it was. Six kinds of bad package were refused with the same reasons as Node. |

Three checks show why the candidate needs its parts, by showing what happens without them:
- with `secure_delete` off, the "deleted" text stayed in the database file;
- a plain copy of the database file in WAL mode missed committed changes: the table wasn't there at all;
- SQLite's integrity check alone **accepted** a backup with 500 damaged bytes. The SHA-256 caught it.

### Mutation check (`mutate.py`)

Each safeguard was broken in a temporary copy, and **all 18 were caught** by the Node checks:
- no stripping on export;
- credential references not stripped;
- checksum not checked;
- newer format accepted;
- no secret check on import;
- conflicts silently skipped;
- imported workflows switched on;
- unfinished runs keeping their status;
- import not one transaction;
- cleanup ignoring unfinished and uncertain runs;
- one retention setting for every category;
- no `secure_delete`;
- the log not checkpointed after deletion;
- a workflow with unfinished runs deleted;
- backup by file copy;
- the backup checksum not checked;
- restored unfinished runs not stopped for review;
- no safety copy.

## Other platforms

The `Gate 1 proofs` workflow ran the Node checks on GitHub-hosted machines on 14 December 2026: macOS (Darwin 25.6, arm64) and Windows Server (build 26100, x64), each with Node 24 and 22. **26 of 26 passed on all four.** The three "without it" checks gave the same result on every platform:
- with `secure_delete` off, the text stayed in the database file;
- the plain file copy had no table;
- SQLite's check alone accepted the damaged backup.

These are GitHub's machines, not the owner's (OQ-T2). The Chromium part runs here only. **Safari on the iPad and iPhone isn't tested:** export, import and deletion there need a device run (with G1-2 and G1-8).

## Findings

- **F1. Deleted IndexedDB data stays in the browser's own files for a while.** In Chromium, the text of a deleted workflow was still in the IndexedDB log file after deletion and after closing the browser (`observations` in the Chromium evidence). The app can't overwrite it; the browser compacts it later. So the PWA can only claim "deleted from NEXUS", never "erased from this device". Safari keeps IndexedDB in SQLite, and whether it overwrites freed space is untested (device run).
- **F2. A checksum isn't a signature.** It catches damage, but anyone who edits a package can recompute it. That's acceptable while a package can't carry credentials, permissions or runnable work, and imported workflows arrive switched off for the user to review. If packages are ever shared between people, or must be proved to come from the user's own device, they need a signature, for example with the G1-6 device key. That is Open.
- **F3. Stripping by field name is a stand-in.** It can miss a secret stored under an unexpected name, or remove a legitimate field that happens to be called `token` or `grants`. The real list should come from the node manifests, which mark secret fields (connector spec). The secret-shape check on import is a second layer, not a guarantee.
- **F4. Backups need their own checksum, and must not be file copies.** SQLite's integrity check missed damaged bytes in a data page, and a plain copy of the database file in WAL mode lost committed data. `VACUUM INTO` (or SQLite's backup API) plus a checksum worked. Encryption (OQ-D10) would add authentication on top.
- **F5. `secure_delete` and a WAL checkpoint are needed for deletion to mean anything in the store's files.** Both cost some write time, which wasn't measured. Free space on SSDs, file-system snapshots (Time Machine, APFS snapshots, Volume Shadow Copy) and the OS swap are outside the app's reach. The privacy center must say so (security spec §13; database spec §10).
- **F6. Restore can lose work done after the backup.** The preview lists it, and the store from before the restore is kept as a safety copy. How long to keep that copy is Open (OQ-D8).
- **F7. Defaults.** Here "keep forever" is the default and the user sets periods. Every default and period stays Open (OQ-D8). Workflow versions kept (W-6) weren't tested.

## Classification

- **Node worker, Linux, macOS and Windows (GitHub-hosted):** **Pass for the candidate tested,** for export and import, retention, deletion from the store, and a consistent snapshot with a safe restore preview. Evidence only: the format, the numbers and the deletion mechanics stay Open (OQ-D8), and findings F1 to F7 go to them.
- **Browser export format, Chromium:** **Pass** for interchange with the Node worker, all-or-nothing import, and the same refusals.
- **Backup as a product feature:** **not passed and not testable yet.** It stays blocked by the encryption and key-recovery design (OQ-D10; Section J).
- **Not tested:** Safari on the iPad and iPhone; real backup destinations; the owner's hardware (OQ-T2).
