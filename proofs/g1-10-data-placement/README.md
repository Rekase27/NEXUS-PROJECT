# Gate 1 proof G1-10: data placement (Node worker)

**Proof code only.** It isn't product code and selects nothing: the data location (OQ-D3), backup, encryption and sync designs (OQ-D10) stay Open. It tests one **candidate** for the approved rules:
- **Sync, backup and ownership are separate.** Copying records never moves authority (architecture §15; Handover Section J).
- **Credentials, trust secrets and active execution ownership never sync** (database spec §11.3).
- **Exports never contain credentials, private keys, pairing secrets or device-trust material,** and importing never transfers active run ownership or grants permissions (§11.1).

It builds on the approved ownership mechanism (D-056) and the device identity of G1-6 (D-064). Synthetic data only, no network, no new dependency (`node:sqlite`, D-051).

Started on 14 December 2026 at the owner's request ("continue", D-065).

## The risk

The first release has no sync of its own, but the user's machine may copy NEXUS's data folder anyway:
- a sync tool (iCloud Drive, OneDrive, Dropbox, Google Drive) replicates it to another computer, or brings back an older version;
- a backup is restored;
- the user moves the folder to a new machine.

A copy carries the run journal. If the copy runs the same waiting or interrupted work as the original, a side effect happens twice, such as a payment, an email or a file write. The D-056 lock doesn't help, because it guards one folder, not its copies.

## The candidate (Proposed; ASSUMPTION where marked)

1. **The store records its owner device** (the G1-6 device ID) beside the D-056 generation. It also keeps a **change counter** that advances with every journal write.
2. **Each device keeps a high-water mark for each store, outside the data folder,** in device-local storage. That storage is **ASSUMPTION:** the OS keychain or an app-private folder that sync tools don't copy; a plain folder in this proof. The mark is the highest generation and change count the device has seen.
3. **On opening, the store is classified:**
   - **ok:** owned by this device and not older than its mark. It runs normally.
   - **foreign:** owned by another device, so it's a copy.
   - **rolled back:** owned by this device but older than its mark, so it's a restored backup or an older copy brought back.
   - **unverified:** owned by this device, but the mark is gone (for example, after a reinstall).

   Anything but "ok" is **read-only** and runs nothing.
4. **Adopting.** The user can adopt the store. It then becomes this device's, and **every unfinished run, waiting ones included, stops for review** ("needs attention", with the reason). Nothing that may already have run elsewhere, or since, runs again by itself.
5. **Credentials stay on the device.** The store holds only a reference, such as `cred:ai`. The secret is looked up in device-local storage when a run needs it.
6. **Export and import.** An export carries workflows and finished history only. Unfinished runs are marked "not finished when exported", and workflows are marked as needing a credential. Imported history can't run, and an imported workflow has no credential until the user adds one.
7. **Sync folders are spotted.** Opening a data folder inside a sync tool's folder can be warned about or refused. The list of folders is an **ASSUMPTION**:
   - iCloud Drive;
   - `~/Library/CloudStorage` (OneDrive, Dropbox, Google Drive and Box on macOS);
   - Dropbox, Google Drive and Box home folders;
   - OneDrive on Windows.

   The real path is resolved first, so a link doesn't hide one.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-10: data placement, Node worker |
| Date | 14 December 2026 |
| Approved by | Product owner, 14 December 2026 ("continue", D-065) |
| Environment | Linux x64 container, Node v24.24.0 and v22.23.5. GitHub-hosted macOS and Windows: see "Other platforms" |
| Run | `node run.mjs`; evidence in `evidence-node<major>-<platform>.json`. Mutation check: `python3 mutate.py` |
| Result | **23 of 23 checks pass** on both Node versions |

| Scenario | Result |
|---|---|
| **1. A sync tool copies the folder to another device,** with one run done, one in flight and one waiting | The copy is "foreign": it runs nothing and takes no new work. The original carries on. After adoption, the in-flight and waiting runs need attention. **Each side effect happened once across both devices.** |
| **2. A backup restored on the same device,** taken with a run in flight, or with one waiting, which then ran | "Rolled back": it runs nothing. After adoption the run needs attention, and its side effect happened once. |
| **2b. A live backup copy,** taken while the app ran, with more work afterwards in the same session | "Rolled back". Only the change counter catches this, because the generation is the same. |
| **3. A sync tool brings back an older database file** (without its WAL file) | "Rolled back" |
| **4. The device's own record is lost** (reinstall) | "Unverified": it runs nothing; after adoption, its waiting run is reviewed and not run |
| **5. Normal restarts** | "ok": waiting work runs, and an interrupted run waits for approval as usual (execution spec §11) |
| **6. Credentials and export** | The run got its credential from the device. The data folder (database, WAL, lock) holds no trace of it. The export has no credential, credential reference, device ID or ownership. Importing an export taken mid-run runs nothing, and the workflow needs its credential again. |
| **7. The shared device list (G1-6)** | No private key and no pairing secret in it |
| **8. Sync folders** | iCloud Drive, a CloudStorage OneDrive folder, Dropbox, and OneDrive on Windows (both name forms) are spotted; ordinary app folders aren't. A data folder reached through a link into Dropbox is spotted too. |

### Mutation check (`mutate.py`)

Each safeguard was broken in a temporary copy, and **all 10 were caught**:
- the whole guard;
- foreign-copy detection;
- rollback detection;
- lost-record detection;
- the change counter, caught by 2b only;
- adoption leaving waiting runs runnable;
- a credential cached in the store;
- the credential reference in the export;
- import leaving unfinished runs runnable;
- links not resolved.

## Other platforms

The `Gate 1 proofs` workflow runs this proof on GitHub-hosted macOS and Windows machines with Node 24 and 22. The results are recorded in the pull request.

## Findings

- **F1. Adoption costs the user a review.** After a copy or restore, every unfinished run needs the user's decision, even ones that never ran anywhere. That's the safe default, because NEXUS can't know what the other copy did. The review screen should say where the copy came from and when.
- **F2. The high-water mark must live where sync tools and backups don't reach.** If it is backed up and restored together with the store, a rollback looks normal. On macOS and Windows, the keychain or credential store is the natural place, but whether those are backed up (an iCloud Keychain sync, a Windows profile backup) needs checking per platform (OQ-D3, OQ-T2).
- **F3. Losing the device-local record forces adoption.** A reinstall that keeps the data folder but loses the keychain entry marks the store "unverified". This is safe but noticeable, and the message should explain it.
- **F4. A write per commit outside the store.** The mark is updated after every journal write. The proof accepts the cost. The product could update it less often, for example only on run-state changes, if the cost matters, as long as a run can't start without an update first.
- **F5. Sync-folder detection is a list, not a guarantee.** New tools and renamed folders get past it. It's a warning layer. The copy detection above is the real protection.
- **F6a. Links can hide anywhere in a path.** The first CI run failed on macOS, where the temp folder sits behind a link (`/var` → `/private/var`). The check resolved the home folder through the link but not a data folder that didn't exist yet, so nothing matched. The check now resolves the longest existing part of the path. The second run then failed on Windows, which writes paths with backslashes: the check compared them with forward-slash folder names. It now converts backslashes before comparing. Any product check that compares locations must handle both.
- **F6. The PWA is outside this proof.** Browser storage isn't copied by sync tools, but iOS backups and evictions are covered by G1-2/G1-8. The PWA's own export follows rule 6.

## Classification

- **Node worker, Linux:** **Pass for the candidate tested.** Evidence only: the data location, backup and sync designs stay Open, and findings F1 to F5 go to them.
- **Not tested:** real sync tools (iCloud Drive, OneDrive, Dropbox) on real machines; real keychain storage; the owner's hardware (OQ-T2).
