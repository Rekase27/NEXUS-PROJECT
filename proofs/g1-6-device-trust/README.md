# Gate 1 proof G1-6: device sign-in and pairing

**Proof code only.** It isn't product code. It tests the four directions the product owner chose on 14 December 2026 (D-064):

- **1A.** One shared, signed list of trusted devices, kept on every device.
- **2A.** Approval by QR code plus matching words on both screens.
- **3A.** A recovery code made at setup.
- **4A.** The iPad and iPhone app's device key is a passkey, unlocked with Face ID.

It selects no protocol, algorithm, transport or number (security spec §7.3, OQ-S2, OQ-S8). Detailed rules come from the options paper ([`docs/NEXUS-DEVICE-TRUST-OPTIONS.md`](../../docs/NEXUS-DEVICE-TRUST-OPTIONS.md) §3) and stay **Proposed**. Synthetic devices and keys only, no network, no dependency: Web Crypto in Node and the browser.

## Files

| File | What it is |
|---|---|
| `trust.mjs` | The candidate: the signed device list, the pairing exchange, the recovery code, and checking passkey (WebAuthn) signatures. The same file runs in Node and in the browser. |
| `run.mjs` | 33 checks in Node. Evidence in `evidence-node<major>-<platform>.json` |
| `mutate.py` | Breaks each safeguard in a copy and confirms a check fails |
| `index.html`, `app.mjs`, `style.css`, `manifest.webmanifest` | The passkey test page for the iPad and iPhone (choice 4A) |
| `smoke.mjs` | Runs the page in Chromium with a virtual passkey device (`node smoke.mjs`) |

## The candidate (Proposed; ASSUMPTION where marked)

- **The list.** Each change is a signed entry: genesis, add, remove or recover. An entry links to the one before it and is bound to one NEXUS environment.
  - An entry counts only if its signer was trusted at the entry it builds on.
  - The list is worked out from whatever entries a device has received, in any order and with duplicates.
  - **Forks:**
    - both branches are merged;
    - a removal on either branch applies;
    - additions signed by a device removed on another branch are dropped, with everything that depends on them;
    - a device can't remove the last other device without the recovery code, on one branch or spread across several.
- **Pairing.** The new device shows a QR code holding its public key, a one-time secret, the access it asks for, and an expiry (**ASSUMPTION: 5 minutes**).
  - The trusted device scans it and sends its own public key.
  - The new device proves it holds its key by signing a challenge.
  - Both screens show 4 words (**ASSUMPTION:** from a 64-word list, so 24 bits) worked out from the secret and both public keys.
  - Pairing grants membership only. Running workflows is a separate permission (D2).
- **Recovery.** The genesis entry names a recovery key. The recovery key can sign one "recover" entry, which:
  - adds one device;
  - can remove the lost ones;
  - names a new recovery key.

  The old recovery key then stops working. If one recovery key is used twice on different branches, both uses are refused and flagged.
- **Staleness.** A device refuses requests from other devices once its list hasn't been confirmed with another device for a set time (**ASSUMPTION: 24 hours**).
- **Algorithms.** ECDSA P-256 with SHA-256 (**ASSUMPTION**; it's the algorithm Apple's passkeys use). Device keys are created non-extractable.
- **What the AI sees.** Device names and status only (D5).

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-6: device sign-in and pairing, the Node part and the page logic |
| Date | 14 December 2026 |
| Approved by | Product owner: D-063 ("start the device sign-in design options") and D-064 ("take all four recommendation") |
| Environment | Linux x64 container, Node v24.24.0 and v22.23.5; Chromium (Playwright) with a virtual passkey device. Also GitHub-hosted machines, 14 December 2026 (not the owner's hardware): macOS on arm64, Windows Server 2025 on x64, and Ubuntu on x64, each with Node v24.24.0 and v22.24.0: 33 of 33 on every one |
| Result | **33 of 33** Node checks; **10 of 10** page checks; **17 of 17** mutations caught |

| Area | Checks (all pass) |
|---|---|
| Setup | The first device is trusted and the list names a recovery key; private keys can't be exported |
| Pairing | Same 4 words on both screens, with proof of key; added to the list after confirmation, with membership only. A swapped connection shows different words. A device without the QR code's key is refused. A code works once, expires, and is refused in another environment. |
| List refusals | Unknown signer; changed entry (bad signature); more than membership; another environment; missing earlier entry. Receiving entries again changes nothing. |
| Removal | Requests from a removed device are refused. A stale list refuses all requests from other devices. Additions by a removed device on an old branch are dropped, with everything that depends on them. |
| Forks | An addition and a removal on different devices both apply. The result is the same in any arrival order. |
| Compromised device | Can't remove the last other device, either directly or one device per branch |
| Recovery | Adds exactly one device and removes the lost ones; the old code stops working; a code used on two branches is refused and flagged; the recovered device works |
| Passkey signatures (software stand-in) | Verify against the list. Refused: a signature reused for another request, one made without Face ID, and one made for another website. |
| AI view | Names and status only, no keys |
| Page, Chromium (virtual passkey) | Creates a passkey and keeps only its ID and public key; signs a list entry, which verifies, while a changed copy is refused; after a reopen it signs again and storage holds only the ID and public key; the sync check reports correctly; the report has no key; no passkey is created without user verification; no script errors |

### Mutation check (`python3 mutate.py`)

Each of these was broken in turn, and each made at least one check fail:

- signature checks, and the passkey's Face ID flag, challenge and website checks;
- the environment check, and the membership-only rule;
- the fork rule for removed signers, the last-device rule, and the one-device-per-branch rule;
- recovery reuse on two branches, and the old recovery key;
- the pairing words including the trusted key, one-time codes, code expiry, and the proof of key;
- the staleness limit, and non-extractable keys.

## On the iPad and iPhone (choice 4A): to do

Choice 4A holds only if passkeys work in the home-screen app (D-064). The page is at `https://rekase27.github.io/NEXUS-PROJECT/proofs/g1-6-device-trust/`, and its four steps are:

1. create the test passkey;
2. sign a device-list entry with Face ID;
3. close and reopen the app, then sign again and list browser storage;
4. on the other device, see whether Apple synced the passkey.

The test passkey is for `rekase27.github.io`, the shared origin. That's fine for synthetic data. Real use waits for the own origin (D-050). Delete the test passkey afterwards in Settings → Passwords.

### iPad run, 14 December 2026 (owner's device)

The home-screen app reports itself as "Macintosh … Version/27.2 Safari", as iPadOS does in desktop mode. The report covers the session after the reopen, because the app's log starts fresh when it opens. Step 1 was done earlier: the app found its stored test passkey.

| Step | Result |
|---|---|
| 1. Create the passkey | Done; the reopened app found it stored |
| 3. After closing and reopening | **Pass.** The passkey signed a device-list entry with Face ID or the passcode, the signature verified, and a changed copy was refused. Browser storage held only the ID and public key (`credId, pub, rpId, origin, created`), and IndexedDB was empty. The passkey is in a synced keychain (iCloud Keychain). |
| 4. Run on the same device | The first attempt was cancelled. The second offered and used this device's own passkey (ID `OOAugXpU…`), so it reported "same device" as designed. The sync check has to run on the iPhone. |

### iPhone run, 14 December 2026 (owner's device): the sync check

The check ran in a Safari tab on iOS 18.7, not the home-screen app. Passkeys belong to the keychain, not to the app, so the tab gives the same answer.

| Step | Result |
|---|---|
| 4. Look for a synced passkey | **Synced.** No passkey had been created on the iPhone, but iOS offered the one created on the iPad (same ID, `OOAugXpU…`), and it was used. Its synced-keychain flag was set. |
| Storage | Nothing for this page in browser storage. One IndexedDB database, `nexus-g1`, was listed: it belongs to the earlier G1-2/G1-8 storage proof on the same origin (C-116), not to this page. |

So Apple syncs the device passkey across the owner's Apple devices through iCloud Keychain, as D-064 expected and accepted. The device list should therefore show the passkey as "your Apple devices" (finding F6).

## Findings

- **F1. The words catch a swapped connection, not a tricked user.** If someone persuades the user to scan the attacker's own code and approve it, the words match on both of the attacker's screens. Two mitigations stay important: the approval screen tells the user to approve only a device they're holding, and every device is told when one is added (options paper §2; threat model TM-13).
- **F2. A stale device stops accepting work, not running its own.** The time limit (24 h assumed) trades safety for availability. A device that's been offline longer must reach another device before it takes work from others again.
- **F3. Recovery-code reuse locks recovery until the user acts.** Both uses are refused, so if an attacker has the old code and races the user, neither wins, and the conflict is shown to the user.
- **F4. A removed key never comes back.** Re-pairing a removed device needs a new key. That is the safe default; it should be stated in the user interface.
- **F5. One compromised device can't empty the list, but two could.** The rules stop a single device from leaving itself alone. Two compromised devices together aren't covered. Several approvals for high-impact changes stay Open (security spec §7.3).
- **F6. Passkey signatures carry Apple's sync flag.** The page reports whether a passkey is in a synced keychain. That lets the device list show "your Apple devices" honestly when 4A applies (D-064).

## Classification

- **Node and page logic:** **Pass for the candidate tested,** in the Linux container, on GitHub-hosted macOS, Windows and Ubuntu, and in Chromium. The protocol stays Open until the security review.
- **Choice 4A on real devices:** **iPad: Pass** (14 December 2026): the passkey works in the home-screen app, survives closing and reopening, and needs Face ID; nothing secret is in browser storage. The passkey is in iCloud Keychain, so Apple may sync it, as D-064 accepted. **iPhone sync check, 14 December 2026:** the iPad's passkey was offered and used on the iPhone, so Apple synced it. **D-064's condition for 4A is met.**
- **Not covered:** the transport between devices; real cameras and QR scanning; macOS and Windows key stores (OQ-T2); a server's typed-code path on real hardware; several approvals.
