# NEXUS Gate 2, Phase 1 Completion Report: repository foundation

**Status:** Built, 17 December 2026, for the product owner's review (D-074). Phase 1 was approved with the Gate 2 plan (D-073).
**Format:** engineering rules §11.

---

## 1. Implemented functionality

- **A pnpm workspace** (`pnpm-workspace.yaml`): `apps/*` and `packages/*`. pnpm is pinned with `packageManager: pnpm@12.29.0`; Node must be 22.12 or later (`engine-strict`).
- **Empty typed packages,** as ADR-0003 §1 names them. Each one only describes itself: its name, the phase that fills it, and whether it is platform-neutral.
  - `@nexus/schema`: Phase 2.
  - `@nexus/engine`: Phase 3.
  - `@nexus/nodes`: Phase 3.
  - `@nexus/storage`: Phase 4.
  - `@nexus/testing`: Phase 3.
- **`@nexus/worker`** (`apps/worker`): an empty command-line entry point. It prints that no workflow can run yet.
- **Strict TypeScript:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and project references built with `tsc -b`.
- **Lint and format:** ESLint 10 with `typescript-eslint`'s strict rules, and Prettier 3.
- **Tests:** Vitest 5. `pnpm run check` runs type-check, lint, the format check and the tests, in that order.
- **Package boundaries (ADR-0003 §1),** enforced in two ways:
  1. **ESLint rules:**
     - no package imports `apps/*` or `@nexus/worker`;
     - `schema`, `engine`, `nodes` and `testing` import no Node module (with or without `node:`) and use no Node-only globals (`process`, `Buffer` and others) or browser-only globals (`window`, `indexedDB` and others);
     - `schema` imports no other NEXUS package.
  2. **TypeScript:** the platform-neutral packages compile with no Node type definitions, so `process` doesn't even type-check there. Only `apps/worker` gets Node types.
- **CI** (`.github/workflows/ci.yml`), with read-only permissions and no third-party actions:
  - every pull request and every push to `main`: Linux, Node 24 and 22, a frozen-lockfile install, then every check;
  - macOS and Windows: weekly (Monday) and by hand.

**Not built, by design:** any workflow, execution or storage logic.

## 2. Files created or modified

**Created:**
- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.npmrc`;
- `tsconfig.base.json`, `tsconfig.json`, `tsconfig.test.json`;
- `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `vitest.config.ts`, `.gitignore`;
- `packages/{schema,engine,nodes,storage,testing}/{package.json,tsconfig.json,src/index.ts}`;
- `apps/worker/{package.json,tsconfig.json,src/main.ts}`;
- `tests/boundaries.test.ts`, `tests/packages.test.ts`;
- `.github/workflows/ci.yml`;
- this report.

**Modified:** the decision log (D-074) and the implementation plan's Gate 2 line.

`README.md`, `CLAUDE.md`, `docs/` and `proofs/` are excluded from Prettier, so formatting never rewrites them. The roadmap was not touched.

## 3. Architecture changes

None. The layout is ADR-0003 §1. `apps/pwa` and `apps/desktop` are not created (ADR-0003: "folders are created only when the phase that needs them begins").

## 4. Tests run and actual results

| Run | Result |
| --- | --- |
| This container, Node 24.24.0, `pnpm run check` | Type-check, lint and format clean; **22 of 22 tests passed** |
| This container, Node 22.24.0, clean build | **22 of 22 passed** |
| GitHub CI, pull request #66, Linux, Node 24 | Passed |
| GitHub CI, pull request #66, Linux, Node 22 | Passed |
| GitHub CI, run by hand on `main`, 17 December 2026: Windows, Node 24 and 22 | **Failed at the format check only.** Git on the Windows machine checked files out with Windows line endings (CRLF), so Prettier flagged all 30 files. Type-check and lint had passed. Fixed with `.gitattributes` (LF on every system); rerun below |
| macOS, same run | **Not run:** no macOS machine was assigned (as on 15 December) |
| GitHub CI, run by hand on the fix branch, 17 December 2026: Windows, Node 24 and 22 | **Passed** (every check) |

**What the 22 tests cover:**
- 11 boundary cases refused:
  - imports of `node:fs`, plain `fs`, `path/posix` and `node:child_process`;
  - the worker app imported by name and by path;
  - `schema` importing `engine`;
  - `process`, `Buffer`, `window` and `indexedDB` used in neutral packages;
- 2 allowed cases;
- the five packages exist;
- no package declares a dependency on an app;
- the packages link through the workspace;
- the worker runs.

**Mutation check (by hand):**
- turning the import rule off made 4 boundary tests fail;
- turning the globals rule off made 4 fail;
- putting `process.env` in the engine failed the type-check.

## 5. Known limitations

- **Lint is not type-aware yet** (`strict`, not `strictTypeChecked`). Type-aware rules need each linted file to be in a TypeScript project, and the boundary tests lint snippets at paths that don't exist. Recommended for Phase 2, once there is real code.
- **Vite comes with Vitest.** Vitest 5 needs Vite as a required peer, so pnpm installs it with Vitest. It is a test tool only, not listed in our own dependencies, and never shipped. Its native helper (`rolldown`) comes as a prebuilt binary; no install script runs.
- **Tests import the packages' built output** (`dist`), so `pnpm run test` builds first. A TypeScript-source path for tests could be added later if speed matters.

## 6. Remaining risks

| Risk | Mitigation |
| --- | --- |
| TypeScript 7 lands in `typescript-eslint` | Upgrade deliberately, one tool at a time, in its own pull request |
| macOS CI machines unavailable (as on 15 December) | Linux on every pull request; macOS weekly and by hand |
| CI is not yet required before merging | **The owner** turns it on: repository Settings → Branches → protect `main` → require the "Checks" Linux jobs |

## 7. Acceptance criteria (implementation plan §5)

| Criterion | Result |
| --- | --- |
| Clean install from the lockfile | **Passed** (`--frozen-lockfile`, in CI and locally) |
| Type-check, lint and tests pass locally and in CI | **Passed** (Linux, Node 24 and 22) |
| A boundary violation fails | **Passed** (11 refusal tests; the rules were mutation-checked) |
| No workflow, execution or storage logic exists | **Passed** |
| ADR-0003 §5 scope: tooling, CI, package skeletons with enforced rules, at least one passing test | **Passed** |

**Failed:** none on Linux. Windows first failed on line endings: a checkout setting, not the code (§4). It was fixed by adding `.gitattributes`, and Windows then passed on Node 24 and 22. macOS: no GitHub machine was assigned on either run; the weekly run will retry.

## 8. Deviations

None from the approved plan. One addition, disclosed: Vite comes as Vitest's required peer (§5).

## 9. Recommended next step

1. **The owner:** turn on "require status checks" for `main`.
2. **Phase 2, workflow definition**, needs:
   - `ajv`, approved by name in ADR-0003;
   - the OQ-5 decision, already made: reject, with a diagnosed error (D-073);
   - starting Phase 2 is its own approval.
3. **Phase 3's open values** (OQ-4, OQ-6, OQ-9, OQ-T1) are reviewed in Gate 2 plan §4.4 and wait for the owner's decision. They aren't needed until Phase 3.
