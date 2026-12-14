# G1-9: AI-provider keys on macOS, Windows and a Linux server (EX-16)

**Proof code only, with fake keys and a local fake provider.** It isn't product code and selects nothing. The PWA part of G1-9 is decided (D-059, D-061; [`../g1-9-ai-auth`](../g1-9-ai-auth/README.md)). **Desktop and server storage stay Open** (security spec §6.2). This proof gathers evidence on them for the EX-16 design review. That review must cover:
- secure storage per platform;
- exclusion from logs, backup and export;
- tests showing that AI and workflow nodes can't read raw credentials.

It runs on GitHub-hosted macOS and Windows machines and on Linux. **These aren't the owner's computers (OQ-T2), and no real key or account is used.** No new dependency; `node:sqlite` comes through the G1-11 store (D-051). Started on 14 December 2026 at the owner's request ("all of it", D-066).

## The candidate (Proposed; ASSUMPTION where marked)

1. **The key lives in the platform's own storage, outside the data folder,** so it is never in the store, an export or a backup.

   | Platform | Storage |
   |---|---|
   | macOS | A Keychain item. **ASSUMPTION:** made through the `security` tool in a throwaway keychain; a real app would call the Keychain API from its signed binary (finding F1). |
   | Windows | DPAPI for the current user, with an app-specific extra value. The protected blob sits in a device-local folder, not a roaming one. |
   | Linux server | A file readable only by the service's user: 0600 in a 0700 folder. A headless server has no keychain. |

2. **The key never travels in a command line or an environment variable.** It goes to the platform tools on stdin and comes back on stdout, because command lines can be read by other processes.
3. **Workflow and AI nodes never get the key.** They get the broker's node view, which has only `call` and `status`.
   - `call` adds the key to the provider request at the last moment.
   - It removes the key from anything that comes back, including responses, errors and log lines.
4. **Replacing the key removes the old one; signing out deletes it.** As in the PWA (D-061), revoking a key at the provider is a separate step for the user.

## Evidence record (testing standards §2)

| Field | Value |
|---|---|
| Proof | G1-9, desktop and server key storage (Node worker) |
| Date | 14 December 2026 |
| Approved by | Product owner, 14 December 2026 ("all of it", D-066) |
| Environment | Linux x64 container, as root, Node v24.24.0 and v22.23.5. GitHub-hosted macOS (Darwin 25.6, arm64) and Windows Server (build 26100, x64), Node 24 and 22, 14 December 2026 |
| Run | `node run.mjs` picks the backend for the platform it runs on; evidence in `evidence-node<major>-<platform>.json`. Mutation check: `python3 mutate.py` (Linux backend and broker) |
| Result | **Linux: 12 of 12. macOS (Keychain): 11 of 11. Windows (DPAPI): 12 of 12.** Each on Node 24 and 22. (The platforms differ in their at-rest checks.) |

| Check | Result |
|---|---|
| Sign-in stores the key in the platform storage, outside the data folder | Pass |
| A node's request reaches the fake provider with the key added | Pass (200) |
| A node gets only `call` and `status`, and nothing shows the key: its keys, JSON, status, function source, the process environment, or the response | Pass |
| A provider error that repeats the key is cleaned before the node or the log sees it | Pass ("invalid key: [key removed]") |
| The key is in no command line and no environment variable of the commands run | Pass: 7 commands checked on macOS and 5 on Windows; on Linux no command is run |
| The key isn't in the data folder, the logs, an export or a backup (the G1-11 store) | Pass |
| **Linux:** the file is 0600 in a 0700 folder, and another user account (`nobody`) can't read it | Pass ("Permission denied") |
| **macOS and Windows:** the stored form doesn't hold the key in plain text (or base64); on Windows, the blob doesn't open without the app's extra value | Pass on both (keychain file; DPAPI blob) |
| Replacing the key: the new one is used, and the old one is in no file | Pass |
| Sign-out: status says signed out, calls are refused, and no file holds either key | Pass |
| The log records sign-in, calls and sign-out, and holds neither key | Pass |

### Mutation check (`mutate.py`)

Each safeguard of the Linux backend and the broker was broken in a temporary copy, and **all 8 were caught**:
- errors not cleaned;
- a node able to read the key;
- status showing the key;
- the key file readable by others;
- the key folder open to others;
- requests logged with their key;
- sign-out keeping the key;
- the key cached in the data folder.

The macOS and Windows backends aren't mutated; their checks run in CI.

## Other platforms

The `Gate 1 proofs` workflow ran this proof on 14 December 2026, on GitHub-hosted macOS (Keychain) and Windows (DPAPI) machines with Node 24 and 22. Every check passed on all four. These are GitHub's machines, not the owner's (OQ-T2): a signed app, the user's login keychain and a real Windows profile weren't tested.

## Findings

- **F1. The boundary is the OS user account, on every platform.** Every read in this proof is a separate process run by the same user, and it gets the key: the `security` tool, PowerShell, or a plain file read. So does any other program that user runs.
  - **macOS:** an item made through the `security` tool trusts that tool, which any process can run. A real app should create the item with the Keychain API from its signed binary, so that macOS asks before another app reads it. That needs a signed app (Gate 3c).
  - **Windows:** DPAPI for the current user stops other accounts and copies of the disk, but not other programs of the same user. The extra value only stops programs that don't know it.
  - **Linux:** file permissions stop other accounts only.

  Stopping same-user malware isn't in scope for any of them (threat model T14); the residual risk must be stated per platform (security spec §5).
- **F2. On a Linux server, the key is plain text on disk.** Only file permissions protect it. A disk image, a server backup or root can read it. Options for the design review: an encrypted disk, `systemd-creds` (encrypted with the machine's TPM or host key), or a secret manager the user already runs. All are Open.
- **F3. Workflow nodes run in the worker's process.** The node view keeps the key out of what nodes are given. But node code in the same process could still read the platform storage the way the worker does. That's acceptable for the first release's five built-in nodes, since no node accepts credentials (D-049). Any user-supplied code would need the key held in a separate process, as the PWA does with its credential worker.
- **F4. Command lines leak.** Passing the key as an argument (`security add-generic-password -w <key>`, or a PowerShell `-Command` with the key inside) would show it to every process on the machine for as long as the command runs. Rule 2 avoids that, and the checks look at every command run.
- **F5. Where the stored form lives matters for G1-10.** The DPAPI blob and the Linux key file must stay outside the data folder and outside sync folders. Windows Credential Manager items saved with "enterprise" persistence roam with the user's profile, and iCloud Keychain syncs items marked as synchronizable. The candidate uses neither, but the design must say so (database spec §11.3: credentials never sync).

## Classification

- **Linux server, Node worker:** **Pass for the candidate tested,** with finding F2 (plain text at rest) for the design review.
- **macOS (Keychain) and Windows (DPAPI), GitHub-hosted:** **Pass for the candidate tested,** with finding F1. These weren't the owner's machines (OQ-T2).
- Evidence only: desktop and server storage stay Open (security spec §6.2) until the EX-16 design review selects a design.
