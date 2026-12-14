# NEXUS Security Specification

**Status:** **Approved** v1.0 (12 December 2026, D-048). Items labelled Proposed or Open inside it keep that label until separately decided. Was Draft v0.1. Under D-042 this document must satisfy the security directions the product owner approved in Notion. Only the items marked **Approved** bind, and only because they were approved there. Everything marked **Proposed** or **Open** is a proposal or an unresolved question, not an instruction. This is **not** the formal threat model that Group S requires before implementation (S2); §5 is its starting outline.  
**Date:** 12 December 2026  
**Scope:** NEXUS's security and privacy architecture:
- principles;
- assets, trust boundaries and the initial threat outline;
- secrets and AI-provider authentication;
- device trust and runtime enrollment;
- permissions;
- connector, network and file isolation;
- AI security;
- PWA security;
- data protection and privacy;
- audit;
- incident response;
- updates and supply chain;
- security testing.

Cryptographic protocols, key management and platform enforcement mechanisms are **open** here: this spec states what they must achieve, not how.

**Sources** (approved items are cited to these; no private links are kept in this repository):
- Notion Master Project Handover:
  - Group S "Security, privacy and threat model", S1–S10 (approved 11 December 2026);
  - Group D "Security and device trust", D1–D5, and the trusted-device-assisted enrollment follow-up (11 December 2026);
  - Group N "Connector security and isolation", N1–N9 (11 December 2026);
  - Group J "Synchronization security and access boundaries", J1–J6 (11 December 2026);
  - Group O "AI provider and intelligence architecture", O1–O10 (11 December 2026);
  - EX-16 AI-provider authentication scope (11 December 2026);
  - architecture readiness Sections A–N (approved in full 11 December 2026): C (runtime identity), G (connectors), H (AI-provider authentication), I (AI memory), J (backup and sync), L (diagnostics) and M (updates);
  - EX-02-T70 to T72 "AI data boundaries" (10 December 2026);
  - EX-02 Policy Engine decisions (8–9 December 2026);
  - §7 "Security, privacy, and reliability requirements";
- GitHub:
  - decisions D-036, D-038, D-042 to D-047;
  - architecture §8 and §15;
  - engineering rules §3, §8 and §10;
  - workflow spec §6.2, §7 and W-3;
  - connector spec §8, §9, §12 and C-1;
  - ADR-0004;
  - [execution spec](NEXUS-EXECUTION-SPEC.md) §10, §12 and §14;
  - [database spec](NEXUS-DATABASE-SPEC.md) §3, §10 and §11;
  - platform constraints C-112, C-114, C-116, C-131, C-132, C-501 and C-503.

**Replaces:** an earlier unreviewed GitHub draft of this file, written before D-042 to D-045. That draft designed general workflow credential storage (environment variables, a secrets file, PWA session-only values and host-bound credential definitions). Under EX-16 that goes beyond the approved scope, so it isn't carried forward. Its SSRF, redaction, rendering, file and supply-chain controls are kept as **Proposed**. Appendix A lists what changed.

---

## 1. How to read this document

| Label | Meaning |
|---|---|
| **Approved** | The product owner approved this direction in Notion. The source is named. Approving a direction isn't approving its implementation or a mechanism. |
| **Proposed** | A technical control proposed in this draft. It needs review and approval before anyone builds it. |
| **Open** | Not decided. Listed in §17. Don't infer an answer. |

No cryptographic algorithm, protocol, key store, identity provider, sandbox, network policy, dependency or code is approved by this document.

## 2. Summary

- **One security architecture, enforced per platform** (**Approved**, S1). Common policy and contracts; isolated enforcement; no single privileged service holding every secret.
- **Threat model before implementation**, kept current as features change (**Approved**, S2). §5 is the outline it starts from.
- **No raw secrets anywhere ordinary:** workflow definitions, records, logs, exports, diagnostics, AI context and AI memory are all off limits (**Approved**, EX-16, D5, O5). **No secrets in the PWA's browser storage** (**Approved**, Section H; engineering rules §8).
- **No general-purpose workflow credential vault** in the first release. AI-provider authentication is the only approved credential scope, and only for security design (**Approved**, EX-16). Safe AI sign-in from the iOS/iPadOS PWA alone is an **open feasibility blocker**.
- **Explicit pairing for every device**; same network never means trust. A trusted device may approve a new one through a short-lived, one-time, bound challenge (**Approved direction**, D1 and follow-up).
- **Enrollment, trust, permission and execution authorization are separate checks** (**Approved**, D2, J1).
- **External content is data, never authority.** AI proposes; deterministic policy authorizes (**Approved**, S3, N5, O8).
- **Fail closed for the affected operation**, not the whole product (**Approved**, S10).

## 3. Scope and first-release posture

### 3.1 In the first release (Approved direction)

The iOS/iPadOS PWA, staged macOS and Windows runtimes, and optional user-owned servers (D-044). The AI Supervisor and a supported AI-provider connection, needed for full activation (D-043, O1). Manual and scheduled triggers. A small, tested official connector set.

### 3.2 Not in the first release (Approved)

A general-purpose credential vault; a connector marketplace or open community distribution (N6); synchronization (database spec §11.3); public webhooks; active-run transfer; arbitrary code execution (ADR-0004).

## 4. Security principles (Approved, Group S)

| # | Principle |
|---|---|
| S1 | One coherent security architecture across identity, device trust, permissions, connectors, AI, storage, sync, updates and execution, with platform-specific enforcement. Unified governance is not one unrestricted service or shared access to all secrets. |
| S2 | Formal threat modelling before implementation, updated as features, platforms, integrations and trust boundaries change: assets, trust boundaries, attacker capabilities, threats, mitigations, residual risks, validation evidence. |
| S3 | All external content is untrusted data: documents, web pages, connector outputs, workflow descriptions, errors, AI suggestions. Policy and permission enforcement stay outside AI. |
| S4 | Protection in transit and appropriate protection at rest, with platform-appropriate mechanisms. This doesn't select a protocol, cipher, key store or recovery design. |
| S5 | Collect, retain, expose and transmit only what each function needs. AI, connector, sync, notification and storage access is visible and governed. |
| S6 | Incident response: detect, contain, revoke affected access, preserve evidence, reconcile uncertain operations, recover safely, inform the user. Containment is separate from recovery; no automatic reset of every device; no destruction of evidence. |
| S7 | Updates are verified for authenticity and integrity, with signed provenance, compatibility checks and a safe recovery strategy. A valid signature doesn't prove an update is correct. |
| S8 | A privacy center shows data locations, recipients, retention, sync destinations and permissions, without exposing secrets. |
| S9 | Automated security tests, platform validation, adversarial testing and independent review before major releases. Critical failures block the release gate. |
| S10 | Fail closed: stop affected operations when trust, authorization or integrity can't be established; don't stop independent work whose trust, authorization, ownership and integrity remain demonstrably valid. |

Other approved directions sit beside these. Under BYOI, user-owned infrastructure and connected accounts widen the attack surface; NEXUS states where responsibility lies and never assumes they are secure (S risk 9; D-043).

## 5. Threat model outline (Proposed; the formal model is required by S2)

The formal model is now drafted in [`NEXUS-THREAT-MODEL.md`](NEXUS-THREAT-MODEL.md) (Draft v0.1, 12 December 2026). It maps T1 to T14 below to TM-01 to TM-26. Once approved, it replaces this outline.

### 5.1 Assets

| Asset | Where it lives |
|---|---|
| AI-provider authentication material | Platform secure storage or a trusted runtime; never ordinary storage (§6) |
| Device keys and trust material | Each device, generated locally (§7) |
| Workflows and settings | Each runtime's store; exports |
| Execution records, outputs and artifacts | Each runtime's store and artifact storage (database spec) |
| AI memories and diagnostics | Each runtime's store, by category |
| The user's accounts and systems reached by connectors | External |
| The user's other local-network services | Reachable from persistent runtimes |
| Release artifacts and the repository | GitHub (public, C-501) |

### 5.2 Trust boundaries

1. User ↔ NEXUS UI (consent and approvals).
2. NEXUS engine ↔ Policy Engine ↔ AI Supervisor (AI proposes, policy authorizes, the engine acts; O8).
3. NEXUS ↔ AI provider (data leaves the user's environment; T70–T72).
4. Engine ↔ connectors (N1).
5. Runtime ↔ external network and local network (N3).
6. Runtime ↔ file system (N2, F5).
7. Device ↔ device and runtime ↔ coordinator (D3, J3).
8. PWA origin ↔ other pages on the same origin (C-116).
9. Build and release pipeline ↔ installed software (S7).

### 5.3 Initial threats

| # | Threat | Primary controls |
|---|---|---|
| T1 | A secret leaks into a workflow, record, log, export, diagnostic, AI context or commit | §6, §11.3, §14 |
| T2 | Another page on the shared origin reads PWA storage | §10.1 |
| T3 | Prompt injection in external content steers AI toward a harmful proposal | §9; policy authorizes independently |
| T4 | SSRF or local-network probing from a persistent runtime | §8.2 |
| T5 | Path traversal or link abuse in file actions | §8.3 |
| T6 | A malicious or compromised connector reads other data or escapes its limits | §8.1 |
| T7 | Consent phishing, QR relay or a compromised trusted device enrolls an attacker's device | §7 |
| T8 | A revoked or stale device keeps acting | §7.3, §12 |
| T9 | An imported workflow or package does something unexpected | §10.3 |
| T10 | A response attacks the UI (script in data) | §10.2 |
| T11 | Data is sent to an AI provider with unknown handling | §9 (T72) |
| T12 | A tampered update or dependency | §14 |
| T13 | Silent permission grants, hidden AI execution, or unapproved provider use or charges | §8.4, §9; D-043 |
| T14 | Someone with access to the device reads local data | §11.1 (S4); residual risk stated per platform |

## 6. Secrets and authentication material

### 6.1 Boundary (Approved; EX-16, D4, D5, O5, Section H)

- Raw API keys, tokens, refresh credentials, private keys, pairing secrets and device-trust material never appear in:
  - AI context;
  - workflow definitions;
  - ordinary execution records, logs, exports or diagnostics;
  - ordinary backups;
  - AI memories.
- **Never persist raw provider keys or refresh credentials in ordinary PWA browser storage** such as IndexedDB or localStorage. The PWA's origin is shared with every GitHub Pages site of the account (C-116).
- Prefer platform-specific secure storage where it exists. Don't assume iOS/iPadOS, macOS, Windows, the browser and user-hosted runtimes offer equivalent protection (D4).
- The AI may see only minimized status such as trusted, revoked or eligible, and sanitized diagnostic evidence where justified (D5).

### 6.2 AI-provider authentication (Approved scope; mechanism Open)

- **Approved:** support only the authentication needed to connect a supported AI provider for NEXUS's core AI functionality (EX-16). Keep it a separate security boundary with narrowly scoped access and explicit user control. Verify each provider's methods; a consumer subscription isn't assumed to include API access (O1, D-043).
- **Investigation paths, none selected** (Section H):
  - provider-supported OAuth with PKCE;
  - short-lived in-memory tokens;
  - a trusted user-owned runtime that holds the credential;
  - platform-native secure authentication.
- **The iOS/iPadOS PWA is an open feasibility blocker.** If a safe PWA-only path can't be demonstrated, the boundary isn't weakened to force activation (Section H; engineering rules §8.5).
  - *Evidence, 13 December 2026* ([`proofs/g1-9-ai-auth`](../proofs/g1-9-ai-auth/README.md); D-058):
    - Of the providers checked, only OpenRouter documents a browser sign-in (OAuth with PKCE) that gives a PWA a key without the user typing one.
    - A candidate design passed every check with a fake provider in Chromium: the key is kept only in a worker's memory and never reaches storage, the page or workflow nodes.
    - The iPad home-screen app passed every page check on 13 December 2026. A real provider hasn't been tested yet.
  - **Decided (D-059, 13 December 2026):** the PWA uses OpenRouter's browser sign-in (OAuth with PKCE), with the key held only in a credential worker's memory. The real-provider test passed on the iPad on 13 December 2026. **Sign-out (D-061):** the app forgets the key and links the user to delete it on openrouter.ai, because the key can't revoke itself; the key's expiry and spending limit bound it. Desktop and server storage stay Open. *Evidence, 14 December 2026* ([`proofs/g1-9-desktop-keys`](../proofs/g1-9-desktop-keys/README.md); D-066): a candidate using the macOS Keychain, Windows DPAPI and an owner-only file on a Linux server passed its checks with fake keys on GitHub-hosted machines. The boundary is the OS user account on every platform, and the Linux file is plain text at rest.
- **The required design review** (EX-16) must cover:
  - secure storage per platform, key protection and lifecycle;
  - least-privilege access and provider separation;
  - authentication flows, revocation and rotation;
  - device and runtime access;
  - logging and redaction, and exclusion from backup and export;
  - failure handling;
  - a threat model;
  - tests showing AI and workflow nodes can't read raw credentials.

### 6.3 Workflow credentials (Approved, D-049)

- **No general-purpose workflow credential vault** in the first release (EX-16; Section G; D-044).
- **No workflow node accepts or uses credentials in the first release** (D-049, 12 December 2026). HTTP Request calls only services that need no secret (connector spec §12). That limit is stated to the user.
- Host-bound credential definitions on persistent runtimes stay a candidate for a later release, with their own security design and approval.

### 6.4 Secret checks in definitions (Proposed; resolves workflow spec W-3 when approved)

Workflow validation refuses secret-looking literal values (`SECRET_IN_DEFINITION`). Names are compared without regard to case:
- headers `Authorization`, `Proxy-Authorization`, `Cookie`, `X-API-Key`, `API-Key` and `X-Auth-Token`;
- any header, query parameter or variable whose name contains `token`, `secret`, `password`, `passwd`, `apikey`, `api_key`, `api-key`, `private_key` or `access_key`.

This catches mistakes, not every secret. Size limits for W-3 stay with the workflow spec's limits (§10 there).

## 7. Device trust, enrollment and runtime communication

### 7.1 Approved (D1–D3, follow-up, Section C, J1–J5)

- **Explicit pairing and confirmation for every new device.** Same-network presence or discovery alone never establishes trust.
- **Trusted-device-assisted enrollment:** an already trusted device may approve a new device. The approval is a deliberate, narrowly scoped, short-lived, one-time challenge, bound to the new device's identity and public key, the requested scope and the intended NEXUS environment.
  - Each device generates and keeps its own private key. No private key or permanent sign-in credential is copied between devices.
  - The approving device shows clear request details, and may require fresh user authentication.
- **Separate decisions:** device enrollment, user sign-in (SSO), runtime trust, sync authorization and execution authorization are each distinct. Enrollment never enables execution or grants broad file or integration access. A successful account login is never device trust.
- **Authenticated, encrypted communication** between trusted runtimes and for sync (D3, J3).
- **Integrity, sender authenticity and authorization are separate checks** on received data (J4).
- **Revocation** stops future authorization and new transfers, invalidates sessions, preserves evidence, and reconciles in-flight operations. It can't retrieve data already delivered, and NEXUS never claims remote erasure (Section C, J5, N7).
- No NEXUS-hosted identity service is assumed; any identity dependency must fit BYOI and local-first (D follow-up).

### 7.2 Risks the design must address (Approved list, Group D)

- a compromised approving device;
- consent phishing and QR relay;
- trust-chain growth from one compromised device;
- lockout when every trusted device is lost;
- revocation while a device is offline;
- confusing SSO with device trust;
- platform disparity in key storage.

### 7.2a Chosen directions (Approved, D-064, 14 December 2026)

- One shared, signed list of trusted devices on every device. No NEXUS server or home device holds it (choice 1A).
- Approval by QR code plus matching words on both screens; a typed code plus the same check for a device without a screen (2A).
- A recovery code made at setup, which adds one device when all are lost and is then replaced (3A).
- The PWA's device key is a passkey unlocked with Face ID. Apple may sync it across the owner's own Apple devices; NEXUS never copies a private key (4A). Proof G1-6 passed on the iPad and iPhone on 14 December 2026, and Apple synced the passkey between them. Real use waits for the own origin (D-050).

Details: [`NEXUS-DEVICE-TRUST-OPTIONS.md`](NEXUS-DEVICE-TRUST-OPTIONS.md). The items below remain Open.

### 7.3 Open

Identity provider and SSO; enrollment, pairing and key-exchange protocol; algorithms; proximity verification; initial bootstrap; recovery when all trusted devices are lost; revocation semantics and offline handling; multi-approval for high-impact roles; transport (OQ-S2).

## 8. Permissions, connectors, network and files

### 8.1 Connector isolation (Approved, N1, N4, N6–N8)

- Connectors work through controlled interfaces. They never modify internal execution records directly, or read another connector's private data.
- Logical separation alone isn't presented as a sandbox; real process or OS isolation is proven per platform.
- Data moves between connectors only through explicit workflow connections and NEXUS-controlled interfaces. A workflow edge doesn't authorize every data category; data-flow and destination permissions apply.
- **Trust categories:** official, verified third-party, private user-created, unverified community. A label grants no extra permission and guarantees nothing.
- **Emergency revocation:** stop new dispatch, invalidate future authorization, preserve evidence, reconcile in-flight work under R1–R4 (execution spec §10). Completed effects aren't claimed to be reversible.
- Each connector gets independent limits on time, memory where enforceable, network activity, output, concurrency and storage. Advisory limits are never shown as hard limits, and no limit may block critical execution records (N8; EX-15).

**Open:** the isolation model and IPC per platform (OQ-S3).

### 8.2 Network access and SSRF (Approved direction, N3; architecture §8 rule 6)

**Approved:**
- Network access is controlled, with destination restrictions where they can be enforced. A connector's declaration doesn't grant network access.
- SSRF protection is required before HTTP Request runs on **any persistent runtime**: macOS, Windows or a user-owned server, as well as a VPS. Local-network probing is a risk on each of them.

**Proposed controls** (resolve connector spec C-1 when approved):
1. **Blocked by default:**
   - loopback: `127.0.0.0/8`, `::1`;
   - unspecified: `0.0.0.0/8`, `::`;
   - private: `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`;
   - shared: `100.64.0.0/10`;
   - link-local, including cloud metadata: `169.254.0.0/16`, `fe80::/10`;
   - multicast and reserved ranges.
2. **Checked on the address actually used.** Resolve the host, check every resolved address, connect only to a checked address. Repeat for every redirect, so DNS rebinding between check and use is caught.
3. **Private-network opt-in.** A user setting can allow private addresses for local testing. It defaults to off, switching it is an audit event, and it must stay off on any internet-facing server.
4. A blocked request fails with `HOST_NOT_ALLOWED` and outcome `none`, before anything is sent.
5. Only `http:` and `https:` are allowed (workflow spec §6.2).

The PWA relies on the browser: it reaches only HTTPS hosts that allow CORS (C-131, C-132).

**Open:** egress controls beyond the HTTP adapter, proxy behaviour, and an exact reserved-range list (OQ-S4).

### 8.3 Files (Approved, N2, F5; controls Proposed)

**Approved:**
- Permissions are explicit and resource-specific; read never implies write or delete.
- Access is checked at the point of use, guarding against path traversal, symbolic-link abuse and time-of-check/time-of-use races.
- PWA and iOS file-system limits are respected.

**Proposed:**
- Save File's name rules are enforced again by the file adapter, not only by validation.
- On a persistent runtime, files are written only inside the chosen folder. The adapter resolves the folder's real path, refuses a target whose real path is outside it, and never follows a link at the target name.
- In the PWA, files reach the user only through the download (D-038).

### 8.4 Permission model (Approved direction)

- Permissions are separated by capability and action, not one broad runtime permission (D2).
- Capability (the runtime **can**) never grants permission (the user **may**) (execution spec §12.3).
- Sync permissions are per data category and action; receiving never implies publishing (J2).
- A deterministic Policy Engine decides. AI recommendations, connector declarations, trust labels and historical memory never grant permission (O8; EX-02).
- No silent permission grants and no hidden AI execution (Handover §7).

**Open:** the full permission matrix, the policy rule language, and how Risk & Permissions rules (EX-02) are stored and evaluated (OQ-S5).

## 9. AI security (Approved, S3, N5, O5, O8, O10, T70–T72, D5)

- **AI proposes; policy authorizes; the engine acts.** AI can't grant permissions, change trust, bypass restrictions, approve its own actions or read raw credentials.
- **Prompt injection.**
  - External content is data. Validate structured inputs and constrain tool interfaces.
  - Keep untrusted connector content isolated, and enforce authorization independently of model output.
  - Schema-valid content can still carry malicious instructions. An official connector's status doesn't make its payloads trustworthy.
- **Minimum context.**
  - Send only what each AI task needs. Where practical, let the user inspect and redact what will be sent.
  - Never send secrets or unrelated workflow data because they're available.
  - Explain what is reduced if the user withholds context (T70).
- **Memory.**
  - Selective, user-controlled and category-based; never holds credentials or trust material (T71, O5).
  - Memory is evidence, not authorization. It's revalidated against current workflow, connector, version, permissions and policy before reuse.
- **Unclear provider data handling.** Restrict sensitive data, explain the uncertainty, and offer a safer supported provider or local model if one exists. Never switch provider, model, payment path or execution location silently. Otherwise pause and let the user choose (T72; D-043).
- **Visible AI activity:** provider and model, participating roles, context categories, proposals, policy outcomes, approvals and results can be inspected, minimized and redacted. Hidden raw model reasoning isn't exposed (O10).
- **If the AI provider is unavailable,** deterministic work and policy enforcement continue where safe. AI features are shown as limited (O7).

**Open:** data classification, redaction and preview mechanics, provider-assessment criteria, and the prompt-injection defence design (OQ-S6).

## 10. PWA security

### 10.1 The shared origin (Approved, D-050)

Every GitHub Pages site of the account is served from one origin, so any page there can read the PWA's storage (C-116). Changing the PWA's address later loses stored data.

- **Decided (D-050, 12 December 2026):** the PWA gets its own origin through a free GitHub organization dedicated to NEXUS, before any real data is stored in it. The product owner creates the organization. Created 14 December 2026 as `nexus-conductor`; the PWA's future origin is `nexus-conductor.github.io`. The move happens before any real data is stored.
- **Until it exists:** the account hosts no Pages site with untrusted code; the proof page is NEXUS's own (D-036). No real data is stored in a PWA served from `rekase27.github.io`.

### 10.2 Untrusted content in the UI (Proposed)

- Data from responses and connectors is shown as text: never injected as HTML, never evaluated, and never opened as a URL without the user's tap.
- Downloaded HTML is offered as plain text unless the workflow explicitly sets otherwise.
- **Content Security Policy** is set in a `<meta>` tag, because Pages serves static files only (C-503) and the site can't set its own headers:
  ```text
  default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:;
  connect-src https:; object-src 'none'; base-uri 'self'; form-action 'none'
  ```
  No inline or third-party scripts and no analytics. `connect-src https:` is needed because HTTP Request calls user-chosen hosts.

### 10.3 Imported workflows and packages (Approved, F6; review step Proposed)

- Imports never carry credentials or trust material, never transfer run ownership and never grant permissions (F6).
- **Proposed:** before an imported workflow first runs, show every host it calls (templated hosts as "decided at run time"), the permissions it asks for and any credential references, and require the user's confirmation.

## 11. Data protection and privacy

### 11.1 Encryption (Approved requirement, S4, D3, J3; mechanism Open)

- Protection in transit between runtimes and for sync.
- Appropriate protection at rest, using platform mechanisms.
- **Backup encryption and key recovery are designed and approved before any backup is built** (Section J; database spec §11.2).
  - **Directions chosen (D-068, 14 December 2026):** a backup is locked with a public key every device keeps, and opened only with the user's backup code. No device keeps the code, and the code is separate from the device recovery code. Each backup is signed by the device that made it. The details stay Proposed until the proof ([`proofs/g1-11-backup-crypto`](../proofs/g1-11-backup-crypto/README.md)) and a security review.

**Open:** algorithms, key generation and storage, rotation, lost-key recovery, and server key protection (OQ-S8). The residual risk on each platform is stated to the user.

### 11.2 Privacy (Approved, S5, S8, EX-13, Section L)

- Minimize collection, retention, exposure and transmission.
- A privacy center shows where data lives and who receives it: local storage, user-owned servers, AI providers, connector destinations, notification destinations, backups and replicas.
- Diagnostics stay local by default. Uploading diagnostics or sharing telemetry needs separate disclosure and user control.
- Retention and deletion follow the database spec §10. No complete or remote deletion is claimed without per-destination evidence (S risk 10).

### 11.3 Redaction (Proposed)

1. **What:** every secret value in use, and the values of `Authorization`, `Proxy-Authorization`, `Cookie` and `Set-Cookie` headers.
2. **Where:** logs, error messages and details, node outputs and errors before they're stored, operation summaries, diagnostics, exports, audit events and AI context.
3. **How:** values are replaced with `[redacted]`. A secret is registered with the redactor the moment it's loaded, before it can reach any of those places.
4. Logs leave out request and response bodies by default. A debug setting can include them, still redacted; switching it on is an audit event.

## 12. Audit (Approved, J6; event list Proposed)

**Approved:** a detailed, minimized security audit history. It records device, action, data category, time, version or transfer identity and outcome, including rejected attempts and interrupted transfers. It never contains passwords, raw credentials, tokens, private keys, pairing secrets or unnecessary payloads.

**Proposed** first-release events:
- device enrollment, approval, refusal and revocation;
- runtime enablement;
- permission and policy-rule changes;
- risk acknowledgement (EX-02);
- AI-provider connection and disconnection;
- connector enable, disable and revocation;
- blocked network requests;
- changes to the private-network or debug-logging setting;
- workflow import and first-run confirmation;
- user resolution of an uncertain operation;
- export, import, backup and restore.

**Open:** audit access, retention and storage location (OQ-S9; database spec OQ-D8).

## 13. Incident response and fail-closed behaviour (Approved, S6, S10)

- **On a suspected compromise:**
  1. contain;
  2. revoke the affected access;
  3. preserve evidence;
  4. reconcile uncertain operations (execution spec §10.5);
  5. recover safely;
  6. tell the user.
- Containment comes before, and stays separate from, recovery. No automatic reset of every device; no destruction of evidence.
- Fail closed for the affected operation when trust, authorization or integrity can't be established. Independent work continues only when its own trust, authorization, ownership and integrity remain demonstrably valid.

**Open:** severity levels, containment playbooks and notification wording (OQ-S10).

## 14. Updates, repository and supply chain

**Approved** (S7, Section M):
- Verify authenticity, integrity and signed provenance.
- Check compatibility, preserve recoverable state before migrations, and handle interrupted updates. A signature doesn't prove correctness.
- Anti-downgrade protection is considered.

**Proposed:**
1. Every dependency needs the product owner's approval, naming the package, version, reason and alternatives (engineering rules §3).
2. Lockfiles are committed; CI installs from the lockfile only.
3. CI audits production dependencies and fails on high or critical advisories, unless the product owner accepts one in writing.
4. GitHub Actions are pinned to full commit SHAs and run with read-only permissions unless a job needs more.
5. Never commit secrets, `.env` files, runtime data folders, databases, backups, exports or logs: the repository is public (C-501).
6. No arbitrary code execution: no code nodes, no `eval`, no JavaScript in templates (ADR-0004).

**Done (12 December 2026):** branch protection for `main` is on, as a ruleset named "protect main". It blocks deletion and force pushes, and requires a pull request with 0 approvals; the bypass list is empty. Required status checks are to be added once CI exists.

**Done (14 December 2026, OQ-S11 closed):** the owner switched on secret scanning and push protection in the repository's settings. Read back through GitHub's API the same day:
- secret scanning: enabled;
- push protection: enabled;
- Dependabot security updates: enabled.

Dependabot alerts are served, which GitHub does only when they are on. The optional extras (validity checks, non-provider patterns) are off.

## 15. Security testing (Approved, S9, N9; Section N)

Critical security failures block the relevant release gate. Each proof is recorded as Pass, Conditional Pass or Fail, with reproducible evidence. Tests must prove enforcement at real platform boundaries, not just declared configuration.

**Required** (Proposed test list from the approved areas):
1. **Secrets:** no secret value survives any path in §11.3; after a run, no browser storage area holds a secret; AI and workflow nodes can't read raw credentials (EX-16).
2. **Secret checks** (§6.4) for headers, query parameters and variables.
3. **SSRF:** each blocked range, via redirects and via names resolving to blocked addresses.
4. **Files:** traversal, absolute paths, links, reserved names, check/use races.
5. **Connectors** (N9): file and network boundaries, credential leakage, malicious outputs and prompt injection, cross-connector access, resource exhaustion, permission bypass.
6. **Rendering:** script in data runs nothing.
7. **Devices:** enrollment phishing and relay, replayed or stale messages, revocation (including offline devices), compromised-device response.
8. **Updates:** tampered or downgraded update rejected; interrupted update recovers.
9. **Imports:** malicious and malformed workflow and package imports.
10. **AI:** prompt-injection cases can't produce an authorized action; minimum-context rules hold.
11. **Audit:** every event in §12 recorded, without secrets.
12. **Independent review** before major releases (S9).

## 16. Error codes (Proposed additions to connector spec §9)

| Code | Category | Meaning |
|---|---|---|
| `HOST_NOT_ALLOWED` | network | The request was refused before sending: a blocked address (§8.2) or a host not allowed for the action. |
| `CREDENTIAL_UNAVAILABLE` | capability | The action needs authentication material that isn't available in this runtime or session. Not used in the first release (D-049). |

## 17. Open questions

| ID | Question | Owner |
|---|---|---|
| OQ-S1 | ~~Whether any workflow node may use credentials in the first release~~ **Decided: none (D-049).** | — |
| OQ-S2 | Identity provider and SSO; enrollment, pairing and key-exchange protocol; proximity; bootstrap; recovery; revocation and offline handling; multi-approval | This spec; Level 3 approval |
| OQ-S3 | Connector process/OS isolation and IPC per platform | This spec; platform research |
| OQ-S4 | Egress controls beyond HTTP Request; proxy behaviour; exact reserved ranges | This spec |
| OQ-S5 | Permission matrix, policy-rule language, storage and evaluation of Risk & Permissions rules | This spec, a separate AI supervision and policy spec |
| OQ-S6 | Data classification, redaction and preview mechanics; provider assessment; prompt-injection defence design | This spec |
| OQ-S7 | ~~Whether the PWA moves to its own origin~~ **Decided: yes, a free GitHub organization (D-050),** created as `nexus-conductor` (14 Dec 2026). Moving the PWA there is pending. | **Product owner** (create the organization) |
| OQ-S8 | Encryption algorithms, key storage, rotation, recovery; backup encryption | This spec; Level 3 approval |
| OQ-S9 | Audit access, retention and location | This spec, database spec |
| OQ-S10 | Incident severity levels, playbooks and notification wording | This spec |
| OQ-S11 | ~~Switching on Dependabot alerts, secret scanning and push protection~~ **Closed 14 Dec 2026:** all on (branch protection done 12 Dec 2026) | Product owner (done) |
| OQ-S12 | ~~Safe AI-provider sign-in from the iOS/iPadOS PWA alone (EX-16 blocker)~~ **Decided (D-059):** OpenRouter's browser sign-in, key held in memory only; real-provider test passed; sign-out forgets the key (D-061) | — |

## 18. Approval boundary

This draft authorizes nothing to be built. It doesn't approve any cryptographic algorithm or protocol, key store, identity provider, authentication flow, credential storage, sandbox, network policy, OS configuration, repository setting, dependency, data transfer or code. Every security or privacy mechanism needs Level 3 approval (engineering rules §3). Approving this specification later would approve the documented design, not its implementation (D-032).

---

## Appendix A. Changes from the earlier unreviewed GitHub draft

| Earlier draft | This draft | Reason |
|---|---|---|
| Workflow credentials: environment variables, a secrets file, PWA session-only values, host-bound definitions | No general vault; no node accepts credentials until OQ-S1 is decided; host binding kept as a candidate | EX-16; connector spec §12 |
| No AI-provider authentication | Approved narrow scope; investigation paths listed; PWA blocker | EX-16; Section H |
| No device trust or enrollment | Explicit pairing; trusted-device-assisted enrollment; separate trust and permission checks | Group D; J1 |
| SSRF "before any VPS" | Before any persistent runtime | Architecture §8 rule 6; D-044 |
| Post-MVP AI and MCP list | AI security section (minimum context, memory, provider uncertainty, visible activity) | Group O; T70–T72 |
| Connector isolation not covered | N1–N9 | Group N |
| Encryption at rest post-MVP | Required direction; mechanism open; backup encryption before backups | S4; Section J |
| Audit retention "1 year or 10,000 events" | Approved audit content; retention open | J6; database spec |
| No incident, update or privacy-center rules | S6, S7, S8 | Group S |
| Origin recommendation (GitHub organization) | Kept as an open product decision | C-116; PRD Q5 |
