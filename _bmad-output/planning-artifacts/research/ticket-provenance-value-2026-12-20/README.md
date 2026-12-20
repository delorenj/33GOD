# Ticket provenance, effort and value: PRD input (2026-12-20)

What this is for: the input to the 33GOD platform PRD that formalizes the operator's drawing
(`operator-spec.png`, drawn on draw.delo.sh). The gateway router's modes and strategies plan
(client-portal `gateway/ops/AUTO-ROUTER.md`, "Modes and strategies", AAI-87..AAI-90) is that work's
first consumer: a router can only be as good as the value signal on the work its tokens did.
`survey.json` is the read-only survey this page summarizes (four readers and a critic, every claim cited).

Neighbouring level (pillar `belsky-doctrine`): every agent task on every 33GOD board, not just the router.

## The operator's spec

- **P1 Provenance.** Every ticket traces back to a root ticket created by, or explicitly derived by, a human operator.
- **P2 Estimate gate.** A "root leaf" ticket must carry a complexity estimate before Krebs lets an agent claim it In Progress.
- **P3 Roll-up.** A ticket's calculated complexity is its own original complexity plus the sum of its children's.
- **P4 Scale.** The T-shirt size system is replaced, everywhere, by Fibonacci points.
- **P5 Value.** A root ticket can carry a human report with a perceived-value grade of 1-5 ("this would have taken me ages",
  "this ripples through my whole pipeline"), and one agent report weighted in with it. The agent is Grolf (`33god-pm`),
  told to read the results with an adversarial lens.
- **P6 Agent surface.** Any agent can easily check its task's provenance and the whole tree below it, with each node's
  estimate and token attribution.

In the drawing the human creates the Epic and Story 1; agents create Story 2 (under the Epic), 2a, 2b, 2c and 2ba.
Story 1a has no parent: an orphan.

## What exists today

| Spec | What exists | Where | State |
| --- | --- | --- | --- |
| P1 | Candystore resolves each request or session to a root: task header, prompt head, branch, session lineage, then a cached Plane parent walk; else the session root | `candystore/spend.py`, `spend_attribution.py`; atom `llm.spend.attribution` | partial: a root is the topmost ancestor found, not a human origin |
| P1 | `px show` names the creator and flags agent-filed tickets (label, external source, session stamp) | `pilot/src/commands/show.js:98-120` | partial: a missing marker does not prove a human made it |
| P1, P3 | Same-board single parent (Plane), cross-board epic membership (many-to-many), Director Rule delegation labels | `pilot/src/commands/task.js:430-445`, `epic.js` | partial: no cross-board tree walker |
| P2 | Krebs' pre-triage sizer (Jev plus floors) writes a size with `--if-unset` | `krebs/tick/triage-size.mjs`, `triage-runner.mjs` | partial: a failed write does not stop triage |
| P2 | Claim gate | `krebs/tick/select.mjs:100-110`, `pilot/src/commands/ticket.js:123-150` | **missing**: neither dispatch nor `px claim` checks for an estimate |
| P4 | T-shirt scheme XS..XL on 56 of 58 active 33god boards and 5 automaticai boards; Plane itself supports a `points` scheme type | `pilot/src/plane-admin/estimates.py` | categories only; Candystore maps XS..XXL to 1,2,3,5,8,13 |
| P5 | `candystore spend value set` records `bloodbank.llm.task.annotated` (kind fib, points or complexity), precedence human > agent > plane_size | `candystore/spend.py:959-1034`, migration 013 | conflated: effort is stored as "value" |
| P6 | Krebs dispatch puts the ticket key in the agent's prompt; the gateway records `X-AutomaticAI-Task` | `krebs/tick/run.mjs:156-196`, `request_facts.go:64-99` | partial: no runtime sets the header automatically |
| P6 | `px show REF` (parent, children, size) and `candystore spend root REF` (totals by role, route, strategy, session) | pilot, candystore | two commands per node; no per-node tree |

## What the survey found wrong

1. **Effort is used as value.** Candystore mirrors the root's T-shirt size as a `fib` value, and the router divides cost by
   it ("cost per story point"). Nothing distinguishes how big a task was from what it was worth.
2. **Almost no spend reaches a ticket.** Last 24 h (2026-12-20 16:28 UTC): 353 requests and $0.07 were ticket-rooted,
   1,422 requests and $0.08 fell back to a session root, and **5,072 requests and $2.27 had no root at all**. The router's
   point-based score is therefore almost never available.
3. **The tree disagrees with Plane.** `px show HOLOC-119` has parent HOLOC-109 and children 120-122, yet Candystore treats
   HOLOC-119 and HOLOC-120 each as its own root. Cause not established (the root report accepts an existing root before
   walking cached parents).
4. **The topmost ticket is not a human root.** HOLOC-109 is agent-created (split from HOLOC-54).
5. **The sweep mixed units.** One arm's dollars per point competed with another's dollars per request, and "five valued
   roots" counted every root, valued or not. The unit mix is fixed (client-portal `824ee37c`); the valued-root count
   needs Candystore to report valued roots separately.

## Decisions the PRD needs, with recommendations

| # | Decision | Recommendation |
| --- | --- | --- |
| D1 | What is a "root leaf"? | Any ticket with no children that an agent is about to claim (an executable leaf). Containers may carry an original estimate for their own residual work but are not gated. |
| D2 | What proves human origin? | A ticket is a **human root** when its creator is the operator's own identity, or when it carries an explicit `derived-from` edge to a human root or to a recorded operator directive (session id plus message). Agent-created tickets must name a parent at creation. A `[crank]` prompt is not a human directive. |
| D3 | Which edge is the tree? | One accountable **provenance parent** per ticket, allowed across boards; epic membership stays informational and is never summed. Plane's same-board parent is one source of that edge, Director Rule delegations another. |
| D4 | Orphans and history | No backfill gate: existing tickets are grandfathered. New orphans go to an adoption queue (Grolf proposes a parent, the operator confirms). The gate applies from the cutover date. |
| D5 | Fibonacci scale | 1, 2, 3, 5, 8, 13, 21 on a Plane `points` scheme; XS..XXL map to 1..13 (Candystore's existing mapping). 21 means "split it". Trello boards: a custom field or an explicit exception. |
| D6 | Value vs effort | Keep them apart. **Effort** (Fibonacci, rolled up) normalizes cost: the router's arms compete on dollars per effort point, adjusted for rework and failure. **Value** (1-5 per root) decides where expensive tokens are worth spending (the mode and budget), and is what the operator sees as return. |
| D7 | Weighting | Store both reports raw. Combined value = human grade when only the human graded, Grolf's when only he did, else 2/3 human + 1/3 Grolf. Grolf's report also judges the estimate (was it 3 points that took 13?) and flags gaming. |
| D8 | Which ref does a request carry? | The **leaf** ticket the agent is working; the tree gives the root. Krebs dispatch exports it (env plus `X-AutomaticAI-Task`), and interactive sessions set it on claim. |
| D9 | Where does the agent ask? | One read command, `px lineage <ref>` (or `px tree`): px composes Krebs' lineage read and Candystore's per-node spend read. px owns neither primitive. |

## Where it lives

- **33GOD parent:** a scoped platform PRD, then the architecture (contracts and atom owners), then integration stories with
  delegations (Director Rule). Participants: Krebs (lineage, the claim gate, the sizer), pilot/px (the provider writes and the
  `px lineage` surface), Candystore (per-node attribution, the value projection), Bloodbank (provenance and value events),
  the gateway (task header coverage, sweep scoring), Grolf's profile (the adversarial value review), Holocene (display).
- **client-portal:** its own gateway epic for modes and strategies, linking AAI-87..AAI-90, consuming this platform's
  effort and value signals.
- Whether this becomes a promoted feature (`features.toml`) is a question for the architecture step: the atoms are
  `llm.spend.attribution` (Candystore) and `dispatch` (Krebs) today; a `ticket.lineage` atom needs an owner.
