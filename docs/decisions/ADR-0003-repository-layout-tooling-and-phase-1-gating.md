# ADR-0003: Repository layout, tooling, PWA hosting and Phase 1 gating

- **Status:** Accepted. **§5 read with D-044 (11 December 2026):** the Phase 1 exception is not authorization to implement; the Gate 0 / Gate 1 sequence governs. §1 to §4 stand.
- **Date:** 2026-12-07
- **Decided by:** Product owner, on the lead engineer's recommendation
- **Related:** Decision log "Before Phase 1" items; Cross-Platform Consistency Review decisions P1-4, P1-8 and the Phase 0 gate; ADR-0002

## Decision

### 1. One monorepo, using pnpm workspaces

```text
apps/
  worker/            Headless Node runtime and command-line interface (ADR-0002)
  pwa/               React + TypeScript PWA (created in build step 2)
  desktop/           Tauri shell (deferred, ADR-0002)
packages/
  schema/            Workflow JSON Schema and validator
  engine/            Platform-neutral workflow engine
  nodes/             MVP node implementations
  storage/           Storage adapter interface, in-memory adapter, SQLite adapter (IndexedDB later)
  testing/           Shared workflow fixtures and conformance tests
docs/
  decisions/         Architecture Decision Records
  (specifications and reviews)
```

**Dependency rules, enforced by tooling in Phase 1:**
- `packages/*` may not depend on `apps/*`.
- `packages/engine` and `packages/schema` may not import Node-only, browser-only or Tauri APIs.
- Platform-specific code lives only in `apps/*` or in clearly named adapter packages.

Folders are created only when the phase that needs them begins. Phase 1 creates no `apps/pwa` or `apps/desktop` code.

### 2. Tooling

| Concern | Choice |
|---|---|
| Runtime | Node.js 24 (LTS), as installed in the Codespace |
| Package manager | pnpm workspaces |
| Language | TypeScript with strict mode |
| Tests | Vitest |
| Lint and format | ESLint and Prettier |
| Workflow schema | JSON Schema as the source of truth, validated with Ajv. A JSON Schema file can also be reused by any future native app. |
| CI | GitHub Actions: install, type-check, lint, test on every pull request |

Exact package versions are pinned in the lockfile when Phase 1 installs them.

### 3. PWA hosting (P1-4)

- The PWA will be served from **GitHub Pages** for this repository: free for a public repository, HTTPS, and a fixed address.
- Browser storage is tied to the web origin, which for GitHub Pages is `rekase27.github.io` and is shared by every Pages site under that account.
- **Moving to a custom domain later changes the origin, and data stored under the old origin is not carried over.** If a custom domain is wanted, it must be chosen before anyone relies on data stored in the PWA.

### 4. Documentation naming

- Existing documents keep their current names and locations in `docs/`.
- New Architecture Decision Records go in `docs/decisions/` as `ADR-NNNN-short-title.md`.
- New specifications go in `docs/` using the `NEXUS-<NAME>.md` pattern from the roadmap's Phase 0 list.

### 5. Phase 1 may start before the full Phase 0 specification set is accepted

*Note (D-044, 11 December 2026): this exception does not authorize implementation. Gate 0 (reconciled, testable specifications) and Gate 1 (feasibility evidence) come first, and starting any phase still needs the product owner's explicit approval.*

This is a deliberate deviation from the roadmap's Phase 0 exit condition ("No unresolved critical architectural decisions remain"), approved by the product owner on 2026-12-07.

**Why:** Phase 1 only creates tooling, CI and empty packages with enforced boundaries. It contains no workflow, execution or storage logic, so it doesn't depend on those specifications.

**Gates that still apply:**

| Before | Must be written and accepted |
|---|---|
| Phase 1 begins | ADR-0001 to ADR-0003 merged; the PRD's MVP node list confirmed |
| Phase 2 (workflow definition) | Workflow specification |
| Phase 3 (core engine) | Execution specification (state machine, checkpoints, ownership) and connector/capability specification |
| Phase 4 (durable execution) | Database specification, including the storage adapter contract and its transaction rules |
| Phase 5 (storage and security) | Security specification, including the PWA credential policy |

**Phase 1 scope is fixed:** repository tooling, CI, package skeletons with enforced dependency rules, and at least one passing test. Engine behaviour is out of scope.
