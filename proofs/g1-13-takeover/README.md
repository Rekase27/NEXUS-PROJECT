# Gate 1 proof G1-13, part 4: the first device fails mid-run

**Proof code only.** It isn't product code and selects nothing. The coordinator, the transport, the message format, how a device reports that it stopped, and every number are Gate 4 design (Open; architecture §15.1). It tests a **candidate** for the owner's preferred-device rule (D-069) and the Handover's Approved runtime rules. It is an in-process simulation with synthetic data: no network, no dependency.

Started on 15 December 2026 (D-069). It follows [`../g1-13-fallback`](../g1-13-fallback/README.md), which covers new runs and leaves active runs paused (its finding F3).

## The rule tested

**The owner's rule (D-069, Approved):**
- The first device in the user's order runs the work, then the others.
- If the first device has an error mid-run, the next eligible device in that order diagnoses whether it is safe to continue there.
- If it is safe, that device continues. If not, the run pauses and the user is asked.

**The Handover's runtime rules (Approved):**
1. One authoritative owner.
2. Inspect and reconcile before moving a run, never on a timeout alone.
3. Resume from a verified checkpoint, verifying external actions.
4. Verify uncertain outcomes, or pause and ask.
5. If the prior owner may still be running, or ownership can't be proven safely, pause.

Moving an active run is a staged capability, not a first-release promise. This proof tests whether the rule can be met. It doesn't commit the first release to it.

## The candidate diagnosis (Proposed)

The next device runs five steps, in order, and continues only if all of them are safe.

1. **Reachability.**
   - The first device answers and is healthy: nothing moves.
   - It answers that it had an error and its runner stopped: it is proven stopped.
   - It doesn't answer: it **may still be running**.
2. **Eligibility.** This device can do every step still to do: capabilities, trust and permission to run. If it can't, nothing moves, and the next device in the order is tried.
3. **Authority.** The device takes the run with a compare-and-set on a fenced generation (the D-056 pattern). From then on, the first device can't record anything for the run, and it checks ownership right before every send. If the record of who owns the run can't be reached, the run pauses.
4. **Checkpoint.** It reads the last verified progress. Done steps are never repeated.
5. **Uncertain steps.** A step recorded as started, with no recorded outcome, is checked with its service by its key (`run#step`).
   - The step happened: it is recorded as done.
   - It didn't happen: it is safe to do.
   - There's no way to tell (an email, say): the run pauses and the user is asked. Nothing is resent.

**The extra rule for a device that doesn't answer:** the fence stops the first device recording, but it can't recall a send that is already on its way. So the next device continues only if every step still to do or check goes to a service that ignores a repeated key. If not, the run pauses and the user is asked.

**ASSUMPTIONS:**
- One fenced assignment ledger stands in for the Gate 4 coordinator.
- Every side effect carries a key, and "checkable" services both look up and deduplicate by it.
- A device reporting that its runner stopped is trusted to be telling the truth: it is a trusted device (G1-6).

## Results

| Run | Checks | Result |
| --- | --- | --- |
| Node 22 and 24, Linux (this container) | 24 | 24 passed |
| Node 22 and 24, Linux and Windows (GitHub-hosted, 15 December 2026) | 24 | 24 passed on each ([evidence](.)) |
| Node 22 and 24, macOS (GitHub-hosted) | 24 | **Not run.** Twice, no macOS machine was assigned within 15 minutes and the jobs were cancelled before any step ran. The proof makes no operating-system calls, so this is not expected to differ; rerun when macOS machines are available. |

Covered:
- a healthy first device keeps the run;
- the user's order, eligibility and trust;
- an error with a stopped runner, which continues from the checkpoint;
- an uncertain step that had happened, which is recorded and not resent;
- an uncertain email, which pauses and isn't resent;
- a silent first device with an email still to send, which pauses;
- generation fencing;
- a race where the first device is cut off mid-step and services deduplicate, which continues with no second effect;
- the same race with an email, which pauses and sends at most once;
- two devices taking over at once, where one wins;
- the ledger becoming unreachable, which pauses;
- fencing between steps, after which the first device sends nothing.

**Mutation check** ([`mutate.py`](mutate.py)): each of the 15 safeguards was broken in turn, and all 15 were caught.

## Findings

- **F1, the race found while building the proof.** The first version read the generation only at the moment of taking over. A second device that took the run in between went unnoticed, so both took it. The fix: the compare-and-set uses the generation the diagnosis started from. This is mutation-checked ("generation read late").
- **F2: a silent device is the hard case.** Fencing protects the record, not the outside world. A device that has stopped answering may still deliver a send it had already started. Continuing is safe only where services deduplicate by key. Anything else, such as email, needs the user. That is the Handover's "may still be executing" rule, in practice.
- **F3: what can be checked decides what can move.** Whether a run can continue safely depends on its steps' services: whether they can be looked up, and whether they ignore a repeated key. The connector contract (Gate 4) would need to say this for each action.
- **F4: "my runner stopped" is a claim.** Here a trusted device's own report counts as proof that it stopped. Whether that is enough, or whether the device must also be fenced at the operating-system level, is Open.
- **F5: an uncertain email always needs the user.** With no lookup and no deduplication, nothing can verify it. This matches Handover rule 4.
