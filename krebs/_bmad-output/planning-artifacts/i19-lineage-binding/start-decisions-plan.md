# Start decisions: plan for 33GOD-208 (Story I19-K.11)

**Level:** every agent start Krebs makes, on every board it dispatches. Pilot's own start writers call the same
verbs (PX-58); they are not built here.

Written 2027-01-02. Builds contract `krebs-i19-authority/3` section 6. Nothing in the contract id or the event
schema changes.

## What was measured first

- The authority store is live but empty (workspace revision 0), so a start also has to register its ticket.
- All 26 leaf tickets Krebs could dispatch on 2027-01-02 had no effort estimate. Refusing them would stop every
  leaf dispatch on the day this lands.
- 18 of 49 scopes have a PM with no enrolled Plane member.
- The tick writes to Plane with the operator's own member, and so does `px` when it falls back to the owner key.
  An activity row by that member does not prove a person did it.

## Decisions

1. **The estimate rule starts at the cutover.** FR-10 says "from the cutover", and the PRD says nothing is
   retroactive. `start/policy.json` holds `cutover` (null today). A leaf created at or after it needs an estimate.
   For anything else a missing estimate is kept as an advisory in the decision's stored inputs, and the start is
   permitted. Setting the date is a one-line commit, and the decision's `policy_rev` names it.
2. **Safety rules apply now:** holds on the ticket or an ancestor, an earlier start not yet settled, and a child
   set that still differs after one reconcile.
3. **A failing authority does not stop work before the cutover.** The tick dispatches as it did and journals why
   there is no decision. From the cutover it holds instead.
4. **Krebs asks as the relay agent** (`33god-pm`, the relay `reconcile.mjs` already uses). `actor` is the agent being
   started and must be in the registry. So an unenrolled PM can be started and nobody borrows its identity.
5. **The tick registers what it is about to start:** ancestors top down, the ticket, its children. Origin is
   `agent` when an enrolled agent member created the ticket, else `unknown` with the evidence kept. It never
   claims `human`, for the reason measured above. A ticket created after the cutover is not registered here,
   because that would fix its origin wrongly for good: px create (PX-56) or orphan discovery (33GOD-205) does it.
6. **An `unknown` answer stores nothing**, like `mutate`'s `wrong_incarnation`, so the caller can ask again. A
   permission or refusal is stored, replayable and published.
7. **The receipt comes from Plane's activity list.** Confirmed = our state row, and no other edit to state, labels,
   assignees, parent or estimate since the ticket was read. Another edit in between = `unknown`: the ticket is parked
   and the work order is not sent. No row yet = left in flight, settled by later ticks, parked after 15 minutes.
8. **Getting out of `unknown`:** once the ticket has left the started state, or the operator has moved it, the
   guard ends. Otherwise a parked ticket could never be dispatched again.
9. **Native starts are recorded, and parked only from the cutover** (tickets created after it, moved by anyone but
   the operator). `px claim` is a native start until PX-58 lands, and parking those would hit attended sessions.
   Nothing is ever moved back.

## Parts

| Part | File |
| --- | --- |
| Rules, receipts, native starts (library and CLI verbs) | `start/index.mjs`, `start/policy.json`, `lineage/cli.mjs` |
| Read Plane, register, decide, settle | `start/gate.mjs` |
| Where the tick calls it | `tick/run.mjs`, `bin/krebs.mjs` |
| Vectors V19 to V22, V31 to V33, V35 | `test/authority/start.test.mjs`, `tick/test/start-gate.test.mjs` |

`KREBS_START_GATE=0` turns the tick's part off.

## Before a cutover date is set

- Dispatchable leaves carry estimates, or are expected to be held.
- New tickets are registered when created (PX-56) or found by orphan discovery (33GOD-205).
- Pilot's claim and move paths ask for a decision (PX-58), or attended claims will be parked.

## What this does not do

It is read, decide, write, verify. Plane has no conditional write, so an edit inside the last fraction of a second
is detected and parked, not prevented. A start already `confirmed` is not judged again: if Plane logs an earlier
edit only after the tick has read the activity list (it looks for under a second), that edit goes unseen. PX-30 and PX-36 stay held.

A hand-run `krebs tick` from an agent session can write with a different Plane member than the one the gate reads as
its own, when Pilot falls back to the owner key. Its own move then looks like somebody else's edit, and the ticket is
parked. The scheduled tick and `krebs watch` always use one identity.
