# NEXUS Gate 2, Phase 2 Completion Report: workflow definition

**Status:** Built, 17 December 2026, for the product owner's review (D-076). Phase 2 was approved to start with `ajv` (D-075). The items left for Phase 3 (the browser hash test, the run-time graph fixtures) were completed there ([report](NEXUS-GATE-2-PHASE-3-REPORT.md), D-077).
**Format:** engineering rules §11.

---

## 1. Implemented functionality

`@nexus/schema` now holds everything that defines and checks a workflow. It runs no workflow; that is Phase 3.

- **The workflow JSON Schema** (`schemas/workflow.schema.json`, draft 2020-12): workflow spec §3 and §4. Unknown fields are refused at every level, so a typo is caught.
- **The node-manifest meta-schema** (`schemas/node-manifest.schema.json`): connector spec §6. It checks, among other things, that:
  - a trigger has no inputs;
  - every other node has time limits;
  - a node whose side effects depend on its settings says how.
- **The five MVP node manifests** (`manifests/`): Manual Trigger, HTTP Request, Condition, Transform/JSON and Save File, each with its config schema (workflow spec §6). The fields that accept templates are marked `x-nexus-template`.
- **The validator** (`validateWorkflow`): all three stages of workflow spec §9, and all 21 validation codes. It reports every problem, not just the first. Stage 1 failing stops the later stages, because they need a well-formed document.
- **Ajv without run-time code generation.** Ajv normally builds its checks with `new Function`, a form of `eval`, which the security spec forbids (§15 item 6) and which a strict PWA Content Security Policy would block. A build-time script (`scripts/generate.mjs`) uses Ajv's standalone mode to write the checks out as plain code in `src/generated/validators.ts`. A test fails if that file is out of date, or if it contains `eval`, `new Function` or `require`. Only two small Ajv helpers are loaded at run time: deep equality and string length.
- **Diagnosed errors (D-073, following the Handover).** Every problem has:
  - a code and a plain-language message saying what was found;
  - a separate hint saying what to do;
  - a JSON Pointer path to the field;
  - the node's ID and type;
  - evidence in `details`;
  - a structured fingerprint: code, node type and field, with positions removed, so the same mistake is recognised again;
  - the assessment "likely workflow problem".

  Everything is decided without AI, and nothing later can override it.
- **`maxAttempts` above 3 is rejected (D-073, OQ-5),** for every node type, side-effect-free ones included (ESR-2). The message reads: "This node asks for 5 attempts in total; the most allowed is 3 (one try and at most two automatic retries)". The hint explains why a higher number wouldn't help.
- **Templates (ADR-0004, workflow spec §7):** a small hand-written parser and evaluator.
  - It reads values and nothing else: no operators, no functions, no code.
  - A single reference keeps its type; mixed text becomes a string.
  - `\{{` is a literal `{{`.
  - Limits: 50 references per string, 32 path steps.
  - A missing path raises `REFERENCE_NOT_FOUND`, except in Condition, which gets a "missing" marker (§6.3).
- **Reference checks:**
  - a node may refer only to nodes on its path from the trigger (`REFERENCE_NOT_UPSTREAM`);
  - variables must exist (`UNKNOWN_VARIABLE`);
  - a `{{` in a field that takes no templates is a warning (`TEMPLATE_NOT_ALLOWED`).
- **Secret and header checks:**
  - written-in secret-looking values are refused, and the value is never copied into the problem;
  - the Fetch standard's forbidden headers are refused;
  - a `credential` field on HTTP Request is refused with the reason (D-049).
- **Limits** (workflow spec §10 and §8):
  - 1 MiB per document;
  - 100 nodes and 200 edges;
  - 64 KiB per node config;
  - 50 variables, 64 KiB in total;
  - each node's time limit within its manifest's maximum.
- **Canonical JSON (RFC 8785) and the definition hash** (§11.3), written in the package with no new dependency. It uses the platform's SHA-256 (`crypto.subtle`), which Node and browsers both have.
- **The migration framework** (§11.1, §11.4; connector spec §10):
  - schema-version support: 1.0 is read, a newer minor or major is refused with `SCHEMA_TOO_NEW`, and an older major is migrated one step at a time;
  - node type-version upgrades, one version at a time, never downgrading.

  No real migration exists yet, because 1.0 is the only version.
- **Requirements (§14):** capabilities and permissions worked out from the nodes, the stage 3 capability check, and each HTTP node's side-effect class from its method.

## 2. Files created or modified

**Created:**
- `packages/schema/schemas/workflow.schema.json` and `node-manifest.schema.json`;
- `packages/schema/manifests/*.json` (five);
- `packages/schema/scripts/generate.mjs`;
- `packages/schema/src/`:
  - `generated/validators.ts`, which is generated;
  - `canonical.ts`, `migrate.ts`, `pointer.ts`, `problems.ts`, `registry.ts`, `requirements.ts`, `secrets.ts`, `template.ts`, `translate.ts`, `validate.ts`, `globals.d.ts`;
- `packages/schema/test/`:
  - 11 test files and a helper;
  - `fixtures/valid` (3), `fixtures/invalid` (30) and `fixtures/hash` (3);
- this report.

**Modified:**
- `packages/schema/package.json`: the `ajv` 8.20.0 dependency and a `generate` script;
- `packages/schema/src/index.ts`: the public exports;
- `pnpm-lock.yaml`;
- `eslint.config.js`:
  - the generated file is not linted;
  - build scripts get Node's `process` and `console`;
  - the platform-neutral rules apply to `src/` only, so a package's own tests can read fixture files;
  - `!` is allowed in tests;
  - unused names starting with `_` are allowed.
- `.prettierignore`: the generated file;
- the decision log (D-076), the Gate 2 plan, the implementation plan's Gate 2 line, and the docs index.

The roadmap was not touched.

## 3. Architecture changes

None. Phase 2 is the plan's "workflow definition" phase in `packages/schema`, per ADR-0003 §1 and ADR-0004. Generating the validators at build time is how ADR-0003's Ajv choice meets the security spec's no-`eval` rule. It changes no decision.

## 4. Tests run and actual results

| Run | Result |
| --- | --- |
| This container, Node 24.24.0, `pnpm run check` | Type-check, lint and format clean; **189 of 189 tests passed** (167 new in `packages/schema`, 22 from Phase 1) |
| This container, Node 22, the CI command (`npx -p node@22 … pnpm install --frozen-lockfile && pnpm run check`) | **189 of 189 passed** |
| GitHub CI, pull request #69, Linux, Node 24 and 22 | **Passed** (every check) |

**What the tests cover (workflow spec §15):**

| §15 item | Covered by |
| --- | --- |
| 1. Valid fixtures load, validate, serialize and load again unchanged, including the §3.1 example | `fixtures.test.ts`: 3 fixtures; the example also passes stage 3 for both a worker-like and a PWA-like capability report |
| 2. Invalid fixtures, at least one per code, checked for code and path | `fixtures.test.ts`: 30 fixtures covering all 21 codes. Each one checks the exact list of codes and paths, a non-empty message and hint, and a fingerprint. A test fails if any §9 code has no fixture |
| 3. Graph fixtures | `graph.test.ts`: every valid fixture is a tree rooted at one trigger; both Condition branches and an error port are used; an output feeding several nodes is allowed. **Execution order and skipped branches are run-time behaviour, tested with the engine in Phase 3** |
| 4. Template fixtures | `template.test.ts`: every root and path form, escaping, 13 refused forms (including function calls and operators), type keeping, mixed text, missing paths, Condition's missing marker, and both limits |
| 5. Node fixtures | `every-node-and-option` uses each node, all 16 Condition operators, all three Transform operations, every HTTP method, body type and response format, and every Save File format and `ifExists` choice. Refused combinations: a body with GET, a `right` value with a one-value operator, and others |
| 6. Migration fixtures | `migrate.test.ts`: before-and-after fixtures with a test-only migration, input never changed, and refusal of a missing step, a wrong target version and a downgrade |
| 7. Hash fixtures, Node side | `canonical.test.ts`: the RFC 8785 example and key-order vectors. The hashes of 3 fixtures match a separate Python implementation. The hash ignores `ui`, `meta`, `version` and key order, but not the definition. **The browser side runs in Phase 3**, when Playwright is added (D-075, OQ-T1) |

**Also tested:**
- D-073 diagnosis: 1 to 3 attempts accepted, and 4, 5 and 100 refused, with:
  - the message, hint, details and fingerprint;
  - the same fingerprint for the same mistake;
  - side-effect-free nodes included.
- No secret value appears in any problem.
- The full forbidden-header list and the secret-name lists.
- Limits at and just past each boundary.
- The registry refuses duplicates and bad manifests.
- The generated validators are current and contain no `eval`, `new Function` or `require`.

**Mutation check:** 17 deliberate breakages, each run against the tests. Examples:
- the cycle check removed;
- keys left unsorted in the hash;
- the escape rule ignored;
- `Authorization` no longer treated as a secret;
- the D-073 diagnosis lost;
- limits off by one;
- stage 1 no longer stopping the later stages.

The first run caught 14. The 3 missed (the `Sec-` header prefix, stage 1 stopping, and a templated value under a non-prefix rule) showed gaps in the tests, not bugs, and tests were added for them. **17 of 17 are now caught.**

## 5. Known limitations

- **The browser half of the hash conformance test** waits for Phase 3 and Playwright, as planned.
- **Execution order and skipped branches** are checked with the engine in Phase 3.
- **Lint is still not type-aware** (Phase 1 §5). It can be turned on with the engine code in Phase 3.
- **Templated values decide some checks only at run time.** Two examples:
  - a URL that starts with `{{ vars.base }}` can't be known to be `http:` before the run, so stage 3 doesn't report it, and the engine must check again just before the node runs;
  - a secret-named header whose value is only a reference (`{{ input.id }}`) passes, because no secret is written in.
- **The security spec's §6.4 secret-name list is Proposed.** It adds `Cookie`, `X-Auth-Token`, `passwd`, `api-key`, `private_key` and `access_key` to the workflow spec's approved list. The validator uses the longer list, which only refuses more, and D-049 already allows no workflow credentials. If the owner rejects §6.4, the extra names can be removed.

## 6. Remaining risks

| Risk | Mitigation |
| --- | --- |
| Someone edits a schema or manifest without regenerating | The `--check` test fails CI until `pnpm --filter @nexus/schema generate` is run |
| Ajv's standalone output changes in a future Ajv version | Ajv is pinned at 8.20.0. The generator refuses output that still contains `require`, `new Function` or `eval` |
| A rule wrongly refuses a real workflow | Every refusal names the field and the fix. The §3.1 example and a fixture using every option pass |
| CI is not yet required before merging | **The owner** turns it on: Settings → Branches → protect `main` → require the "Checks" Linux jobs |

## 7. Acceptance criteria (Gate 2 plan, Phase 2)

| Criterion | Result |
| --- | --- |
| Workflow spec §15 fixtures pass: valid, invalid, graph, template, node, migration, hash | **Passed on Node** (§4). The browser hash half and the run-time graph half are scheduled for Phase 3, as the plan has them |
| The format part of architecture proof 5 (D-039) | **Passed:** branching, error ports and the tree rules |
| OQ-5 applied: reject, diagnosed the Handover's way (D-073) | **Passed** |
| No `eval` (security spec §15 item 6) | **Passed:** validators generated at build time, and tested |
| Only the approved dependency added | **Passed:** `ajv` 8.20.0, approved by name |

**Failed:** none.

## 8. Deviations and findings for the owner

No deviation from the approved plan. Three findings in the approved workflow spec, each handled in the most permissive safe way and marked `ASSUMPTION` where it is made:

1. **Variable names.** §8 says variable names follow the node-ID rules, which are lower case only. But the approved §3.1 example, which §3.1 makes a conformance fixture, uses `apiBase`. The validator accepts a lower-case first letter followed by letters of either case, digits and underscores, so the example stays valid. Node and edge IDs stay lower case only.
   **Owner decision:** keep this, or make the example lower case.
2. **Workflow IDs.** §3.2 says `wf_` followed by a 26-character ULID. The §3.1 example `wf_01JEXAMPLE0000000000000000` contains `L`, which isn't a ULID character. The validator accepts 26 upper-case letters or digits. New IDs will be real ULIDs when NEXUS makes them (Phase 3 and later).
3. **`delayMs`.** §4.2 says the old per-node `delayMs` is ignored and not part of new documents. The schema still accepts it (0 to 60,000), so older files open, and the engine ignores it.

## 9. Recommended next step

1. **The owner:** turn on "require status checks" for `main` (still off).
2. **The owner, when convenient:** the variable-name choice in §8 item 1. Nothing waits on it.
3. **Phase 3, core engine** (`packages/engine`, `packages/nodes`):
   - its values are decided (D-075: OQ-4, OQ-6, OQ-9 and OQ-T1);
   - Playwright with Chromium and WebKit is approved for its CI;
   - it also completes the browser hash test and the run-time graph fixtures.

   Starting Phase 3 is its own step under engineering rules §11.
