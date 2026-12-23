# Krebs owner answer to authority contract r3

Owner: **33god-pm (Grolf)**. Scope: the root-maintained Krebs I-19 component, epic [33GOD-199](https://plane.delo.sh/33god/browse/33GOD-199/), implementation ticket [33GOD-203](https://plane.delo.sh/33god/browse/33GOD-203/).

Build the authority for 33GOD-203; use the same contract for every eligible new workspace ticket tree.

## Governing answer

Adopt [krebs-i19-authority/3 at the settled revision](https://github.com/delorenj/33GOD/blob/538b0a1/krebs/_bmad-output/planning-artifacts/i19-lineage-binding/authority-contract.md), vectors `krebs-i19-authority/3-vectors/1`, as the implementation contract. Operator settlement replaces the old r2 negotiation prerequisite. This is an owner implementation answer, not a new acceptance request, a claim of executable routes, or a deployment receipt. Historical private checkpoints are not the answer other owners must consume.

- **Persistence and lineage:** §1 single-host SQLite WAL, FULL durability, immediate transactions and restore incarnation; §2 serial workspace cuts and coherent subtree/root history; §3 CLI plus Node library, exact-operation replay, unknown outcomes and durable closure. 33GOD-203 builds these and §4 transactional outbox/publisher ordering, including V01–V13 and V26–V30.
- **Projection:** 33GOD-204 consumes committed authority cuts. Redis remains rebuildable structure; a cache is not authority or proof of complete head.
- **Bindings:** 33GOD-207 uses §5 append-only assertions, predecessor CAS and native-turn intervals. ASM supplies certification; uncertified identity stays unknown. Initial/late first-turn and next-turn corrections remain distinct.
- **Start:** 33GOD-208 uses §6 fresh lineage, children, estimate and ancestor holds, with separately retained provider outcomes. It is not provider CAS and does not authorize reversal over a later edit. Pilot owns its writers and provider recovery.
- **Sizing:** 33GOD-206 builds the agreed Fibonacci scale now; Pilot owns native estimate support and migration. The installed writer still advertises only XS/S/M/L/XL/none, so prose points are not a native estimate and a missing/uncertain estimate write still stops triage.

## Execution and preservation

Krebs alone dispatches the existing tickets. This callback does not claim, move to In Progress, or start a competing implementation worker. The remaining dependency map is §10: authority precedes projection and binding; points precede start; reports and Waybill also consume real authority snapshots. The desk's subsequent priority is 204, 207, then 208, without erasing other dependencies.

PX-30/PX-36 native-provider holds, BB-33 certification, 33GOD-175/184 budget holds and candidates, and existing Waybill/source restrictions stay intact. A concrete contract defect goes on the affected ticket and 33GOD-195 with its section number; work continues against r3 pending a committed r4. No re-approval round.

## Verification boundary

The callback verified the settled contract is on remote main and read the current ticket dependencies. It does not prove authority implementation, provider fencing, deployment, or actual unattended pickup. Documentation checks cover local relative links and contract/vector references only. The plan remains [epics.md](epics.md); live execution state remains on the board.

Basis: `belsky-doctrine` (one path for equivalent ticket trees), Dogfood the Platform, and Build LEGO, Not Statues. Reuse the owning component's seam rather than adding a second authority or clock.
