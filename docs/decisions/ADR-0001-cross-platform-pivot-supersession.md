# ADR-0001: The cross-platform pivot supersedes the native-Swift sections of earlier documents

- **Status:** Accepted. **Decision 1 (precedence) superseded by D-042, 11 December 2026**; the rest stands.
- **Date:** 2026-12-07
- **Decided by:** Product owner, on the lead engineer's recommendation
- **Related:** Decision log D-003, D-004, D-005, D-010, D-011; Cross-Platform Consistency Review findings X-2, X-3, X-4, X-9

## Context

The original roadmap (`docs/NEXUS-Development-and-Integration-Roadmap.md`, "RM") assumed a native Swift/SwiftUI app for iPad and iPhone. On 7 December 2026 the product owner approved a cross-platform direction instead: a React/TypeScript PWA for iPad and iPhone, Tauri as the proposed desktop shell, and native Apple development deferred (decision log D-003 to D-011).

No document recorded which parts of the earlier documents that decision replaced. RM Part IV tells implementers to follow "the approved architecture and specifications", and RM is one of them. An implementer could therefore still follow RM's Swift plan. RM §2 principle 15 also requires an impact assessment for architectural deviations, and none had been written.

## Decision

1. **Precedence.** *(Superseded by D-042 on 11 December 2026: authority is now by domain, as set out in [`docs/README.md`](../README.md#document-authority). The list below is kept for history. An older ADR no longer overrides a later product decision.)* Where documents conflict, the most specific later decision wins, in this order:
   1. Architecture Decision Records in `docs/decisions/` (newest first)
   2. `docs/NEXUS-PHASE-0-DECISION-LOG.md`
   3. `docs/NEXUS-REVISED-CROSS-PLATFORM-ARCHITECTURE.md`
   4. `docs/NEXUS-Development-and-Integration-Roadmap.md`
   5. Review documents (workspace review, readiness review, consistency review), which are findings and recommendations, not decisions
2. **The roadmap stays unchanged** as the historical source. Its principles, reliability rules, security rules and phase intent still apply unless superseded below.
3. **Superseded sections:**

| Document | Section | Superseded by | What still applies |
|---|---|---|---|
| RM | Phase 1 "Initial repository structure" (Swift app, Swift Packages, `NEXUS/` root) and its "Platform constraint" | ADR-0003, D-005 | Phase 1 objective and acceptance criteria, applied to the new stack |
| RM | Phase 5 "Implement SQLite with GRDB" and "Implement Keychain credential storage" | D-008, ADR-0002 | All storage principles, domains and acceptance criteria. Credentials still never appear in workflows, logs or exports. |
| RM | Phase 9 iPad/iPhone native integration lists, the Apple integration scope table, and CloudKit synchronization as the sync technology | D-003, D-011 | Platform constraints. Native integrations return only with a native app. |
| RM | Part II release names ("NEXUS Apple Edition" and others) | The future implementation plan | The rule that a release is approved only when its acceptance criteria pass |
| RM | Part IV references to Swift, GRDB, Keychain and CloudKit as the implementation technology | This ADR, ADR-0002, ADR-0003 | All engineering rules |
| RM | §2 principle 1, "iPad is the primary control center", read as controlling other devices' jobs | ADR-0002 (no cross-device control in the MVP) | iPad remains the primary interface |
| Workspace review | R3: "Preserve Swift/SwiftUI… Do not substitute a Node web app for the native app" | D-003, D-005, D-010, D-011 | Codespaces cannot build signed Apple apps (still true) |
| Readiness review | Swift-specific recommendations: CKSyncEngine, GRDB constraints, Foundation Models, Keychain access groups, Secure Enclave, App Attest; decision #2 (Mac / Apple developer account) | D-010, D-011 | Platform-neutral findings: workflow schema gaps, execution semantics, job ownership, MCP, security |

## Impact assessment

**What the pivot gives up for now, until a native app exists:**
- Shortcuts and App Intents integration
- EventKit (Calendar, Reminders) and Contacts access
- Keychain credential storage on iPad and iPhone
- CloudKit sync
- Native background tasks and native notifications
- Security-scoped access to the Files app

**What it gains:**
- Development and testing without a Mac or paid Apple services (D-010)
- One TypeScript codebase for the engine, the PWA, a future desktop app and an optional VPS
- Delivery to iPad and iPhone through Safari without App Store review

**New constraints it introduces (see ADR-0002):**
- Browser CORS limits outbound HTTP calls from the PWA.
- Browser storage can be evicted, and its location is tied to the PWA's web address.
- Browsers have no secure credential store equivalent to the Keychain.
- PWAs have no reliable background execution in Safari.

"Apple-first" now means an iPad- and iPhone-first user experience delivered through Safari. Native Apple integrations are deferred along with the native app.

## Consequences

- Implementers follow the precedence order above, and must stop and report any conflict it doesn't settle. *(Since D-042: implementers follow the domain-based authority in `docs/README.md` and stop and ask on any cross-domain conflict or ambiguity.)*
- The future implementation plan (`NEXUS-IMPLEMENTATION-PLAN.md`) will replace RM Parts I and II for sequencing.
