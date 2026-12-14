# Gate 1 proof G1-11, backup part: backup encryption and key recovery

**Proof code only.** It isn't product code and selects nothing: algorithms, the code format, destinations and every number stay Open (OQ-D10, OQ-S8). It tests one **candidate** for the owner's choices of 14 December 2026, **1A, 2A and 3A** (D-068), from the options paper [`NEXUS-BACKUP-ENCRYPTION-OPTIONS.md`](../../docs/NEXUS-BACKUP-ENCRYPTION-OPTIONS.md):
- **1A:** a backup is locked with a public key that every device keeps. Only the user's backup code opens it.
- **2A:** only the backup code opens a backup; no device keeps it.
- **3A:** the backup code is separate from the device recovery code (D-064).

It builds on the device list of G1-6 (D-064) and the store snapshot and restore path of G1-11 ([`../g1-11-data-lifecycle`](../g1-11-data-lifecycle/README.md)). Synthetic data and test codes only. No network and no new dependency: Web Crypto only, in Node and the browser.

## The candidate (Proposed; ASSUMPTION where marked)

- **Keys.** The backup key pair is ECDH P-256. Devices keep the public half and its short fingerprint.
- **Encryption.** Each backup gets a fresh AES-256-GCM key, made from a one-time ECDH exchange with that public key and HKDF-SHA-256 (the shape of HPKE). **ASSUMPTION:** these algorithms. P-256 matches the passkeys (D-064 4A).
- **The backup code** is the private half, written as 55 characters (Crockford base32 with a 2-byte checksum), in groups of 4. **ASSUMPTION:** the format. Words are the Open alternative.
  - It is forgiving about case, spaces and look-alike letters. A typo is caught as a typo.
  - It is held in memory for a restore and then dropped.
- **Signing.** Each backup is signed by the device that made it, with its G1-6 key. The signature and the encryption both cover the label (format, version, environment, time, device, which code, size). Nothing else is outside the encryption.
- **Restore refuses** a backup that is changed or cut off, unsigned, from a device not on the list, from another NEXUS environment, of a newer format, or dated after its device was removed.
  - A backup from a device removed **later** opens, with a warning. After losing every device, all old backups are from removed devices.
- **Choosing a restore point:** restore offers the newest backup that checks out, and says why others were skipped (Approved T63).
- **Restore** then goes through the G1-11 path: preview, safety copy, and unfinished runs waiting for review.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-11, backup encryption (D-068) |
| Date | 14 December 2026 |
| Approved by | Product owner, 14 December 2026 ("use the first one and most compatible and safest": 1A, 2A, 3A; D-068) |
| Environment | Linux x64 container, Node v24.24.0 and v22.23.5; Chromium from the machine's Playwright (headless). GitHub-hosted macOS and Windows: see "Other platforms" |
| Run | `node run.mjs` (Node; `evidence-node<major>-<platform>.json`) and `node browser.mjs` (Chromium; `evidence-chromium-linux.json`). Mutation check: `python3 mutate.py` |
| Result | **Node: 12 of 12** on both versions, on Linux, macOS and Windows. **Chromium: 5 of 5.** |

| Check | Result |
|---|---|
| A backup is made with the public half alone | Pass |
| Nothing a device stores opens a backup (2A) | Pass: the stored public key and fingerprint are both refused as codes |
| Without the code nothing is readable | Pass: no workflow name in the file, while the plain snapshot has it. The label holds only time, device, code, size and what decryption needs. |
| The right code opens it | Pass: identical bytes. Lower case, spaces and look-alike letters work too. |
| Another code and a typo | Refused as "needs the code ending …" and "a character is wrong" |
| Bad backups, 9 kinds, with the right code | All refused: a changed byte, cut off, time or size changed on the label, a device not on the list, a claim that another device made it, no signature, another environment, a newer format |
| Restore point | The newest good backup was offered; a relabelled one and a planted one were skipped, with reasons |
| A device removed later | Its earlier backup opens with a warning; one dated after its removal is refused |
| **Every device lost** | After recovery with the device code (D-064), old backups open with the **unchanged** backup code (3A) |
| A new backup code | Each backup needs the code it was made for, and the list says which |
| Restore through G1-11 | Preview first; the run unfinished in the backup waits for review |
| **Chromium** | A backup made in Node opens in the browser, and one made in the browser (public key only) opens in Node. Wrong code, changed byte and unknown device are refused with the same reasons. **After opening backups, browser storage is empty:** no localStorage, sessionStorage, IndexedDB, cache or cookie. |

**Timing (observation, a 20 MB backup):** Node took about 3 s to make it and 5 s to open it; Chromium about 2 s and 3 s. Most of the time goes to the proof's JSON and base64 container, not the encryption. A binary format would be faster. The iPad needs its own measurement.

### Mutation check (`mutate.py`)

Each safeguard was broken in a temporary copy. **9 of 10 were caught** by the Node checks:
- the signature not checked;
- the label unprotected, in both signature and encryption;
- unknown devices accepted;
- a time after removal accepted;
- the removed-device warning dropped;
- another environment accepted;
- a newer format not recognised;
- the code's checksum not checked;
- the oldest backup offered first.

**Not caught: removing the check that the code matches the backup.** Both Node and Chromium already refuse the mismatched key when the code is turned into a key, with the same "wrong code" result. So that check is a second layer on these engines. Safari's behaviour is untested, so the check stays.

## Other platforms

The `Gate 1 proofs` workflow ran the Node checks on 14 December 2026, on GitHub-hosted macOS (arm64) and Windows Server (x64) machines with Node 24 and 22. **12 of 12 passed on all four.** These are GitHub's machines, not the owner's (OQ-T2).

**The iPad and iPhone run is outstanding.** It needs:
- signing a backup with the passkey and Face ID (4A);
- handing the file to Files through Save File;
- restoring with the code typed in;
- timing for a realistic store.

## Findings

- **F1. A lost backup code means lost backups.** That's the cost of 2A: nobody else can open them, NEXUS included. The setup screen must say so plainly, and check that the code was saved, for example by asking for a few characters back.
- **F2. A device removed for being stolen can still make backdated backups** that pass the time check, if the thief can use its key. On the iPad, the key is a passkey behind Face ID, which limits this. Restore shows which device made each backup and warns about removed ones, and a restore never runs anything by itself. Stopping backdating fully would need a trusted time source, which is Open.
- **F3. The label shows when a backup was made, which device made it, and its size.** Restore needs these to choose without the code. Everything else is encrypted.
- **F4. Making a backup on the iPad will ask for Face ID,** because the signature uses the passkey. That's fine for backups you start yourself. Automatic backups on the iPad aren't possible anyway (C-101, C-103).
- **F5. Rotating the code doesn't re-lock old backups.** Old backups still need the old code. If an old code may have leaked, the safe step is a fresh full backup under the new code, then deleting the old backups at their destination.

## Classification

- **Node worker (Linux, and GitHub-hosted macOS and Windows) and Chromium: Pass for the candidate tested,** for choices 1A, 2A and 3A. Evidence only: algorithms, the code format, destinations and every number stay Open (OQ-D10, OQ-S8), and findings F1 to F5 go to the design.
- **Not tested:** Safari on the iPad and iPhone (passkey signing, Save File, timing); real backup destinations; the owner's hardware (OQ-T2).
- **Backup as a product feature** still needs its destinations, schedule and retention designed (options paper §6), and a security review.
