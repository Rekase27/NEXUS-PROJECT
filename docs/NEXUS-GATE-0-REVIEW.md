# NEXUS Gate 0 Review

**Status:** **Gate 0 passed, 12 December 2026 (D-048).** Approved by the product owner, with OQ-S1 and OQ-S7 decided (D-049, D-050).
**Purpose:** The formal Gate 0 review that T10 requires before implementation. It checks each T10 item against the documents, says what is done, what is deliberately deferred and why that doesn't block the proposed scope, and lists the decisions only the product owner can make.

**Labels:** **Approved**, **Proposed** and **Open** as in the specs. A Draft binds only where it repeats an approved decision (D-042).

---

## 1. Verdict (Proposed)

The GitHub specification set is now **complete as Drafts and reconciled** with D-042 to D-047 and the Handover's 11 December decisions. Every traceability row has a final status, and every target document exists.

Gate 0 can pass when the product owner:
1. approves PRD v0.3 in Notion;
2. approves the Drafts listed in §3, or asks for changes;
3. answers the questions in §5 marked "before Gate 0";
4. accepts the deferrals in §4.

## 2. T10 checklist

| # | T10 requires | Where | State |
|---|---|---|---|
| 1 | Reconciled documents | D-042 to D-047; docs README; traceability table | Done as Drafts |
| 2 | MVP and platform boundaries | Notion PRD v0.3 (approved 12 Dec 2026); implementation plan §1, §6, §9A; §6 below | Done |
| 3 | Execution ownership and recovery | Execution spec §9, §11 | Behaviour Approved; ownership mechanism deferred to proof G1-5 (§4) |
| 4 | Testable persistence and storage contracts | Database spec; testing standards §4 to §5 | Done as Draft; library choice deferred to DB-P1 |
| 5 | Coordinator authority and registration | Architecture §15; execution spec; implementation plan §7 | Direction Approved (Group A; Section D); mechanism deferred to Gate 4 (§4) |
| 6 | Threat and security designs | Security spec; threat model | Done as Drafts; device-trust protocol deferred to Gate 4 (§4) |
| 7 | AI-provider authentication assumptions validated on target platforms | Security spec §6.2; threat model TM-02; proof G1-9 | **Not validated.** EX-16 blocker for the PWA (§4) |
| 8 | Connector boundaries and network protections | Connector spec; security spec §8 | Done as Drafts |
| 9 | Acceptance tests and release blockers | Testing standards; threat model §8 | Done as Drafts |
| 10 | Implementation dependencies and limitations | Implementation plan §4 to §10 | Done as Draft |

## 3. Documents for approval

| Document | Status |
|---|---|
| Notion PRD v0.3 | Draft, in Notion |
| [Execution spec](NEXUS-EXECUTION-SPEC.md) | Draft v0.1 |
| [Database spec](NEXUS-DATABASE-SPEC.md) | Draft v0.1 |
| [Security spec](NEXUS-SECURITY-SPEC.md) | Draft v0.1 |
| [Threat model](NEXUS-THREAT-MODEL.md) | Draft v0.1 |
| [Testing standards](NEXUS-TESTING-STANDARDS.md) | Draft v0.1 |
| [Implementation plan](NEXUS-IMPLEMENTATION-PLAN.md) | Draft v0.1 |
| [Roadmap traceability](NEXUS-ROADMAP-TRACEABILITY.md) | Draft |

The workflow spec, connector spec and architecture are approved documents, updated by reconciliation notes. Their reconciled parts follow the approved Handover decisions.

## 4. Deferrals that don't block the proposed scope (Proposed)

T10 lets an item stay open only when it is explicitly deferred and shown not to block the proposed scope.

| Open item | Deferred to | Why it doesn't block Gate 0 |
|---|---|---|
| Ownership, lease and fencing mechanism | Gate 1 proof G1-5 | Needed before Phase 4 (durable execution), not before specifications. The required behaviour is already Approved. |
| Runtime identity, pairing and device trust protocol (OQ-S2) | Gate 4 | The first release must work with one runtime (Group A). Gates 2 and 3 don't use the runtime network. |
| PWA-only AI-provider sign-in (EX-16; OQ-S12) | Gate 1 proof G1-9 | **Partly blocking.** It doesn't block the engine or the PWA without AI. It does block the AI Supervisor on the PWA, which is first-release scope (T4). If G1-9 fails, the owner decides how the PWA reaches AI (for example through a user-owned runtime). |
| Crypto, key storage and backup encryption (OQ-S8) | Gate 3, per platform | Behaviour is Approved (S4); mechanisms are chosen per platform with evidence. |
| Connector isolation per platform (OQ-S3) | Gate 3 | The five official nodes run in the engine; isolation matters for later connectors. |
| SQLite library (`better-sqlite3` conditional) | Gate 1 proof G1-1 | The persistence contract doesn't depend on the library. |
| Numbers: limits, retention, performance, coverage | The phase that needs them | Approved direction; numbers need measurement. |
| macOS and Windows designs and test hardware (OQ-T2) | Gate 3c and 3d | Staged delivery is Approved (T2); the owner has no desktop (D-018). |

## 5. Decisions only the product owner can make

| ID | Decision | Needed before |
|---|---|---|
| — | Approve PRD v0.3 (Notion) | Gate 0 |
| — | Approve, or ask for changes to, each Draft in §3 | Gate 0 |
| — | Accept the deferrals in §4 | Gate 0 |
| OQ-S1 | Whether any workflow node may use credentials in the first release | Gate 0 (it changes scope) |
| OQ-S7 | Whether the PWA moves to its own web address before real data is stored | Gate 0 (moving later loses browser data) |
| OQ-P1 | How Gate 1 tests engine conformance before Gate 2 builds the engine | Gate 1 |
| OQ-S11 | Switch on Dependabot alerts, secret scanning and push protection | Recommended now |
| OQ-T1, OQ-P2 | Approve the browser test tools and the Phase 1 dependency list | Gate 1 and Phase 1 |
| OQ-T2 | Where macOS and Windows tests run | Gate 1 (G1-7) |
| OQ-P3 to OQ-P5 | Platform order; UI stack; whether the PWA stage may start before Gate 4 designs | Gate 3 |
| OQ-T3, OQ-TM1 to OQ-TM3 | Independent security review; threat model scale, residual-risk statements, second reviewer | Gate 5; threat model approval |

## 6. Platform support matrix (Proposed; from approved facts)

The gap audit asks for this matrix before Gate 0. Every cell restates an approved decision or a recorded proof; nothing here is new scope.

| | iOS/iPadOS PWA | macOS | Windows | User-owned server or cloud |
|---|---|---|---|---|
| Role | Initial mobile path (Section A) | First-class runtime, staged (T2) | First-class runtime, staged (T2) | Optional; never mandatory (Section A) |
| Execution | Foreground only; recoverable after reload or suspension (architecture §6) | Persistent | Persistent | Persistent |
| Store | IndexedDB (Section B) | SQLite (Section B) | SQLite (Section B) | SQLite (Section B) |
| Scheduled triggers | No | Yes, once proven (Q1) | Yes, once proven (Q1) | Yes, once proven (Q1) |
| Secrets | None in browser storage (T6; Section H) | Platform secure storage | Platform secure storage | Protected server storage |
| AI Supervisor | Only if G1-9 passes on the PWA | After G1-9 on macOS | After G1-9 on Windows | After G1-9 |
| HTTP Request | Limited by browser CORS (platform constraints) | Yes, with SSRF protection (C-1) | Yes, with SSRF protection (C-1) | Yes, with SSRF protection (C-1) |
| Save File | Offers the file to the user (ESR-6) | Allowed folders (N2) | Allowed folders (N2) | Allowed folders (N2) |
| Evidence so far | Proofs P-1 to P-3 (platform constraints §6) | None (no hardware) | None (no hardware) | None |
| Delivery stage | Gate 3a | Gate 3c or 3d | Gate 3c or 3d | Gate 3b |

## 7. Approval

| Field | Value |
|---|---|
| Reviewed by | Product owner |
| Gate 0 passed on | 12 December 2026 (D-048) |
| Changes requested | None. OQ-S1 decided: no workflow credentials in the first release (D-049). OQ-S7 decided: own origin through a free GitHub organization (D-050). PRD v0.3 approved. |
