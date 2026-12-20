---
title: "I-19: Ticket provenance, effort and hindsight value"
status: draft
created: 2026-12-20
updated: 2026-12-20
project: 33GOD
initiative: I-19
working_mode: fast
stakes: internal
inputs:
  - _bmad-output/planning-artifacts/research/ticket-provenance-value-2026-12-20/README.md
  - _bmad-output/planning-artifacts/research/ticket-provenance-value-2026-12-20/operator-spec.png
  - _bmad-output/planning-artifacts/research/ticket-provenance-value-2026-12-20/survey.json
---

# PRD: I-19 — Ticket provenance, effort and hindsight value

## 0. Document purpose

This PRD defines how every agent task in 33GOD traces to work the operator asked for, how big that work was, what its
tokens cost, and, in hindsight, what it was worth. It is for the operator, Grolf (`33god-pm`) as the integration owner,
the component PMs who will own the pieces (Krebs, pilot, Candystore, Bloodbank, client-portal's gateway, Holocene), and
the architecture step that follows. It is a requirements baseline, not delivery authorization.

It builds on the operator's drawing (`operator-spec.png`) and a cited read-only survey of the current system
(`research/ticket-provenance-value-2026-12-20/`). Decisions D1-D9 in that survey were approved by the operator on
2026-12-20 with two changes, recorded in `.memlog.md`: the lineage tree is cached in Redis (FR-6, FR-7), and value is a
hindsight grade on human roots only (§4.5). Terms in §3 are used exactly. Inferences are tagged `[ASSUMPTION]` and
indexed in §9. Mechanism and technology detail lives in `addendum.md`.

## 1. Vision

The operator runs a fleet of agents that create most of their own tickets. Today nothing guarantees that a piece of agent
work traces back to something the operator wanted, an estimate is a T-shirt size the router then treats as "value", and
three quarters of gateway requests carry no ticket at all (2026-12-20: 5,072 of 6,847 requests in 24 hours had no root).
The router that chooses models for this work is therefore optimizing against noise.

I-19 makes three facts first-class for every ticket. **Provenance:** every ticket hangs off one tree whose top is a
**human root**, something the operator created or explicitly directed. **Effort:** every ticket carries a Fibonacci
estimate, and every node knows its rolled-up complexity and the tokens and dollars its subtree spent. **Value:** once a
human root has shipped and the operator has used it, the operator grades what it was actually worth, 1 to 5, and Grolf
adds an adversarial second opinion.

Effort and value answer different questions. Effort says what the work should have cost, so the router can learn which
models finish a point of work cheapest. Value, judged in hindsight, says whether the work was worth doing at all, which is
the signal the operator's experience adds that no model can: "this would have taken me ages", "this rippled through my
whole pipeline". Together they make return on tokens measurable, and any agent can read its own place in that picture
with one cheap command.

## 2. Target users

### 2.1 Jobs to be done

- **The operator** wants every token the fleet spends to trace to something they asked for, wants to grade what shipped
  in a few seconds when they use it, and wants to see which kinds of work and which routing choices returned the most
  value per dollar.
- **Any agent mid-task** wants to know, cheaply and without a crawl: what ticket am I on, what human root does it serve,
  and what sits around and below it with estimates and spend.
- **Grolf** wants to audit outcomes adversarially: was the estimate honest, did the work land, was value claimed that the
  evidence does not support.
- **The router's sweep** wants a cost signal per effort point, comparable across arms, and a slower value signal per
  mode and strategy.

### 2.2 Non-users (v1)

- Clients and client-facing portals. This is internal fleet accounting, not billing (Milkshake owns money).
- Boards outside the operator's Plane workspaces until Trello participation is decided (§8 Q1).

### 2.3 Key journeys

- **UJ-1. A dispatched worker finds its place.** Krebs dispatches an agent onto HOLOC-121. Every LLM request the agent
  makes carries HOLOC-121 without the agent doing anything. Halfway through, it runs `px lineage HOLOC-121` and gets back,
  in one call, the branch from HOLOC-121 up to its human root, the siblings and children with their Fibonacci
  estimates, rolled-up complexity, and tokens and dollars per node. It notices its subtree has spent four times its
  sibling's on a smaller estimate and says so in its handback.
- **UJ-2. An agent splits work.** A worker decides HOLOC-121 needs two subtasks. It creates them with HOLOC-121 as
  provenance parent and an estimate each. The lineage cache for that root updates; the next `px lineage` call anywhere
  in the tree sees the new children. An attempt to create a ticket with no parent outside an operator directive is
  refused with the reason.
- **UJ-3. The operator grades in hindsight.** Two weeks after the epic "one command for Gateway switching" was done, the
  operator has used it daily. Holocene's value queue shows it among the finished human roots not yet graded, with its
  tree's total effort and spend and Grolf's report. The operator gives it a 5 with a one-line note ("saved me a morning
  every week"). Next month they notice the ripple effect is smaller than they thought and revise it to 4; both grades
  are kept.
- **UJ-4. Grolf reviews a finished root.** When a human root reaches Done, Grolf reads its tree: estimates against actual
  tokens, reverted commits, follow-up bug tickets, whether it is in use. He files a report with a grade and findings
  ("estimated 8, spent like a 34; two children were rework"). Without the operator's grade his report is provisional.
- **UJ-5. The router learns.** The hourly sweep reads dollars per effort point per arm and moves the arms; a monthly report
  shows value per dollar by mode and strategy across graded roots.

## 3. Glossary

- **Ticket** — a Plane issue (or, if Q1 says so, a Trello card) on any 33GOD board.
- **Provenance parent** — the one ticket a ticket was derived from. At most one per ticket; may be on another board.
  Distinct from epic membership.
- **Epic membership** — the existing many-to-many grouping across boards. Informational; never part of provenance or
  totals.
- **Lineage tree** — the tree formed by provenance parents, rooted at a human root.
- **Branch** — the path from a ticket up to its human root, plus that root's whole lineage tree. What `px lineage` returns.
- **Human root** — a ticket with no provenance parent that the operator created, or that an agent created on an
  operator directive.
- **Operator directive** — a recorded instruction from the operator (session id and message) that asked for the work.
  A message typed by Crank is not an operator directive.
- **Orphan** — a ticket created after the cutover with neither a provenance parent nor a human-root claim.
- **Leaf** — a ticket with no children in the lineage tree.
- **Effort estimate** — a Fibonacci number from {1, 2, 3, 5, 8, 13, 21} on a ticket, for that ticket's own work.
- **Rolled-up complexity** — a ticket's effort estimate plus the rolled-up complexity of its children.
- **Attribution** — the link from an LLM request to the ticket being worked when it was made.
- **Node spend** — tokens and dollars attributed directly to one ticket. **Subtree spend** — node spend summed over a
  ticket and its descendants.
- **Value grade** — the operator's 1-5 judgement of a human root's worth, given after development, in QA or real use.
- **Value report** — Grolf's adversarial assessment of a finished human root: a 1-5 grade, findings, evidence.
- **Hindsight value** — the combined value of a human root: two thirds the latest value grade plus one third the latest
  value report's grade, or the value grade alone when there is no report.
- **Value queue** — the list of finished human roots awaiting a value grade.
- **Cutover** — the date the creation rule (FR-2) and claim gate (FR-10) start to apply.

## 4. Features

### 4.1 Provenance

**Description:** Every ticket created after the cutover either is a human root or names its provenance parent. The
operator's own tickets are human roots by construction. An agent may create a human root only when it carries an
operator directive. Tickets that slip through without either become orphans and enter an adoption flow instead of
blocking anyone. Existing tickets are grandfathered. Realizes UJ-2.

#### FR-1: Record provenance

The system records, for every ticket, its provenance parent or its human-root claim, and the evidence for the claim
(creator identity, or the operator directive).

**Consequences (testable):**
- A ticket created by the operator's identity with no parent reads back as a human root with evidence `creator`.
- A ticket created by an agent with an operator directive reads back as a human root with evidence `directive`, naming
  the session and message.
- A ticket's provenance parent may live on a different board or Plane workspace and reads back as such.
- Changing a ticket's provenance parent is recorded with who changed it and when.

#### FR-2: Refuse agent tickets without provenance

From the cutover, an agent cannot create a ticket that has neither a provenance parent nor an operator directive.

**Consequences (testable):**
- `px task create` by an agent identity without `--parent` or a directive is refused with a message naming both options.
- Krebs-created tickets always carry a provenance parent.
- A directive whose message came from Crank is refused as a human-root claim.

**Out of scope:** retroactive enforcement on tickets created before the cutover.

#### FR-3: Find and adopt orphans

Orphans, and tickets created outside px (the Plane UI, imports), are detected and offered for adoption.

**Consequences (testable):**
- An orphan appears in an adoption queue within one hour of creation.
- Grolf can propose a provenance parent or a human-root claim for each orphan; the operator confirms or rejects.
- Grandfathered tickets are never listed as orphans.

### 4.2 Lineage tree and `px lineage`

**Description:** Reading a ticket's whole branch is one call and almost free, because the lineage tree is cached in Redis
and only structural changes invalidate it. Edits to content, comments, labels, state or estimates never touch the
cached structure. The cache is a read model: it can be dropped and rebuilt from Plane and the provenance records at any
time. Krebs owns the lineage (`ticket.lineage` atom); Candystore owns spend; `px lineage` composes them. Realizes UJ-1,
UJ-2.

#### FR-4: One-call branch read

Any agent or the operator can run `px lineage <ref>` and receive the branch for that ticket.

**Consequences (testable):**
- The result names the ticket, each ancestor up to the human root, and the root's full lineage tree.
- Every node carries: ref, title, board, state, effort estimate (or `unset`), rolled-up complexity, node spend and subtree
  spend (tokens and USD), and provenance evidence.
- `--json` returns the same as a stable document.
- A ticket in a tree with an orphan or unknown ancestor reports where the chain stops and why, rather than inventing a
  root.

#### FR-5: Cheap warm reads

**Consequences (testable):**
- A warm structural read (the branch shape) answers from the cache without calling Plane.
- p95 latency of `px lineage --json` on a warm tree of up to 200 nodes is under 200 ms, of which the structural read
  is under 10 ms. [ASSUMPTION: these budgets are acceptable.]

#### FR-6: Structural invalidation only

The cached tree for a root is invalidated or updated when, and only when, a provenance edge changes: a ticket is added
under a node, removed, or moved to a different provenance parent, or a ticket's human-root claim changes.

**Consequences (testable):**
- Creating a child through px or Krebs updates the cached tree before the create returns.
- Reparenting in the Plane UI updates the cache within one minute, through the Plane webhook.
- Changing a title, description, comment, label, state or estimate does not invalidate the structure.
- A periodic reconciliation compares cached trees with Plane and repairs drift, reporting each repair.

#### FR-7: Rebuildable cache

**Consequences (testable):**
- With the cache empty, `px lineage` still answers correctly (cold path) and warms the cache.
- Rebuilding every tree from scratch is one command and is idempotent.

### 4.3 Effort: Fibonacci estimates, roll-up and the claim gate

**Description:** The T-shirt scale is retired everywhere in favour of Fibonacci points. Every leaf must be estimated before
an agent may start it; parents may carry an estimate for their own coordination work. Rolled-up complexity is computed,
never typed. Realizes UJ-1, UJ-2.

#### FR-8: Fibonacci scale on every board

**Consequences (testable):**
- Every active Plane board in the operator's workspaces uses a points scheme with exactly 1, 2, 3, 5, 8, 13, 21.
- Existing sizes convert XS→1, S→2, M→3, L→5, XL→8, XXL→13, and the conversion is recorded per ticket.
- `px estimate`, `px task create --size`, Krebs' pre-triage sizer and every reader accept and print points; a T-shirt
  value given to a writer is refused with the mapping.
- An estimate of 21 is accepted with a warning that the ticket should be split.

#### FR-9: Rolled-up complexity

**Consequences (testable):**
- A ticket's rolled-up complexity equals its own effort estimate (0 when unset) plus its children's rolled-up complexity.
- An unset estimate anywhere in a subtree is reported as unset, and the roll-up is marked incomplete rather than
  silently counting 0.

#### FR-10: Claim gate on unestimated leaves

From the cutover, an agent cannot move a leaf to In Progress while its effort estimate is unset.

**Consequences (testable):**
- Krebs does not dispatch an unestimated leaf; it sends it to the sizer, and if sizing fails, holds it with the reason.
- `px claim` and every other agent path to In Progress refuse an unestimated leaf with the reason.
- The check reads the estimate fresh at the moment of the transition.
- The operator moving a ticket by hand is not blocked.

### 4.4 Attribution per node

**Description:** Every LLM request made while working a ticket carries that ticket's ref, set by the harness, not by
the agent remembering to. Spend lands on the ticket being worked; the lineage tree supplies everything above it.
Requests that still arrive without a ref are reported as unattributed, never as zero. Realizes UJ-1.

#### FR-11: Automatic ticket ref on requests

**Consequences (testable):**
- An agent Krebs dispatches has its ticket ref on every gateway request it and its subagents make, for Claude Code,
  Codex, OpenCode and Hermes runtimes.
- An interactive session that claims a ticket through px carries that ref from the claim until release or close.
- The ref is the worked ticket (usually a leaf), not its root.

#### FR-12: Node and subtree spend

**Consequences (testable):**
- Candystore reports node spend and subtree spend for any ticket, over any time window.
- Subtree spend for a ticket equals the sum of its node spend and its descendants' node spend; nothing is double-counted
  through epic membership.
- Spend attributed by inference (branch name, prompt mention, session lineage) is labelled inferred, separately from
  spend carrying an explicit ref.
- Unattributed spend is reported as its own total.

### 4.5 Hindsight value

**Description:** Value belongs to human roots only, and only after the fact. When a human root is Done, it enters the
value queue; the operator grades it when they have actually used what it delivered, in QA or in daily use, and can revise
the grade later as ripple effects show up. Grolf files one adversarial value report per finished root. The value grade
is what makes value real; Grolf's report sharpens it but never stands in for it. Realizes UJ-3, UJ-4.

#### FR-13: Value grade on human roots

**Consequences (testable):**
- Only a human root in Done can receive a value grade; any other ticket is refused.
- A value grade is an integer 1-5 with an optional note, recorded with its time.
- The operator can revise a grade; every revision is kept and the latest is current.
- Value never blocks any lifecycle transition.

#### FR-14: Value queue

**Consequences (testable):**
- Finished, ungraded human roots appear in a value queue in Holocene with their rolled-up complexity, subtree spend,
  age since Done, and Grolf's report if filed.
- The operator can grade from the queue in one action.
- A root stays in the queue until graded or explicitly dismissed. [ASSUMPTION: no automatic expiry.]

#### FR-15: Grolf's value report

**Consequences (testable):**
- For each human root reaching Done, Grolf files at most one current value report: a 1-5 grade, findings, and the
  evidence he read (estimate against spend, reverts, follow-up defects, usage signs).
- The report states, separately, whether the effort estimates in the tree were honest.
- Grolf may revise his report; revisions are kept.
- A report without a value grade is marked provisional.

#### FR-16: Hindsight value

**Consequences (testable):**
- Hindsight value = 2/3 × latest value grade + 1/3 × latest value report grade, or the value grade alone when no report
  exists.
- A root with only a provisional report has no hindsight value.
- Value is a separate fact from effort everywhere it is stored or reported.

### 4.6 Consumers: router and operator view

**Description:** The gateway's strategy sweep scores arms on effort, which is available as soon as the work is done, and
the operator's reports read return on hindsight value, which arrives weeks later. The router modes and strategies work
(client-portal AAI-87..AAI-90) consumes both. Realizes UJ-5.

#### FR-17: Sweep on dollars per effort point

**Consequences (testable):**
- The sweep's per-arm score is USD per effort point of the tickets the arm worked, adjusted for failure and rework, and
  every arm of a role is compared on the same basis.
- Only tickets with a set effort estimate count toward an arm's points; an arm without enough counted tickets falls back
  to the per-request basis for all arms of that role.

#### FR-18: Return reports

**Consequences (testable):**
- A report shows, for graded human roots in a window: hindsight value, subtree spend, rolled-up complexity, value per
  dollar, and the split of spend by mode and strategy.
- Holocene's Gateway tab shows value per dollar by mode and strategy with the number of graded roots behind each figure.

## 5. Non-goals

- Not a time tracker or productivity score for agents.
- Not billing: Milkshake owns money; nothing here computes a client amount.
- No value on non-root tickets, and no value forecast at intake in v1.
- No replacement of Plane as the ticket store; Redis holds a read model only.
- No retroactive gate on grandfathered tickets.

## 6. MVP scope

### 6.1 In scope

- FR-1..FR-18 for the operator's Plane workspaces.
- One cutover date for FR-2 and FR-10, announced to every PM.

### 6.2 Out of scope for MVP

- Trello boards (pending Q1).
- Predicting value from a ticket's description to choose a mode before work starts (v2, once enough graded roots exist).
- Backfilling attribution for spend recorded before FR-11 ships.

## 7. Success metrics

**Primary**
- **SM-1:** share of gateway requests carrying an explicit ticket ref, from about 5% (2026-12-20) to 80% within 30 days
  of FR-11. Validates FR-11, FR-12.
- **SM-2:** finished human roots with a value grade within 21 days of Done: at least 60%. Validates FR-13, FR-14.

**Secondary**
- **SM-3:** agent claims of unestimated leaves after the cutover: 0. Validates FR-10.
- **SM-4:** warm `px lineage` p95 under 200 ms; cache drift repairs per week trending to 0. Validates FR-5, FR-6.
- **SM-5:** orphans older than 7 days: 0. Validates FR-3.

**Counter-metrics (do not optimize)**
- **SM-C1:** median effort estimate per ticket. Inflating estimates lowers dollars per point without any work getting
  cheaper. Grolf's estimate-honesty finding watches it. Counterbalances FR-17.
- **SM-C2:** grading speed. A grade given before using the product is a guess, not hindsight. Counterbalances SM-2.
- **SM-C3:** ticket count. Splitting work into more tickets to look productive adds tree noise. Counterbalances SM-1.

## 8. Open questions

1. Do Trello boards participate (custom field estimates, the gate), or are they an explicit exception?
2. How does an interactive Codex or OpenCode session that never claims through px get a ticket ref?
3. Which grandfathered trees, if any, should be adopted into human roots so their history counts?
4. How often does Grolf run value reports, and on which model budget?
5. Should the sweep use a hindsight-value signal at all, or leave value to the slower mode and budget decisions?
6. Both Plane workspaces (33god and automaticai) hold tickets; is a cross-workspace provenance parent read through one
   identity?

## 9. Assumptions index

- §4.2 FR-5: the latency budgets (warm structural read under 10 ms, full `px lineage` p95 under 200 ms for 200 nodes).
- §4.5 FR-14: the value queue has no automatic expiry.
- Initiative number I-19 (the latest in `initiatives.md` is I-18).
- The Plane webhook Krebs already watches (`krebs/tick/watch.mjs`) delivers parent changes made in the Plane UI.
