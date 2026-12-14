# NEXUS backup encryption and key recovery: design options (OQ-D10)

**Status: Draft options paper, 14 December 2026 (D-067). The owner chose 1A, 2A and 3A on 14 December 2026 (D-068).** Those three choices are now approved directions. The detailed rules under them stay Proposed until the proof ([`proofs/g1-11-backup-crypto`](../proofs/g1-11-backup-crypto/README.md)) and a security review. The paper itself decides nothing. It sets out choices for the product owner on how NEXUS backups are encrypted and how they can still be opened after a loss. The owner asked for it on 14 December 2026. Backup can't be built until these are designed and approved:
- Section J: "Encryption/key recovery must be designed and approved before backup implementation";
- database spec §11.2;
- security spec §11.1.

The choices the owner makes are recorded as decisions. The details then go to a proof and a security review before anything is built (Level 3 approval; OQ-S8).

**Labels:** **Approved** means already decided by the owner, with the source named. **Proposed** means recommended here and not yet decided. **Open** means not decided, and this paper doesn't settle it.

## 1. What is already decided (Approved)

From the Notion Master Handover, Section J and Group S (11 December 2026):
- Backup is **optional, separate from sync,** and goes to **user-owned destinations** where supported, such as iCloud Drive, OneDrive or your own server. Restore shows **a preview first**.
- **Encryption and key recovery must be designed and approved before backup is built.**
- **Credentials, trust secrets and active run ownership** are never in ordinary backups (security spec §6.1).
- **No universal deletion guarantee.** Deleting data from NEXUS doesn't reach backups already made; NEXUS says so.

From the backup and recovery behaviour approved on 10 December 2026 (EX-02 T61 to T64). These were written for cloud data and apply here by the same rule:
- Say what is covered and when the last good backup was. Never imply data is backed up without evidence.
- Let the user see the available restore points and **what will be replaced, kept or lost** before restoring. Keep newer data where possible.
- **A restore never runs workflows, changes permissions, moves credentials or causes side effects by itself.**
- **Check a backup before trusting it.** Prefer the newest good one, and fall back to an older good one. If none can be checked, stop and explain.
- Don't silently bring deleted data back into use.

From device trust (D-064): each device has its own signing key, and there is one shared, signed list of trusted devices. A recovery code, made at setup, can add one device when every device is lost; it is then replaced.

From the PWA rules: **no secrets in the PWA's browser storage** (engineering rules §8.5). The iPad and iPhone app can't run in the background (C-101, C-103).

From the G1-11 proof (14 December 2026):
- a consistent snapshot of the store works on Linux, macOS and Windows;
- **SQLite's own check missed damaged bytes, while a checksum caught them;**
- a plain file copy lost data.

## 2. What encryption must protect against

**In scope.** Someone who gets the backup file but not your devices:
- the storage provider (Apple, Microsoft, Google, a hosting company);
- someone given a shared link by mistake;
- a lost USB stick;
- someone who breaks into the cloud account.

They must not be able to read it. They also must not be able to change it, or plant a fake one, without NEXUS noticing.

**Out of scope:** malware running on an unlocked, trusted device. That device can read the live data anyway (threat model T14).

## 3. The choices for the owner

Three choices, each with a recommendation. The detail is in §4.

### Choice 1. How a backup is locked

| Option | In plain words | Good | Bad |
|---|---|---|---|
| **1A. A lock anyone of your devices can close, but only your backup code opens (Proposed, recommended)** | NEXUS makes a key pair once. The "closing" half is public and stored on every device. The "opening" half becomes your **backup code**. Any device can make a backup with the closing half alone; opening one needs the code. | **The iPad app can make backups without holding any secret,** which fits the no-secrets-in-browser rule. Nothing to type for each backup. A stolen device can't open old backups. | Every restore needs the backup code. Lose the code and the backups can't be opened by anyone (Choice 2). |
| 1B. A password you choose | Each backup is locked with a key made from a password you pick. | Familiar. | The iPad app can't keep the password, so you would type it for **every** backup. A weak password can be guessed offline by whoever has the file. Forgotten password = backups lost. |
| 1C. No NEXUS encryption; trust the destination | Rely on the storage service's own protection, for example iCloud Advanced Data Protection or an encrypted server disk. | Nothing to keep safe. | Many destinations can read your files, and not every user turns on the strong setting. NEXUS can't check it. It doesn't meet "designed and approved encryption" for every destination. |

### Choice 2. Who can open a backup

| Option | In plain words | Good | Bad |
|---|---|---|---|
| **2A. Only the backup code (Proposed, recommended for now)** | The opening key exists only as the code you save, in a password manager or on paper. Devices never keep it. | Smallest exposure: no device holds it, so losing a device never exposes your backups. Simple to explain. | Every restore needs the code. If the code is lost, the backups are lost. NEXUS reminds you to check it is saved, and can make a new code for future backups. |
| 2B. The code, plus your trusted computers or server | A Mac, PC or your own server also keeps the opening key in its secure storage, so it can restore without the code. | You can restore from that machine without finding the code. | Anyone with that unlocked machine can open every backup. You have no computer yet (D-018), so this would come later. It can be added to 2A then, without changing old backups. |

### Choice 3. One recovery code, or two

You already chose a device recovery code (D-064, 3A).

| Option | In plain words | Good | Bad |
|---|---|---|---|
| **3A. Two separate codes, shown together in one "recovery kit" (Proposed, recommended)** | Setup shows one page with two codes: one to recover devices, one to open backups. You save the page once. | Recovering your devices replaces the device code, as agreed in D-064, without making old backups unreadable. A leak of one code doesn't give away the other. | Two codes on the page instead of one. |
| 3B. One code for both | One code both adds a device and opens backups. | Only one thing to keep. | When the code is replaced after a device recovery, backups made before that still need the **old** code, so you would have to keep every old code. One leak gives away both. |

**Proposed in all cases:** NEXUS suggests saving the kit in a password manager, and asks you to type back a few words to show it was saved.

## 4. Detail behind the options (Proposed unless marked)

### 4.1 How a backup is locked (Choice 1A)

- **Per backup:** a fresh random key encrypts the backup with AES-GCM, which also detects any change. That random key is then locked with the public "closing" key, using ECDH on P-256 with HKDF, as in standard public-key encryption (HPKE).
- **Same curve as the device keys:** P-256 is the curve the passkeys use (D-064, 4A). Web Crypto offers all of this in Safari, Chromium and Node, so no new dependency is needed. The exact algorithms stay Open (OQ-S8).
- **Signed by the device that made it:** each backup is also signed with that device's own key from the trusted list. Restore refuses a backup that is unsigned, signed by a device that wasn't trusted when it was made, or changed. Without this, anyone who learned the public closing key could plant a fake backup.
  - On the iPad and iPhone, signing uses the passkey, so making a backup asks for Face ID. That fits manual backups.
- **The outside label** says only what restore needs to choose a backup: the format version, the time, the device and the size. Workflow names and anything else are inside the encryption. The size and time stay visible; that's unavoidable.
- **What's inside:** the store's snapshot, made with `VACUUM INTO` as in G1-11, with a checksum. Credentials, device-trust secrets and run ownership are left out (security spec §6.1).

### 4.2 The backup code

- It is the private "opening" key, written as words or a QR code. The format is Open, for example 24 words.
- **Shown once, at setup** (or when backup is first turned on), as part of the recovery kit (Choice 3).
- **A new code:** you can ask for one at any time, for example if the old one may have leaked. New backups use the new code. **Old backups still need the old code.** NEXUS says so, lists which backups need which code, and can offer to make a fresh full backup under the new code.
- **Lost code:** every backup locked with it is unreadable by anyone, NEXUS included. That is the price of encryption nobody else can open. NEXUS says this plainly when you turn backup on.

### 4.3 Restore

These rules follow Approved T62 and T63:
1. NEXUS lists the backups it can see, with time, device and whether each was checked.
2. You pick one and enter the backup code.
3. NEXUS checks the signature, decrypts, and verifies the checksum and SQLite's integrity. A bad backup is refused, and an older good one is offered.
4. **Preview:** what comes back, what is lost since then, which runs will stop for review, and what isn't restored (credentials, device trust, ownership). This is as built in the G1-11 proof.
5. On confirmation, the current store is kept as a safety copy. Every run unfinished in the backup waits for review, and nothing runs by itself (G1-10, G1-11).
6. Data deleted after the backup was made comes back only if you confirm it in the preview (T64).

### 4.4 The iPad and iPhone app

- Making a backup needs no secret, only the public closing key and a Face ID signature (Choice 1A).
- The app can't write to iCloud Drive in the background (C-101, C-103). **Proposed:** a backup is made when you tap Back up, or when the app is open. It is handed to Files through **Save File** (D-038), and the app reminds you when the last backup is old.
- **Restore holds the opening key in memory only,** for the restore, and then forgets it. It is never stored.

## 5. What a proof would test, once the owner chooses

All with synthetic data and test codes, in Node and Chromium, plus the iPad and iPhone for Face ID signing and Save File:
- A backup can't be read without the code; the wrong code is refused.
- One changed byte, a cut-off file, a swapped label and a backup signed by an unknown or removed device are each refused. An older good backup is offered instead.
- A device holds nothing that opens a backup (Choice 2A). Nothing secret is in browser storage, before or after a restore.
- After a new code is made, old backups need the old code and new ones the new code; the list says which.
- Recovering devices with the device code (D-064) leaves backups readable (Choice 3A).
- Restore preview, safety copy and review of unfinished runs, as in G1-11.
- Timing on the iPad for a store of realistic size. The numbers stay Open.

## 6. Not covered here (Open)

- **Destinations:** which services, how NEXUS finds and lists backups there, and the sign-in to each.
- How often backups are made, how many are kept, and when old ones are deleted (T61; OQ-D8).
- Backup of a user-owned server, which may use its own tools.
- Sync (Section J): a separate design.
- Encryption of the live store on each device, as distinct from backups (OQ-S8).
