# NEXUS Security Specification

**Status:** Draft v0.1, not yet reviewed by the product owner  
**Date:** 11 December 2026  
**Scope:** The MVP's threat model and its controls: credentials in the worker and the PWA, redaction, outbound network rules (SSRF), file safety, the PWA's browser security, imported workflows, the supply chain, the public repository, and audit events. Post-MVP security (VPS access, OAuth, AI, MCP) is listed in §11 for later specs.

**Sources:**
- roadmap §2 principle 11, Phase 5 (credentials, redaction, audit), Phase 10 (code execution), Phase 14 (security), Part IV "Data protection";
- engineering rules §8 and §10; the approved architecture §8; the approved workflow and connector specs; ADR-0004;
- the execution and database specs (drafts);
- platform constraints C-116, C-131, C-132, C-501;
- decisions D-034 and D-036; PRD §6 criterion 8 and question Q3;
- readiness review §3 "Security and credentials"; consistency review M-13.

---

## 1. Summary

- **Secrets never sit next to workflows.** Workflows, exports, logs, history and both databases hold credential *names* only (§4).
- **Worker:** secret values come from environment variables, such as Codespaces secrets, or a private file outside the repository (§4.3).
- **PWA:** no secret is ever written to browser storage, because every GitHub Pages site of the account shares the PWA's origin (C-116). A secret the user wants to use is typed in for the session and kept in memory only (§4.4). This answers PRD question Q3.
- **A credential is sent only to the hosts it is bound to,** so a workflow, including an imported one, can't send a key somewhere else (§4.2).
- **The worker refuses requests to private and internal addresses by default** (§5).
- **Templates can't run code** (ADR-0004), and response data is always shown as text, never as a web page (§7).

## 2. What is protected

| Asset | Where it lives | Why it matters |
|---|---|---|
| Credentials (API keys, passwords) | Worker environment or secrets file; PWA memory | Misuse costs money or exposes accounts |
| Workflows | Both stores; exported files | They encode the user's automations and hosts |
| Execution data (inputs, outputs, responses) | Both stores | Can hold personal or business data |
| Files written by Save File | Worker output folder; PWA downloads | User data |
| The user's other systems | Reached by HTTP Request | NEXUS must not become a way to attack them |
| The repository and its pipeline | GitHub | Public (D-034); anything committed is published |

## 3. Threat model

| # | Threat | Example | Controls |
|---|---|---|---|
| T1 | Secret leaks into a workflow, export, log or commit | A user pastes an API key into a header | §4.1 secret checks; §6 redaction; §10 repository rules |
| T2 | Another site on the same origin reads PWA data | Any other `rekase27.github.io` Pages site can read the PWA's IndexedDB (C-116) | §4.4 no secrets in browser storage; §7.3 origin rules |
| T3 | A workflow sends a credential to the wrong host | A templated URL points an authenticated request elsewhere | §4.2 host binding |
| T4 | An imported workflow does something unexpected | A shared file calls unknown hosts or writes files | §7.4 review before first run; §4.2 host binding |
| T5 | Server-side request forgery from the worker | A request to `169.254.169.254` or `localhost` reaches internal services | §5 network rules |
| T6 | A response attacks the user interface | A response body contains script tags | §7.1 text-only rendering; §7.2 CSP |
| T7 | A template or input exhausts resources | Huge responses, deep data, pathological patterns | Workflow spec §10 limits; no regular expressions; ADR-0004 |
| T8 | Path tricks in Save File | `../../.ssh/config` as a file name | §9 file rules |
| T9 | A compromised dependency or CI action | A package update steals secrets | §10 supply chain |
| T10 | Someone with access to the device or codespace | Reads the database or secrets file | Out of scope for the MVP's controls beyond file permissions (§4.3); device security is the owner's. Encryption at rest is post-MVP (§11). |

## 4. Credentials

### 4.1 No secrets in definitions

- Workflow validation refuses secret-looking values (`SECRET_IN_DEFINITION`, workflow spec §6.2 and §8). **Final list** (resolves workflow spec W-3), compared without regard to case:
  - headers: `Authorization`, `Proxy-Authorization`, `Cookie`, `X-API-Key`, `API-Key`, `X-Auth-Token`;
  - any header, query parameter or variable whose name contains `token`, `secret`, `password`, `passwd`, `apikey`, `api_key`, `api-key`, `private_key` or `access_key`.
- This catches mistakes, not every secret. The real protection is that the supported way to authenticate, credential references, keeps values out of the workflow.

### 4.2 Credential definitions

A credential has a **definition**, which isn't secret and is stored in the runtime's `credentials` table (database spec §4.3), and a **value**, which is secret and is never stored there.

| Field | Meaning |
|---|---|
| `name` | How workflows refer to it: lower-case letters, digits and underscores. |
| `type` | `bearer` (sent as `Authorization: Bearer …`), `header` (a named header), `basic` (user name and password) or `query` (a named query parameter). |
| `headerName` / `paramName` | For `header` and `query`. |
| `allowedHosts` | **Required.** The exact host names this credential may be sent to, such as `api.example.com`. No wildcards in the MVP. |
| `description` | Optional, for the user. |

**How HTTP Request uses it** (workflow spec §6.2, the reserved `credential` field, now accepted):
1. The workflow names it: `"credential": { "ref": "example_api" }`.
2. After templates are evaluated, the URL's host must be in `allowedHosts`. If not, the step fails with `HOST_NOT_ALLOWED` and nothing is sent.
3. If the value isn't available (§4.3, §4.4), the step fails with `CREDENTIAL_UNAVAILABLE`, with outcome `none`.
4. The credential is applied only by the HTTP adapter, after templates are evaluated. **Templates can't read credentials**: there is no `credentials` root (ADR-0004).
5. On a redirect to a host not in `allowedHosts`, the credential is not sent again.

### 4.3 Worker: where values come from

| Source | How | Notes |
|---|---|---|
| Environment variable | `NEXUS_SECRET_<NAME>`, where `<NAME>` is the credential name in upper case | Recommended. In Codespaces, set as a Codespaces secret scoped to this repository; GitHub stores it encrypted, outside the repository. |
| Secrets file | `~/.config/nexus/secrets.json`, mapping names to values | Must be outside the repository and readable only by the user (mode `0600`). The worker refuses a file other users can read. |

The worker never writes secret values anywhere: not to the database, logs, backups or history.

### 4.4 PWA: session-only values

- A definition can be saved in the PWA. Its value can't.
- When a run needs a credential, the PWA asks for the value and keeps it **in memory only** until the app is closed or reloaded. It is never written to IndexedDB, `localStorage`, `sessionStorage`, the Cache API or a cookie.
- Because the app can be reloaded by the system (P-1), a resumed execution may ask for the value again.
- **Why not store it encrypted?** A key stored by the same origin can be used by any page on that origin, so encryption wouldn't protect against T2. A dedicated origin (§7.3) is the precondition for revisiting this.

## 5. Outbound network rules (SSRF)

Applies to the worker's HTTP adapter. Resolves connector spec C-1.

1. **Blocked by default:** loopback (`127.0.0.0/8`, `::1`), unspecified (`0.0.0.0/8`, `::`), private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`), shared (`100.64.0.0/10`), link-local including cloud metadata (`169.254.0.0/16`, `fe80::/10`), and multicast and reserved ranges.
2. **Checked on the address actually used:** the worker resolves the host, checks every resolved address, then connects to a checked address. This applies again to every redirect, so a name that changes its address between check and use can't get through.
3. **Setting `allowPrivateNetwork`,** default `false`, can be turned on by the user for local testing. Turning it on is an audit event (§8). **It must be off on any VPS** (architecture §8 rule 6).
4. A blocked request fails with `HOST_NOT_ALLOWED` and outcome `none`.
5. Only `http:` and `https:` are allowed (workflow spec §6.2).

The PWA relies on the browser: it can call only HTTPS hosts that allow CORS (C-131, C-132).

## 6. Redaction

1. **What is redacted:** every credential value in use, and the values of `Authorization`, `Proxy-Authorization`, `Cookie` and `Set-Cookie` headers.
2. **Where:** logs, error messages and `details`, step outputs and errors before they are saved, operation summaries, exports and audit events.
3. **How:** each value is replaced by `[redacted:<credential name>]` or `[redacted]`. A secret value is registered with the redactor the moment it is loaded, before it can reach any of the places above.
4. **Logs** don't include request or response bodies by default. A debug setting can include them, still redacted, and turning it on is an audit event.
5. A test feeds known secret values through every path above and checks none survives (§12).

## 7. PWA security

### 7.1 Untrusted content

- Everything from HTTP responses is untrusted (`external-untrusted`, connector spec §8.3).
- The PWA shows data as **text**: React's normal rendering, never `dangerouslySetInnerHTML`, never `eval` or `new Function`, never a URL from data opened without the user's tap.
- Downloaded files are offered with the MIME type the workflow set. HTML files are offered as `text/plain` unless the user changes that in the workflow.

### 7.2 Content Security Policy

GitHub Pages can't set response headers (C-503), so the PWA sets its policy in a `<meta http-equiv="Content-Security-Policy">` tag:

```text
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:;
connect-src https:; object-src 'none'; base-uri 'self'; form-action 'none'
```

No inline scripts, no third-party scripts, no analytics. `connect-src https:` is needed because HTTP Request calls user-chosen hosts.

### 7.3 The shared origin

- Every Pages site of the account is on `rekase27.github.io` (C-116). Any page there can read the PWA's storage.
- **Rule for the MVP:** the account must not host Pages sites with untrusted code. The proof page in `proofs/` is NEXUS's own (D-036).
- **Recommendation, for the product owner to decide before increment 2:** serve the PWA from a free GitHub organization created for NEXUS, giving it its own origin, `<organization>.github.io`. This must be decided before anyone keeps data in the PWA, because changing the address later loses stored data (PRD Q5; ADR-0003 §3). It also costs nothing (D-034).

### 7.4 Imported workflows

Before an imported workflow runs for the first time, the PWA and the command-line interface show:
- every host it calls (as far as templates allow knowing; templated hosts are shown as "decided at run time");
- the permissions it asks for (connector spec §6.3);
- the credentials it refers to, and their allowed hosts.

The user must confirm. Host binding (§4.2) means an imported workflow can't send the user's credential anywhere it isn't already allowed.

## 8. Audit events

Stored in the `audit` table (database spec §4.3), kept for 1 year or 10,000 events. Audit records never contain secret values.

| Event | Recorded |
|---|---|
| `credential.defined`, `credential.changed`, `credential.deleted` | Name, type, allowed hosts |
| `credential.used` | Name, host, execution ID (at most once per credential per execution) |
| `credential.refused` | Name, host, reason (`HOST_NOT_ALLOWED`, `CREDENTIAL_UNAVAILABLE`) |
| `workflow.imported`, `workflow.confirmed` | Workflow ID, version, hosts shown |
| `operation.resolved` | The user's choice for an uncertain operation (execution spec §9.3) |
| `settings.changed` | Which setting, old and new value, for `allowPrivateNetwork`, debug logging and the output folder |
| `store.backup`, `store.restore`, `store.export`, `store.import` | Time and file name |
| `network.blocked` | Host and the rule that blocked it |

## 9. Files

- **Names:** Save File's name rules (workflow spec §6.5) are enforced again by the file adapter, not only by validation.
- **Worker:** files are written only inside the configured output folder. The adapter resolves the folder's real path once, refuses a target whose real path is outside it, and never follows a symbolic link at the target name. Temporary files used for atomic writes (execution spec §6) are created in the same folder with an unguessable name.
- **PWA:** files go only to the user, through the download (D-038). The PWA never reads the user's files in the MVP.

## 10. Repository and supply chain

1. **Dependencies need approval** (engineering rules §3). Each request names the package, version, why it's needed and its alternatives.
2. **The lockfile is committed.** CI installs with `pnpm install --frozen-lockfile`.
3. **CI runs `pnpm audit --prod`** and fails on high or critical advisories, unless the product owner accepts a specific advisory in writing (decision log).
4. **GitHub Actions** are pinned to full commit SHAs and run with `permissions: contents: read` unless a job needs more.
5. **GitHub's free features for public repositories** should be switched on by the product owner in the repository's security settings: Dependabot alerts, secret scanning and push protection. Claude can't change those settings from this session.
6. **Never committed:** secrets, `.env` files, the worker's data folder (`.nexus-data/`), backups, exports and logs. Phase 1 adds these to `.gitignore`.
7. **Arbitrary code execution** stays out: no code nodes, no `eval`, no JavaScript in templates (roadmap Phase 10; ADR-0004).

## 11. Post-MVP security (for later specs)

| Topic | When |
|---|---|
| Authenticating the PWA or devices to a VPS worker; how secrets reach a VPS | With the VPS (roadmap Phase 12) |
| OAuth flows and token refresh | With the connector framework (roadmap Phase 6) |
| Encryption at rest for the worker database and secrets file | With the VPS or a desktop app |
| AI: data classification rules, prompt injection, tool permissions | NexusAI (roadmap Phase 7) |
| MCP: server trust, tool pinning, authentication | Roadmap Phase 11 |
| Sandboxed code execution | A separate security project (roadmap Phase 10) |

## 12. Tests that this spec requires

1. Secret checks: every name in §4.1 refused in headers, query parameters and variables.
2. Host binding: a credential is never sent to a host outside `allowedHosts`, including through a templated URL and through a redirect.
3. PWA storage: after a run that used a credential, IndexedDB, `localStorage`, `sessionStorage` and the Cache API contain no trace of the value.
4. Redaction: known values fed through every path in §6 never appear in logs, stored records, errors or exports.
5. SSRF: each blocked range refused, including through a redirect and a name that resolves to a blocked address.
6. File safety: path traversal, absolute paths, symbolic links and reserved names refused.
7. Rendering: a response containing HTML and script is shown as text and runs nothing.
8. Audit: every event in §8 is recorded, without secrets.

## 13. New error codes

Added to connector spec §9:

| Code | Category | Meaning |
|---|---|---|
| `CREDENTIAL_UNAVAILABLE` | capability | The workflow needs a credential whose value isn't available in this runtime or session. |
| `HOST_NOT_ALLOWED` | network | The request was refused before sending: the host isn't allowed for the credential, or is a blocked address (§5). |

## 14. Open items

| # | Item | Owner |
|---|---|---|
| S-1 | Whether the PWA gets its own origin through a GitHub organization (§7.3) | Product owner, before increment 2 |
| S-2 | Switching on Dependabot alerts, secret scanning and push protection (§10) | Product owner, in GitHub settings |

## 15. Approval

| Field | Value |
|---|---|
| Reviewed by | — |
| Approved on | — |
| Changes requested | — |

This document is a Draft until the product owner reviews it and fills in this table.
