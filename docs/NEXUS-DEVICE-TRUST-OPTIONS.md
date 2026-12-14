# NEXUS device sign-in and pairing: design options (G1-6)

**Status: Draft options paper, 13 December 2026. The owner chose 1A, 2A, 3A and 4A on 14 December 2026 (D-064).** The four choices below are now approved directions. The detailed rules under them stay Proposed, and the protocol stays Open, until the G1-6 proof and the security review. This paper itself decides nothing. It sets out choices for the product owner on runtime identity, pairing and revocation (implementation plan G1-6; security spec §7 and OQ-S2), started at the owner's request (D-063). The choices the owner makes are recorded as decisions. The protocol details then go to a proof (G1-6) and a security review before anything is built (security spec §7.3; Level 3 approval).

**Labels:** **Approved** means already decided by the owner, with the source named. **Proposed** means recommended here and not yet decided. **Open** means not decided, and this paper doesn't settle it.

## 1. What is already decided (Approved)

All of these come from the Notion Master Handover, Group D (D1 to D5 and the follow-up decision) and Section C, 11 December 2026, as recorded in security spec §7.1.

- Every new device needs **explicit pairing and the user's confirmation**. Being on the same network never makes a device trusted.
- **An already trusted device may approve a new one**, through a short-lived, one-time, narrowly scoped challenge. The challenge is bound to the new device's identity and public key, the access it asks for, and the intended NEXUS environment.
- **Each device makes and keeps its own private key.** No private key or permanent sign-in credential is copied between devices.
- **Separate decisions:** pairing a device, signing in a user, trusting a runtime, allowing sync, and allowing a device to run workflows are all distinct. Pairing never lets a device run workflows or reach files or integrations by itself.
- Devices talk over **authenticated, encrypted** connections.
- **Revocation** stops future access, ends sessions, keeps the evidence, and reconciles work in progress. It can't take back data already delivered. NEXUS never claims it can erase data remotely.
- **No NEXUS-hosted identity service** is assumed. Anything used for identity must fit bring-your-own-infrastructure (BYOI, D-043) and local-first.
- **Device-trust material is kept out of AI context.** The AI sees only a minimal status, such as trusted, revoked or eligible (D5).
- **Platform secure storage is preferred where it exists.** Equal protection on every platform isn't assumed, and the PWA is judged separately (D4).
- **No secrets in the PWA's browser storage** (engineering rules §8.5; security spec Section H). The PWA moves to its own origin before it stores real data (D-050).

The design must also answer the risks listed in Group D (security spec §7.2; threat model TM-13):
- a compromised approving device;
- consent phishing and QR relay;
- one compromised device enrolling others in a chain;
- lockout when every trusted device is lost;
- revocation while a device is offline;
- treating an account login as device trust;
- platforms that store keys differently.

## 2. The choices for the owner

Four choices. Each has a recommendation. The detail behind each one is in §3.

### Choice 1. Where the list of trusted devices lives

| Option | In plain words | Good | Bad |
|---|---|---|---|
| **1A. A shared, signed device list on every device (Proposed, recommended)** | Every device keeps a copy of the same list of your trusted devices. A change, adding or removing a device, is valid only if a device already on the list signs it. Devices pass the newest list to each other. | Needs no NEXUS server and no always-on machine, so it fits BYOI and local-first. Works with only an iPad and an iPhone. Any trusted device can remove a lost one. | Changes take time to reach a device that's offline (Choice 1 rules below). More design and testing work. |
| 1B. One home device keeps the list | A chosen device, such as your own server or a Mac, holds the only real list. Other devices ask it. | Simple, with one place to remove a device. | Nothing can be paired or removed while that device is off. You have no desktop (D-018), and the iPad can't stay running in the background (C-101), so today the only candidate would be an optional server. It is also one device to attack. |
| 1C. Each device keeps its own list | Each pair of devices trusts each other separately. | Nothing to share. | Pairing every pair of devices, and removing a lost device from each one by hand. Doesn't grow. |

**Rules that go with 1A (Proposed):**
- A device that hasn't received a fresh list for a set time stops accepting work from other devices until it has. Its own local work carries on. The time limit is Open.
- Removals always win. If two devices change the list at the same time while apart, both changes are kept and any removal in either applies.
- Every device shows a notice when a device is added or removed.

### Choice 2. How you approve a new device

| Option | In plain words | Good | Bad |
|---|---|---|---|
| **2A. Scan a QR code, then check matching words (Proposed, recommended)** | The new device shows a QR code. You scan it with a device you already trust. Both screens then show the same few words, and you confirm they match on the trusted device. A server with no screen prints a pairing code in its setup page or terminal, which you type in, and then you check the words the same way. | Hard to trick: an attacker's relayed QR code shows different words. Follows the cross-device guidance in the Handover (RFC 10027). | One more step than typing a code. |
| 2B. Type a code only | The new device shows a short code. You type it on a trusted device. | Simplest. | Easier to phish: someone can send you their code and ask you to "enter it to fix something". RFC 10027 warns about exactly this. |

**Either way (Proposed):**
- The approving screen names the new device, its platform and what it asks for, before you approve.
- The code works once and expires within minutes. The time limit is Open.
- Approval may ask for Face ID or a passcode first.
- Pairing gives no permission to run workflows. That is a separate switch for each device (D2).

### Choice 3. What happens if you lose every trusted device

NEXUS has no account server, so there is no "forgot password" email.

| Option | In plain words | Good | Bad |
|---|---|---|---|
| **3A. A recovery code, made at setup (Proposed, recommended)** | When you first set up NEXUS, it shows a recovery code once. You save it in your password manager or write it down. If every device is lost, the code can approve one new device, and then you're shown a new code. | You can get back in without any server. | Whoever has the code can add a device, so it must be kept safe. If you lose it too, you're in 3B. |
| 3B. No recovery: start again | You set up a new NEXUS environment and bring your workflows back from an export or backup (G1-11). | Nothing extra to keep safe. | Device history and pairings are lost. Data not in a backup is gone. |

Both options work better with a second trusted device: an iPad and an iPhone together make a total loss less likely. **Proposed:** NEXUS suggests pairing a second device.

### Choice 4. How the iPad and iPhone app keeps its device key

This is where the approved rules pull against each other. A paired device needs a key that lasts between app launches, but the PWA may not keep secrets in browser storage (§1). The AI-key solution, memory only (D-059), doesn't work here. The device key must survive closing the app, or you would re-pair the iPad every time you open it, with another device to approve it each time.

| Option | In plain words | Good | Bad |
|---|---|---|---|
| **4A. A passkey, unlocked with Face ID (Proposed, recommended, if the proof passes)** | The app creates a passkey, the same technology websites use instead of passwords. Apple keeps the private key in the iPhone's or iPad's secure hardware and iCloud Keychain, never in browser storage. Each use asks for Face ID. | Nothing secret is in browser storage, so §8.5 holds. Another web page can't use the key silently. Uses Apple's secure storage, as D4 prefers. | Apple syncs passkeys across your Apple devices through iCloud Keychain, so your iPad and iPhone could hold the same key. That bends the "each device keeps its own private key" rule: Apple copies it, not NEXUS, and it never leaves your Apple account. It could mean the list shows "your Apple devices" rather than "this iPad". The owner must accept this. It also needs the PWA's own origin first (D-050), and a proof that passkeys work in the home-screen app. |
| 4B. A locked key in browser storage | The app makes a key that the browser lets it use but never read out, and stores it in browser storage. | Truly one key per device. No Face ID needed each time. | Breaks the "no secrets in browser storage" rule as written, so the owner would have to amend it for such keys. Any page on the same origin could use the key, though not copy it, until the own origin exists (D-050). iOS may delete browser storage (G1-2), and then the device must be paired again. |
| 4C. The app is never a trusted device | The iPad and iPhone only view things and approve requests, and they don't take part as devices. | No rule changes. | The iPad can't approve new devices or remove a lost one. With no desktop, nothing could, so this doesn't work for you today. |

## 3. Detail behind the options (Proposed unless marked)

### 3.1 The signed device list (Choice 1A)

- Each change to the list is an entry: add a device, remove it, change what it may do, or replace the recovery code. The entry carries:
  - the new device's public key and name;
  - the access it asks for;
  - the environment;
  - the time;
  - a link to the previous entry;
  - the approving device's signature.
- A device accepts an entry only if:
  - its signer was trusted at the entry it links to and hasn't been removed;
  - the signature is valid;
  - the entry wasn't seen before.
- **Forks.** Two devices may add entries while apart. Both branches are merged. A removal in either branch applies to both. An addition signed by a device that was removed in the other branch is dropped.
- **Freshness.** A device records when it last confirmed the newest list with another device. Past the limit, it refuses assignments and requests from other devices (fail closed, Group D risk 5) and shows why. The limit is Open.
- **Ownership is separate.** The list says who is trusted, not who coordinates or runs work. Coordinator authority and the D-056 generations stay separate (architecture §15.1). The list could later carry the coordinator's generation, but that is a Gate 4 design question (Open).
- **Removing the last other device.** A compromised device could try to remove every other device. **Proposed:** removing the last other trusted device needs the recovery code. This is to be tested in the proof.

### 3.2 The pairing exchange (Choice 2A)

1. The new device makes its key pair locally and shows a QR code. The code holds a one-time pairing secret, its public key, its name, its platform and the access it asks for.
2. The trusted device scans it and connects to the new device using the pairing secret. Each side proves it holds its own private key.
3. Both screens show words derived from both public keys and the pairing secret. A relayed or substituted code gives different words.
4. The user confirms on the trusted device, after Face ID or a passcode if needed. The trusted device signs an "add" entry, and the new device receives the list.
5. The new device is now trusted, with no permission to run workflows until the user turns that on separately (D2).

**Open:** the transport between the two devices (OQ-S2), whether a server's printed code needs another check, and proximity checks beyond the word comparison.

### 3.3 The recovery code (Choice 3A)

- The recovery code is a key whose public half is on the list. Only the user holds the private half, as words or a QR code.
- Using it signs one "add" entry, for one new device, and an entry that replaces the recovery code. The old code stops working.
- Every device shows a notice when the recovery code is used.

### 3.4 Keys per platform (Open, OQ-S8)

| Platform | Candidate storage | Note |
|---|---|---|
| iPad and iPhone PWA | A passkey (4A) or a non-extractable browser key (4B) | The owner chooses in Choice 4 |
| macOS | The Keychain | Gate 3; no Mac hardware yet (OQ-T2) |
| Windows | The Windows credential store, or a key protected by Windows data protection | Gate 3; no Windows hardware yet (OQ-T2) |
| User-owned server | A file only the NEXUS service user can read, or a hardware key if present | Residual risk stated to the user (TM-03) |

Algorithms are Open. A passkey on Apple platforms uses P-256 signatures, so choosing 4A would make P-256 the common choice on every device.

## 4. What the G1-6 proof would test, once the owner chooses

All of it with synthetic devices and keys, on Node and in a browser, plus the iPad and iPhone for Choice 4:

- Pairing succeeds only with the user's confirmation. A relayed QR code or a typed code from someone else shows different words.
- An unknown device, a removed device, a replayed entry, an expired code and a code used twice are all refused.
- A removal spreads. A device that hasn't seen a fresh list within the limit refuses work from other devices.
- Forks merge as in §3.1. A compromised device can't remove every other device without the recovery code.
- The recovery code adds exactly one device and is then replaced.
- Choice 4: the key survives closing and reopening the app. With 4A, the passkey works in the home-screen app and asks for Face ID each time. With 4B, nothing in browser storage can be read out as a key.
- Nothing about device trust appears in logs, exports or AI context (D5).

## 5. Not covered here (Open)

- Signing in a user with an outside account (SSO), and whether it is needed at all.
- Several approvals for high-impact devices.
- The transport and message format between devices.
- Coordinator authority and its handover (Gate 4).
- Sync (Group J).
