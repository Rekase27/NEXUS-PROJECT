# NEXUS Threat Model

**Status:** **Approved** v1.0 (12 December 2026, D-048). Items labelled Proposed or Open inside it keep that label until separately decided.
**Date:** 12 December 2026
**Scope:** The formal threat model that S2 requires before implementation. It covers the first-release scope: the iOS/iPadOS PWA, staged macOS and Windows runtimes, optional user-owned servers, the AI Supervisor, manual and scheduled triggers, the five official nodes, and the basic runtime network. It also covers the development and release pipeline. It expands security spec §5 and replaces that outline once approved.

**How to read the labels:**
- **Approved** means the product owner decided it. The source is cited.
- **Proposed** means it is this document's recommendation and needs approval.
- **Open** means a decision has not been made.

A Draft binds only where it repeats an approved decision (D-042). This document selects no cryptographic protocol, key store, pairing flow or isolation mechanism. Those stay Open (Group S approval boundary; Section C).

**Sources:**
- the Handover's Group S (S1 to S10 and its assessment), Group D (device trust), Group N (connector security), Group O and T70 to T72 (AI data), EX-16, Sections C, D, G, H and N, and Group T (T6);
- the security, execution, database, connector and workflow specs; the testing standards; the implementation plan;
- platform constraints §6 (PWA proofs P-1 to P-3); ADR-0003 §3 (shared origin); ADR-0004 (no arbitrary code).

---

## 1. Method (Proposed)

S2 requires: assets, trust boundaries, attacker capabilities, threats, mitigations, residual risks and validation evidence. This model records each of those:

1. **Assets** (§3) and where each lives.
2. **Trust boundaries** (§4) and the data that crosses them.
3. **Attackers** (§5): who they are and what they can do.
4. **Threats** (§6) per boundary, classified with STRIDE: Spoofing, Tampering, Repudiation, Information disclosure, Denial of service, Elevation of privilege.
5. For each threat: its **severity**, its **mitigations** with their approval status, its **validation evidence** (a test in security spec §15 or a Gate 1 proof), and the **residual risk**.

**Severity (Proposed):**
- **Critical:** could cause any Group L release-blocking failure: data loss, unauthorized access, duplicate execution or side effects, corruption, or unsafe ownership. It also covers exposure of authentication material.
- **High:** harm to the user's data or accounts that needs an attacker with some access, or that a control limits but doesn't prevent.
- **Medium:** limited harm, or harm needing unlikely conditions.

A Critical threat without a passing validation blocks its gate (S9; Section N).

**Updates (Approved, S2):** this model is updated when features, platforms, integrations or trust boundaries change. Each stage of the implementation plan starts by reviewing it (Proposed).

## 2. System overview

```text
            ┌─────────────── user ───────────────┐
            │ approvals, consent, configuration  │
            ▼                                     ▼
   ┌─────────────────┐   runtime network   ┌───────────────────────────┐
   │ iOS/iPadOS PWA  │◄───── (Gate 4) ────►│ macOS / Windows / server  │
   │ IndexedDB       │                     │ runtime, SQLite           │
   │ foreground only │                     │ persistent; schedules     │
   └───────┬─────────┘                     └──────────┬────────────────┘
           │ HTTP Request, Save File                  │ HTTP Request, files, local network
           ▼                                          ▼
     external services  ◄──── AI provider (BYOI) ────►  AI Supervisor
                               policy engine authorizes; AI only proposes (O8)

   build and release: GitHub repository → CI → PWA on GitHub Pages; desktop packages (staged)
```

Every runtime runs the same engine (ADR-0002 §1). Each runtime owns its own store; there is no sync in the first release (database spec §11.3).

## 3. Assets

| # | Asset | Where it lives | Classification (Proposed) |
|---|---|---|---|
| A1 | AI-provider authentication material | Platform secure storage or a trusted runtime; never ordinary storage, AI context or workflow data (EX-16; Section H) | Secret |
| A2 | Device identity and trust material | Each device, generated locally (Section C) | Secret |
| A3 | Workflows and settings | Each runtime's store; exports | Private |
| A4 | Run records, operation records, outputs, artifacts | Each runtime's store and artifact storage | Private; may hold personal data |
| A5 | AI memories, diagnostics and audit events | Each runtime's store | Private |
| A6 | The user's external accounts and systems reached by workflows | External | The user's |
| A7 | The user's local network services | Reachable from persistent runtimes | The user's |
| A8 | Integrity of execution: one owner, no duplicate side effects, truthful status | Engine and store | Integrity-critical |
| A9 | The repository, CI, release artifacts and the published PWA | GitHub; GitHub Pages | Integrity-critical (public, C-501) |
| A10 | The user's money and quotas with BYOI providers | External accounts (T9) | The user's |

## 4. Trust boundaries

| # | Boundary | What crosses it |
|---|---|---|
| B1 | User ↔ NEXUS UI | Approvals, consent, configuration, imports |
| B2 | AI Supervisor ↔ policy engine ↔ engine | AI proposals; policy decisions; actions (O8) |
| B3 | NEXUS ↔ AI provider | Prompts with minimum context; responses (T70 to T72) |
| B4 | Engine ↔ nodes and connectors | Node inputs and outputs (N1) |
| B5 | Runtime ↔ internet and local network | HTTP requests and responses; redirects (N3) |
| B6 | Runtime ↔ file system | Save File; artifacts; exports (N2; F5) |
| B7 | Runtime ↔ runtime; runtime ↔ coordinator | Registration, assignment, status (Gate 4; D3; J3) |
| B8 | PWA origin ↔ other pages on the same origin | Shared browser storage (C-116; ADR-0003 §3) |
| B9 | Device user ↔ other local users, processes and malware | Local store, artifacts, process memory |
| B10 | Developers and agents ↔ repository ↔ CI ↔ releases | Code, dependencies, workflow files, published builds (S7) |
| B11 | Import ↔ NEXUS | Workflow files and packages from elsewhere (F6) |

## 5. Attackers and capabilities (Proposed)

| # | Attacker | Can | Cannot (assumed) |
|---|---|---|---|
| X1 | **Remote content author:** controls a web page, API response, document or email a workflow reads | Return any bytes; redirect; include prompt-injection text; slow or huge responses | Reach NEXUS except through content a workflow fetches |
| X2 | **Network attacker** on the path | Observe and alter unprotected traffic | Break correctly validated TLS |
| X3 | **Malicious web page on the same origin** (`rekase27.github.io` today) | Run script with the PWA's origin; read and write its browser storage | Anything outside that origin |
| X4 | **Malicious or tricked import:** a shared workflow or package | Contain any valid workflow content | Run arbitrary code (ADR-0004; no code node) |
| X5 | **Local attacker or malware** on a desktop or server as the same OS user | Read the user's files and stores; inspect processes | Defeat OS protections that hold against other users (Open per platform) |
| X6 | **Lost or stolen device** | Physical access, possibly unlocked | Bypass the OS lock screen (assumed) |
| X7 | **Compromised trusted device or runtime** | Send authenticated messages until revoked | Be trusted after verified revocation |
| X8 | **Enrollment attacker:** consent phishing, QR relay | Trick the user into approving the attacker's device | Enroll without any user approval |
| X9 | **Compromised dependency, action or contributor,** including an AI coding agent that read hostile text | Change code, dependencies, CI or published files | Merge to `main` without a pull request (branch protection, 12 Dec 2026) |
| X10 | **AI provider or its breach** | See what NEXUS sends it; return wrong or hostile output | Act in NEXUS directly; policy authorizes independently (O8) |
| X11 | **Curious or careless user error** | Paste a secret into a workflow; approve something they didn't understand | — |

## 6. Threats

Each threat lists its security spec mapping (security spec §5.3 T1 to T14) where one exists. Mitigation status: **A** Approved direction, **P** Proposed, **O** Open mechanism.

### 6.1 Secrets and authentication (B3, B4, B9; A1, A2)

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-01 | A secret reaches a workflow, record, log, export, diagnostic, AI context or commit (T1) | I | X11, X9 | Critical | No raw credentials to AI or nodes (A, EX-16); secret checks in definitions (P, security spec §6.4); redaction (P, §11.3); secret scanning and push protection (on since 14 Dec 2026; OQ-S11 closed) | Security spec §15 items 1 and 2; G1-9 | A user can still type a secret into free text; checks catch known shapes only |
| TM-02 | The PWA keeps AI-provider material in browser storage, readable via TM-10 | I | X3 | Critical | No secrets in PWA browser storage (A, T6; Section H); sign-in mechanism (O, OQ-S12) | §15 item 1; G1-9 | Mechanism decided (D-059): OpenRouter sign-in with PKCE, key held only in a credential worker's memory. It passed with a fake provider in Chromium, on the iPad and on the iPhone, and with real OpenRouter on the iPad (G1-9). The app can't revoke a key: sign-out forgets it, and the key's expiry and spending limit bound it (D-061) |
| TM-03 | Malware as the same OS user reads stored provider material on a desktop or server | I | X5 | High | Platform secure storage (A, Section H); mechanism per platform (O, OQ-S8) | G1-9 per platform | Same-user malware can often act as the user; stated per platform (§7) |

### 6.2 AI (B2, B3; A4, A5, A6, A10)

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-04 | Prompt injection in fetched content steers the AI Supervisor into proposing a harmful action (T3) | E | X1, X10 | Critical | External content is data, never authority (A, S3); AI proposes, policy authorizes, engine acts (A, O8); actions that aren't eligible and pre-authorized need the user's approval (A) | §15 item 10 | A user may approve a convincing harmful proposal; the risk briefing must state uncertainty (A) |
| TM-05 | More data than needed goes to an AI provider (T11) | I | X10 | High | Minimum context (A, T70 to T72; S5); visible recipients (A, S8) | §15 item 10 | The provider's own handling is outside NEXUS's control (BYOI) |
| TM-06 | Unapproved provider use, silent provider switch or unexpected charges (T13) | E, D | X10, X11 | High | No silent switch; usage limits; cost disclosure (A, T9; D-043) | Approval-boundary tests (T5) | Provider pricing changes outside NEXUS |

### 6.3 Network, connectors and files (B4, B5, B6; A6, A7)

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-07 | SSRF or local-network probing from a persistent runtime (T4) | I, E | X1, X4 | Critical | SSRF protection required on every persistent runtime (A, connector spec C-1; N3); blocked ranges, redirect and DNS checks (P, security spec §8.2) | §15 item 3 | DNS rebinding and IPv6 edge cases need proof (OQ-S4) |
| TM-08 | Path traversal or link abuse writes outside the allowed folder (T5) | T, E | X4, X1 | High | Allowed roots, no traversal, link handling (A, N2; controls P, §8.3) | §15 item 4 | Check-then-use races differ per OS |
| TM-09 | A connector reads other data or escapes resource limits (T6) | E, D | X1 | High | Connector isolation and least privilege (A, N1; N4; N6 to N8); resource limits (A, EX-15) | §15 item 5 | Isolation mechanism per platform (O, OQ-S3) |
| TM-17 | A huge, slow or malformed response exhausts memory or storage | D | X1 | Medium | Resource limits (A, EX-15); size and time limits (O, numbers) | Execution spec §16 item 6 | Numbers not yet set |

### 6.4 PWA and UI (B1, B8, B11; A3, A4)

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-10 | Another page on `rekase27.github.io` reads or changes PWA storage (T2) | I, T | X3 | High | No secrets in browser storage (A); own origin (O, OQ-S7) | Origin check before real data | **Until OQ-S7 is settled, any page the owner publishes on that account shares the PWA's storage** |
| TM-11 | Data from a response runs as script in the UI (T10) | E | X1 | High | Render as text; strict content security policy (P, security spec §10.2) | §15 item 6 | — |
| TM-12 | An imported workflow does something unexpected (T9) | T, E | X4 | High | No arbitrary code (A, ADR-0004); review before first run (P, §10.3); capability checks (A, EX-12) | §15 item 9 | A user may approve without reading |
| TM-18 | Browser eviction or quota loss deletes PWA data silently | D | — | High | Persistent-storage request; denial shown (A, platform constraints §6; execution spec §16 item 6); export (A) | DB-P2; testing standards §8.1 | iOS can still evict; NEXUS can only warn |

### 6.5 Devices and the runtime network (B7; A2, A8)

Gate 4 scope only. All mechanisms are Open (OQ-S2; Section C).

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-13 | Consent phishing, QR relay or a compromised trusted device enrolls an attacker (T7) | S | X8, X7 | Critical | Locally generated device keys; explicit approval; no trust-chain growth (A, Group D; Section C); QR code plus matching words, signed device list, recovery code (A, D-064); protocol (O) | §15 item 7; G1-6 | Depends on the chosen protocol. A user who approves a device they aren't holding can still be tricked; the words only catch a swapped connection |
| TM-14 | A revoked, stale or offline device keeps acting, or replays messages (T8) | S, T | X7 | Critical | Revocation; stale-message rejection; fail closed (A, S10; Section D) | §15 item 7; G1-5, G1-6 | Offline revocation timing (O) |
| TM-15 | Two owners run the same work: duplicate side effects (A8) | T | X7, faults | Critical | One owner per run; intent recorded before dispatch; uncertain outcomes reconciled, never blindly retried (A, Section D; R1 to R4; ESR-2) | G1-5; testing standards §5 | Mechanism (O) |
| TM-19 | A runtime claims capabilities or status it doesn't have | S | X7 | High | Capability reports; eligibility checks (A, Group A; EX-12); report authenticity (O) | G1-6 | — |

### 6.6 Local device and storage (B9; A3, A4, A5)

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-16 | Someone with device access reads local data (T14) | I | X5, X6 | High | Protection at rest, platform-appropriate (A, S4); mechanism (O, OQ-S8) | Per platform at Gate 3 | Same-user access; stated per platform (§7) |
| TM-20 | Records are tampered with to hide or fake a run | T, R | X5 | Medium | Append-only event history (A, Section B); audit events (A, J6) | Database spec §12 | Same-user malware can alter local files |

### 6.7 Updates, repository and supply chain (B10; A9)

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-21 | A tampered or downgraded update installs (T12) | T | X9 | Critical | Signed provenance, integrity checks, anti-downgrade, safe recovery (A, S7); mechanism (O) | §15 item 8 | A valid signature doesn't prove correctness (S7) |
| TM-22 | A malicious dependency or CI action enters the build | T, E | X9 | Critical | New dependencies need owner approval (A, engineering rules §3); lockfile; actions pinned by commit (P); Dependabot alerts (on; OQ-S11 closed 14 Dec 2026) | CI gates (testing standards §7) | Approved dependencies can still be compromised later |
| TM-23 | A change reaches `main` and the published PWA without review | T | X9 | High | Branch protection: pull request required, no force push or deletion (done 12 Dec 2026); required status checks once CI exists (P) | Ruleset checked 12 Dec 2026 | 0 required approvals; a single owner account reviews and merges |
| TM-24 | An AI coding agent follows instructions planted in repository text, issues or tool output | T, E | X9 | High | Agents treat such text as data; approval boundaries in CLAUDE.md and engineering rules (A); no secrets in the repository (A) | Pull request review | Depends on review discipline |

### 6.8 Incidents and failure behaviour

| ID | Threat | STRIDE | Attacker | Severity | Mitigations | Validation | Residual risk |
|---|---|---|---|---|---|---|---|
| TM-25 | A security failure stops everything, or nothing | D | Any | High | Fail closed for the affected operation only (A, S10); containment separate from recovery; evidence preserved (A, S6) | Incident drills (P) | Playbooks not written (OQ-S10) |
| TM-26 | The UI shows a status that isn't true (succeeded when uncertain) | R | Faults | Critical | Truthful states; uncertain is a recorded outcome (A, R1; D-046) | Execution spec §16 item 4 | — |

## 7. Platform residual risk (Proposed statements)

| Platform | What NEXUS can't protect against |
|---|---|
| iOS/iPadOS PWA | Pages on the same origin (until OQ-S7); storage eviction; no background execution; anyone with the unlocked device |
| macOS and Windows | Malware running as the same user; anyone with the unlocked session; OS protections differ and are still being researched |
| User-owned server | The security of the server, its provider and its operating system (BYOI, Group S risk 9). NEXUS states this responsibility and never assumes the server is secure. |
| All | What an AI provider or external service does with data once sent; reversing external actions already done (S6) |

## 8. Release-blocking threats (Approved principle, S9; list Proposed)

Every Critical threat above needs a passing validation before the gate that ships the feature it affects:

| Gate | Critical threats to validate |
|---|---|
| Gate 2 (single-runtime engine) | TM-01, TM-07, TM-15 (single runtime), TM-22, TM-26 |
| Gate 3 (platforms) | TM-02 (PWA; currently a blocker), TM-21 per platform |
| Gate 4 (runtime network) | TM-13, TM-14, TM-15 (across runtimes) |
| Gate 5 (hardening) | TM-04, and all of the above in the release build; independent review (S9; OQ-T3) |

## 9. Assumptions

1. The OS lock screen and TLS validation work as documented.
2. GitHub enforces the `main` ruleset as configured on 12 December 2026.
3. The user reads the risk briefing before approving (it is still required to be clear; Approved direction).
4. The first release has no sync, no public webhooks, no marketplace and no code node (security spec §3.2).

If an assumption stops holding, the affected threats are reassessed.

## 10. Open questions

The mechanisms are tracked in security spec §17 (OQ-S1 to OQ-S12). New here:

| ID | Question |
|---|---|
| OQ-TM1 | Approve the severity scale and the attacker list (§1, §5). |
| OQ-TM2 | Approve the platform residual-risk statements (§7) as what users are told. |
| OQ-TM3 | Whether to add a required approval from a second reviewer for releases, given a single owner account (TM-23). |

## Appendix A. Relation to the security spec

Security spec §5 (assets, boundaries, threats T1 to T14) was an outline. This document expands it: T1 → TM-01; T2 → TM-10; T3 → TM-04; T4 → TM-07; T5 → TM-08; T6 → TM-09; T7 → TM-13; T8 → TM-14; T9 → TM-12; T10 → TM-11; T11 → TM-05; T12 → TM-21; T13 → TM-06; T14 → TM-16. TM-02, TM-03, TM-15, TM-17 to TM-20 and TM-22 to TM-26 are new.
