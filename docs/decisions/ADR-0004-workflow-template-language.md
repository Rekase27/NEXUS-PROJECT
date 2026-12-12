# ADR-0004: Workflow template language and structured conditions

- **Status:** Accepted. Checked against D-042 to D-045 on 11 December 2026: no conflict found; unchanged.
- **Date:** 2026-12-08
- **Decided by:** Product owner, on the lead engineer's recommendation
- **Related:** `NEXUS-WORKFLOW-SPEC.md` §6.3 and §7; decision log "Deliberately left open" (expression and data-reference language) and D-041; readiness review §3; consistency review K-12; architecture §8 rule 4

## Context

Workflows need a way for one node to use data from earlier nodes. The roadmap's example had none (readiness review §3). Expression languages that run JavaScript amount to running arbitrary code, which the architecture forbids (§8 rule 4; PRD §7). A full safe expression language needs a parser and evaluator, which is real work (consistency review K-12).

## Decision

1. **Data is referenced with read-only templates:** `{{ <root>.<path> }}`. The roots are `input`, `nodes.<id>.output`, `vars`, `workflow` and `execution`. Paths use `.name`, `["key"]` and `[0]`.
2. **Templates have no operators, functions or code.** They only read a value and put it in place. A string that is exactly one reference keeps the value's type; mixed text produces a string.
3. **References are checked before running:** a reference may only name a node on the path between the trigger and the node using it.
4. **Conditions are structured rules,** not text expressions: a left value, an operator from a fixed list, and a right value.
5. **Calculations and text functions are not in the MVP.** If needed later, they arrive as dedicated nodes or as a new, separately approved language, never as code in templates.

The full rules are in `NEXUS-WORKFLOW-SPEC.md` §6.3 and §7.

## Consequences

- No arbitrary code runs from a workflow, in either runtime.
- The evaluator is small and can be written without a new dependency.
- Workflows can't compute values (for example `price * 2`) in the MVP. That is a known limit.
- Changing this language later needs a new workflow schema version and migration (workflow spec §11).
