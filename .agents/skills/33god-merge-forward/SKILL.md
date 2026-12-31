---
name: 33god-merge-forward
description: 33GOD-specific extension of the merge-forward workflow, including product authority boundaries and bounded session-based tuning.
---

# 33GOD merge-forward

Apply the [generic merge-forward workflow](../../../../33god-platform/skills/merge-forward/SKILL.md) within the task's explicit write and delivery boundaries, then these 33GOD boundaries. Live source and explicit user instructions outrank historical prose.

## Operating model

This is one user and one decision-maker working in pre-production. Deliver the smallest useful slice, verify its changed behavior, and immediately land component `main` followed by root `main`. Preserve unrelated work and avoid long-lived integration branches.

For wrapper-owned tasks with explicit path allowlists or no-Git instructions,
honor those limits: leave prohibited staging, commits, and pushes to the wrapper.
Report a handoff, not a completed merge. If a needed integration change is outside
the allowlist, flag it in the permitted handoff rather than editing shared files.

The 33GOD skill applies to this repository and its owned components only. If a
request or transcript is primarily about a sibling repository, stop and resume
from that repository's canonical checkout; its instructions, memory, skills,
and code index are part of the safety boundary. Extract a generic workflow
lesson only when it is directly applicable here. Do not merge, deploy, or
report sibling-repository work as 33GOD work merely because the session opened
in this directory.

Installing selected artifacts does not authorize distributing their entire
private source repository. Preserve owner-curated peer bundles; do not replace
them with full clones or vendor private files into public components to unblock
a dependency. Use the authorized delivery path or ask for the missing artifact.

## Product authority

- **Momo:** owns the shared PM playbook: prioritization, readiness, delegation,
  review, human questions, and improvement feedback. It is not a second ticket
  state machine or Plane actor.
- **Lifecycle (Krebs):** owns managed ticket execution: claims, leases, lifecycle
  transitions, recovery, evidence gates, and reconciliation.
- **Pilot (`px`):** owns the agent-facing authenticated Plane commands and
  provider operations. Krebs may use its internal provider entrypoint; do not
  duplicate board mutation logic in Momo or Hermes.
- **PJangler:** owns canonical project/role bindings, provisioning, and
  capability readiness; it does not infer missing board bindings or close work.
- **Flume:** owns workforce identity, roster, and role contracts, including a
  named agent's stable personal memory bank; it does not own Plane tickets.
- **Hermes and interactive runtimes:** supervise recorded agent runs; they do
  not own a competing ticket lifecycle.
- **Bloodbank:** owns event contracts, hook ingress, behavioral dispatch, and event publication.
- **Candystore:** owns durable event history.
- **Holocene:** owns the operator-facing control surface and displays runtime evidence.
- Component repositories own their implementations; root owns relationships, pins, and integrated acceptance.

Model authentication and Plane attribution are separate. NewAPI OAuth is only
the model-provider path; each interactive agent and controller repair identity
needs its own native Plane actor and credential. Never infer Plane provenance
from a gateway token or build an implicit gateway-to-Plane mapping.

Changes to these boundaries require an explicit product decision. Routine implementation inside them proceeds under the user's task authorization.

## Delivery

1. Establish the current branch, source changes, ownership of dirty work, and affected live behavior. Resolve the executing checkout or installed package on each affected target; do not assume the session checkout is live. Coordinate before taking over another agent's live or abandoned work. If a component requires an In Progress ticket, claim it through `px` before dispatching edits; do not park owned work in Backlog to deter duplicate dispatch. Give workers explicit edit, test, and landing ownership within their tool limits. An authorized integrator may land an edit-only handoff, but never bypass a worker's permission denial. For diagnosis-only work, if service has recovered and no repair is needed, verify recovery and report findings; no source change or merge is required.
2. Define the smallest outcome and select the checks in [references/gates.md](references/gates.md).
   Before previewing a mutation, check the command's documented defaults and
   explicit dry-run mode; a cleanup command may apply changes by default.
   Distinguish a temporary hold from retirement: preserve a reversible return
   path without automatic reactivation. Neither authorizes deleting credentials,
   cancelling subscriptions, or silently moving consumers to another billing
   account; follow the owning product's authority rules.
3. Implement only the owning component and its immediate interface changes.
4. Run checks sufficient to prove the changed behavior; verify the selected
   commands actually ran, not just that their runner exited zero. Reuse completed
   results for the same revision and behavior rather than launching duplicate
   suites. Fix reproduced in-scope failures; compare a disputed broad failure
   with unchanged source once, not through repeated full-suite runs.
   Follow asynchronous work to its terminal result and intended effect for the
   target revision. Completion, wakeup, and crash-restoration notices are not
   user approval. After recovery, read the latest outputs and resume only
   unfinished authorized work; a pending human decision stays pending.
   Bound unreachable-target probes and stop dependent work. Honor “check once,
   then park” by stopping task-owned watchers too; a background poll is still
   polling. Use available review findings to fix confirmed in-scope failures,
   reproduce disputed findings through the real client behavior, and rerun
   only affected checks.
   Land and close each verified coherent slice without waiting for all parallel
   work, background review, unrelated broad suites, or another visual sign-off;
   review may continue in parallel.
   Distinguish pushed/live from review-complete and pending from passed.
   When moving an existing delivery target, confirm the replacement's delivery
   receipt before disabling the old path.
   When a change crosses a nested component boundary, run that component's
   focused checks and land its canonical commit before parent gates that inspect
   the component source; then advance the root pin and run integrated checks.
5. Reconstruct inherited work as a coherent unit and stage explicit paths, or
   only your hunks when a peer session shares the checkout or file; do not
   sweep unrelated WIP. Commit and push the component, then advance and push
   the root pin. Check task-owned unpushed work in every touched repo; distinguish
   read-only remotes or protected-branch delivery from unrelated global sweep
   findings, and report any unlanded task changes explicitly.
   Do not treat a dirty nested checkout as canonical source for an
   acceptance gate. Before retiring a branch after a squash or rebase merge,
   check provider merge state and unpushed content, because local ancestry may
   be absent even though the work landed.
6. Report the pushed revision, installed/running artifact per affected target,
   and activation readiness separately; a pushed fix is not an installed repair.
   For bind-mounted web assets, edits may already change the origin
   before commit; distinguish that from CDN-visible delivery and follow the
   scoped delivery check in [references/gates.md](references/gates.md).
   Include the actual observation window for any soak. Landing
   is not a completed soak; do not hold a verified main merge for that window
   or mark its acceptance passed early. A distributed skill, healthy service,
   or passing test does not prove native actor enrollment or active-board cutover.
   Honor an explicit owner waiver of an acceptance check without calling the unperformed check
   a measured pass; it does not waive unrelated runtime or physical acceptance.

## Session tuning

The hub invokes `scripts/rebalance.py` on a true session close. Native CLIs never register this worker directly. The worker uses the session transcript to propose narrowly scoped edits in a temporary candidate and applies them only when the extension is clean on main. It preserves the product boundaries above, rejects unapproved paths and excessive growth, and records an explicit outcome. Applied changes are committed and pushed immediately; deferred or failed runs do not count as applied work.

Disable the concern for a project with `.agents/local.json`:

```json
{"hooks":{"disabled":["merge-forward-session-rebalance"]}}
```

The worker's subprocess has recursion guards and bounded execution. It never modifies arbitrary project files or the generic global skill. Stop events represent turn completion; they do not trigger session tuning.
