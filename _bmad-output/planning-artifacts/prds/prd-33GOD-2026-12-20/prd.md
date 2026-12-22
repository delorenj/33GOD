---
title: "I-19: Ticket provenance, effort and hindsight value"
status: final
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
tokens cost, and, in hindsight, what it was worth. Its readers are the operator, Grolf (`33god-pm`) as integration
owner, the component PMs who will own the pieces (Krebs, pilot, Candystore, Bloodbank, client-portal's gateway,
Holocene), and the architecture step that follows. The original PRD was a requirements baseline, not delivery
authorization. Later on 2026-12-20, the operator authorized execution of the approved I-19 and I-20 scope and
activation of ten-minute Candybar attendance after technical review and proof. No further approval is needed for
the approved build; genuine migration, access, spend and authority dependencies remain in force where applicable.
This authorization does not claim architecture, implementation or scheduling is complete.

It builds on the operator's drawing (`operator-spec.png`) and a cited read-only survey of the current system
(`research/ticket-provenance-value-2026-12-20/`). On 2026-12-20 the operator accepted the survey's recommendations D1-D9
subject to two changes: the lineage tree is cached in Redis (FR-6, FR-7), and value is a hindsight grade on human roots
only (§4.5). The same day the operator answered the open questions: no Trello, one Plane workspace (33GOD), no adoption
of existing trees, a cheap model for Grolf's reports, and frictionless session intake (FR-19..FR-21). Where this PRD goes beyond those words, the point is tagged `[ASSUMPTION]` and indexed in §9. Terms in §3
are used exactly. Mechanism and technology detail lives in `addendum.md`.

**Parallel sequencing amendment (operator, 2026-12-20).** I-19 remains the single authority for ticket
identity, single-parent provenance and per-node/subtree token and USD attribution. Agent Lake (I-20) starts
in parallel with a local, metadata-only coverage audit of 20–30 recorded runs and source-linked evidence
work; it does not wait for I-19's value queue, monthly report or fleet cutover. Joining runs to outcomes
requires the shared I-19 identity/attribution contract and independent outcome receipts; an evaluator is
optional only after reproducible evidence. Historical audit runs are descriptive and local, never adopted
into a pre-cutover provenance tree. Many-to-many evidence links do not change the single-parent tree or
count spend twice. Effort, success evidence and the existing human-root hindsight value remain distinct;
FR-16's operator/Grolf weighting is unchanged. See the [integration build flow](../../value-evidence-build-flow.md)
and [I-20](../../initiatives.md#i-20-agent-lake--reproducible-evidence-and-outcomes).

## 1. Vision

The operator runs a fleet of agents that create most of their own tickets. Today nothing guarantees that agent work
traces back to something the operator wanted. Estimates are T-shirt sizes that the router then treats as "value". And
most gateway requests carry no ticket: on 2026-12-20, 353 of 6,847 requests in 24 hours (about 5%) carried an explicit
ticket ref, 1,422 were tied to a session, and 5,072 had no root at all. The router that picks models for this work is
optimizing against noise.

I-19 makes three facts first-class. **Provenance:** every new ticket hangs off one tree whose top is a **human root**,
something the operator created or explicitly asked for. **Effort:** every leaf an agent works carries a Fibonacci
estimate, and every node knows its rolled-up complexity and what its subtree spent in tokens and dollars. **Value:** once
the work behind a human root is done and the operator has used it, the operator grades what it was actually worth, 1 to
5, and Grolf adds an adversarial second opinion.

Effort and value answer different questions. Effort says what the work should have cost, so the router can learn which
models finish a point of work cheapest. Value, judged in hindsight, says whether the work was worth doing. It is the
signal only the operator's experience can supply: "this would have taken me ages", "this rippled through my whole
pipeline". It adds depth to every return calculation from the first graded root on, not just once a model learns to
predict it. Together, effort and value make return on tokens measurable, and any agent can read its own place in that
picture with one cheap command.

None of this works unless a ticket ties to nearly everything, and that only happens if it costs nobody any effort. So
the operator just works: every interactive session starts in a directory bound to a board, its first prompt is matched
to a ticket (or becomes a new one), and the whole thread stays on it.

## 2. Target users

### 2.1 Jobs to be done

- **The operator** wants every token the fleet spends to trace to something they asked for, wants to grade what shipped
  in a few seconds when they use it, and wants to see which kinds of work and which routing choices returned the most
  value per dollar.
- **Any agent mid-task** wants to know, cheaply and without a crawl: what ticket am I on, what human root does it serve,
  and what sits around and below it, with estimates and spend.
- **Grolf** wants to audit outcomes adversarially: was the estimate honest, did the work land, is the value claimed
  supported by evidence.
- **The router's sweep** wants a cost per effort point that is comparable across arms. Mode and budget decisions want a
  slower value-per-dollar signal.

### 2.2 Non-users (v1)

- Clients and client-facing portals. This is internal fleet accounting, not billing (Milkshake owns money).
- Trello boards, and any board outside the 33GOD Plane workspace (operator, 2026-12-20).
- Trees that existed before the cutover. Only trees created from the cutover on count.

### 2.3 Key journeys

- **UJ-1. A dispatched worker finds its place.** Krebs dispatches an agent onto a leaf ticket. Every LLM request the
  agent and its subagents make carries that ref without the agent doing anything. Halfway through, it runs
  `px lineage <ref>` and gets, in one call, the path up to the human root and the root's whole tree, with Fibonacci
  estimates, rolled-up complexity, and tokens and dollars per node. It notices its subtree has spent four times its
  sibling's on a smaller estimate, and says so in its handback.
- **UJ-2. An agent splits work.** A worker decides its ticket needs two subtasks. It creates them with its ticket as
  provenance parent and an estimate each. The lineage cache for that root updates before the create returns, so the
  next `px lineage` anywhere in the tree sees them. An attempt to create a ticket with no parent and no operator
  directive is refused, with the reason.
- **UJ-3. The operator grades in hindsight.** Two weeks after the epic "one command for gateway switching" passed QA,
  the operator has used it daily. Holocene's value queue lists it with its tree's total effort and spend and Grolf's
  report. The operator gives it a 5 with a note: "saves me a morning every week". A month later the ripple effect looks
  smaller, so they revise it to 4. Both grades are kept.
- **UJ-4. Grolf reviews a finished root.** When a human root's work is done, Grolf reads its tree: estimates against
  actual spend, reverted commits, follow-up bug tickets, signs of use, and the effect on other projects in the registry.
  He files a report with a grade and findings ("estimated 8, spent like a 34; two children were rework"). Until the
  operator grades the root, his report is provisional.
- **UJ-5. The router learns, and the operator decides.** The hourly sweep moves arms on dollars per effort point. A
  monthly report shows value per dollar by mode and strategy across graded roots, and proposes mode or budget changes
  where the difference is backed by enough roots. The operator decides whether to apply them.
- **UJ-6. The operator just starts working.** The operator opens Claude Code in `~/code/33GOD/holocene` and types "the
  headroom cards should sort by tier". The directory is bound to the HOLOC board, so the intake reads the prompt and
  finds an open ticket about headroom ordering. The session starts with one line of context, "Ticket HOLOC-131 (matched
  by Jev)", and every request of the session, the first turn and subagents included, lands on HOLOC-131. The next morning they resume the
  thread and say "now do the same for the Modes grid"; it stays on HOLOC-131 without asking. In another session, a
  prompt about something new matches nothing, so the agent asks one question: "New root ticket on HOLOC?" The operator
  says yes, and the root is created from that prompt. In `~/tmp` the session opens with a warning that the directory is
  not bound to a board, and carries on.

## 3. Glossary

- **Ticket** — a Plane issue on any board in the 33GOD workspace. Every 33GOD project in the pjangler registry belongs
  on that one workspace; two boards still have to move there (§8). A ticket's identity is Plane's immutable issue id, which survives renames and moves between
  boards (addendum A1).
- **Provenance parent** — the one ticket a ticket was derived from. At most one per ticket. It may be on another board.
  Distinct from epic membership and, across boards, from Plane's own parent field.
- **Provenance record** — the authoritative store of provenance parents, human-root claims, their evidence and their
  change history. Plane's parent field mirrors it where Plane can (same board).
- **Epic membership** — the existing many-to-many grouping across boards. Informational; never part of provenance or
  totals.
- **Lineage tree** — the tree formed by provenance parents, rooted at a human root. It never contains a cycle.
- **Branch** — the path from a ticket up to its human root, plus that root's whole lineage tree. What `px lineage`
  returns.
- **Human root** — a ticket with no provenance parent that the operator created (evidence `creator`), or that an agent
  created on an operator directive (evidence `directive`).
- **Operator identity** — the operator's own Plane users and their untagged session messages. Crank, Wingman-relayed
  text flagged as unverified, and every agent identity are not the operator.
- **Operator directive** — a recorded operator message (session id, message id and a hash of its text) that asked for
  the work. A message typed by Crank is not an operator directive.
- **Orphan** — a ticket created after the cutover with neither a provenance parent nor a human-root claim.
- **Leaf** — a ticket with no children in the lineage tree.
- **Effort estimate** — a Fibonacci number from {1, 2, 3, 5, 8, 13, 21} on a ticket, for that ticket's own work.
- **Rolled-up complexity** — a ticket's effort estimate plus the rolled-up complexity of its children.
- **Attribution** — the link from an LLM request to the ticket being worked when it was made.
- **Bound directory** — a directory inside a registered project whose board is in the 33GOD workspace.
- **Interactive session** — an agent session the operator types into, on a supported harness (FR-19). A session Krebs
  dispatches is not interactive; it already carries its ticket.
- **Session binding** — the record that an interactive session (harness plus its native session id) works one ticket,
  from a given turn. Later prompts, resumed threads and subagents inherit it.
- **Intake** — the decision made on a session's first operator prompt: link an existing ticket, create a child under a
  matched parent, or ask whether to create a new human root.
- **Node spend** — tokens and dollars attributed directly to one ticket. **Subtree spend** — node spend summed over a
  ticket and its descendants in the current lineage tree.
- **Development complete** — a human root whose work has reached the board's QA or review state, or Done.
- **Value grade** — the operator's 1-5 judgement of a human root's worth, given after development is complete, from QA
  or real use.
- **Value report** — Grolf's adversarial assessment of a human root after development is complete: a 1-5 grade,
  findings, and evidence.
- **Hindsight value** — the combined value of a human root: two thirds the latest value grade plus one third the latest
  value report's grade, or the value grade alone when there is no report.
- **Value queue** — the list of development-complete human roots without a value grade.
- **Cutover** — the date the creation rule (FR-2) and claim gate (FR-10) start to apply.

## 4. Features

### 4.1 Provenance

**Description:** Every ticket created after the cutover is either a human root or names its provenance parent. The
operator's own tickets are human roots by construction. An agent may create a human root only when it carries an
operator directive. Tickets that slip through without either become orphans and enter an adoption flow instead of
blocking anyone. Tickets that existed before the cutover stay outside the experiment: they are never adopted into a
tree. Realizes UJ-2, UJ-6.

#### FR-1: Record provenance

The provenance record holds, for every ticket created after the cutover, its provenance parent or its human-root claim,
the evidence, and every change to them.

**Consequences (testable):**
- A ticket created by an operator identity with no parent reads back as a human root with evidence `creator`.
- A ticket created by an agent with an operator directive reads back as a human root with evidence `directive`, naming
  the session and message.
- A provenance parent on another board reads back as such. Where both tickets share a board, Plane's parent
  field shows the same edge.
- Every change of provenance parent or root claim is kept with who made it and when.
- An edge that would create a cycle is refused.
- Only an operator identity can give a human root a parent (demotion) or turn a ticket into a human root without a
  directive (promotion).
- An existing edge that is malformed (a cycle, an unknown ticket) is reported where the chain stops and is never
  followed.

#### FR-2: Refuse agent tickets without provenance

From the cutover, an agent identity cannot create a ticket that has neither a provenance parent nor an operator
directive.

**Consequences (testable):**
- `px task create` by an agent identity without `--parent` or a directive is refused with a message naming both options.
- Krebs-created tickets always carry a provenance parent.
- A directive whose message came from Crank, or whose hash does not match the recorded message, is refused as a
  human-root claim.
- A ticket whose creator cannot be resolved to an identity is treated as created by an agent.

**Out of scope:** retroactive enforcement on tickets created before the cutover.

#### FR-3: Find and adopt orphans

Orphans, and tickets created outside px (the Plane UI by an agent identity, the API, imports), are detected and offered
for adoption.

**Consequences (testable):**
- An orphan appears in an adoption queue within one hour of creation.
- Grolf can propose a provenance parent or a human-root claim for each orphan; the operator confirms or rejects.
- Tickets created before the cutover are never listed as orphans, and cannot be named as a provenance parent.

### 4.2 Lineage tree and `px lineage`

**Description:** Reading a ticket's whole branch is one call and almost free, because the tree's shape is cached in
Redis and only structural changes invalidate it. Edits to content, comments, labels, state or estimates never touch the
cached shape; those fields are read fresh and laid over it. The cache is a read model: it can be dropped and rebuilt
from the provenance record at any time. The proposed owners are Krebs for lineage (`ticket.lineage` atom), Candystore
for spend, and px as the surface that composes them; the architecture step decides (addendum A2). Realizes UJ-1, UJ-2.

#### FR-4: One-call branch read

Any agent or the operator can run `px lineage <ref>` and receive the branch for that ticket.

**Consequences (testable):**
- The result names the ticket, each ancestor up to the human root, and the root's full lineage tree.
- Every node carries: ref, title, board, state, effort estimate (or `unset`), rolled-up complexity, node spend and subtree
  spend (tokens and USD), and provenance evidence.
- Shape comes from the cache. Title, board, state and estimate are read fresh at call time. Spend is as fresh as
  Candystore's ingest, and the result says how old it is.
- `--json` returns the same as a stable document.
- A ticket whose chain hits an orphan, an unknown ancestor or a malformed edge reports where the chain stops and why,
  rather than inventing a root.

#### FR-5: Cheap warm reads

**Consequences (testable):**
- A warm structural read (the branch shape) answers from the cache without calling Plane.
- p95 latency of `px lineage --json` on a warm tree of up to 200 nodes is under 200 ms, of which the structural read is
  under 10 ms. [ASSUMPTION: these budgets are acceptable.]

#### FR-6: Structural invalidation only

The cached tree for a root changes when, and only when, a provenance edge changes: a ticket is added under a node,
removed, or moved to another provenance parent, or a human-root claim changes.

**Consequences (testable):**
- Creating or reparenting a ticket through px or Krebs updates the cached tree before the command returns.
- A same-board reparent or delete made in the Plane UI updates the provenance record and the cache within five minutes,
  through Plane's issue-update and delete events. [ASSUMPTION: the update payload carries the parent field;
  verified in architecture.]
- A reparent across trees updates both roots.
- Changing a title, description, comment, label, state or estimate does not invalidate the shape.
- A reconciliation pass at least hourly compares cached trees with the provenance record and Plane, repairs drift, and
  reports each repair. It is the bound when events are lost.

#### FR-7: Rebuildable cache

**Consequences (testable):**
- With the cache empty, `px lineage` still answers correctly (cold path) and warms the cache.
- Rebuilding every tree from scratch is one command and is idempotent.

### 4.3 Effort: Fibonacci estimates, roll-up and the claim gate

**Description:** The T-shirt scale is retired everywhere in favour of Fibonacci points. Every leaf must be estimated
before an agent may start it. A parent may carry an estimate for its own coordination work and may leave it unset.
Rolled-up complexity is computed, never typed. Realizes UJ-1, UJ-2.

#### FR-8: Fibonacci scale on every board

**Consequences (testable):**
- Every active board in the 33GOD workspace uses a points scheme with exactly 1, 2, 3, 5, 8, 13, 21.
- Existing sizes convert XS→1, S→2, M→3, L→5, XL→8, XXL→13, and the conversion is recorded per ticket.
- `px estimate`, `px task create --size`, Krebs' pre-triage sizer and every reader accept and print points. A writer
  given a T-shirt value refuses it and prints the mapping.
- An estimate of 21 is accepted with a warning that the ticket should be split.
- A failed estimate write stops the sizer's triage of that ticket and is reported.

#### FR-9: Rolled-up complexity

**Consequences (testable):**
- A ticket's rolled-up complexity equals its own effort estimate (0 when unset) plus its children's rolled-up complexity.
- An unset estimate anywhere in a subtree is reported as unset, and the roll-up is marked incomplete rather than
  silently counting 0.

#### FR-10: Claim gate on unestimated leaves

From the cutover, an agent cannot move a leaf to In Progress while its effort estimate is unset.

**Consequences (testable):**
- Agent transitions to In Progress go through one boundary: Krebs dispatch and `px claim` (and any px command that
  starts work) call it. It reads the estimate and the child count fresh at the moment of the transition.
- Krebs does not dispatch an unestimated leaf. It sends it to the sizer, and if sizing fails, holds it with the reason.
- An agent identity that moves an unestimated leaf to In Progress any other way (the Plane UI or API) is detected from
  the transition event; the ticket is moved back and the attempt reported.
- A child added while a claim is being decided cannot make the claim pass on stale data: the check and the transition
  are one step.
- An operator identity moving a ticket by hand is not blocked.

### 4.4 Attribution per node

**Description:** This whole initiative only works if a ticket ties to nearly everything, so attribution must cost the
operator and the agents nothing. Dispatched agents carry their ticket from launch. Interactive sessions get theirs from
an intake on the first prompt and keep it for the whole thread. Spend lands on the ticket being worked; the lineage tree
supplies everything above it. A request whose ticket is not known is reported as unattributed, never given a stale or
guessed ref. Realizes UJ-1, UJ-6.

#### FR-11: Automatic ticket ref on requests

**Consequences (testable):**
- An agent Krebs dispatches has its ticket ref on every gateway request it and its subagents make. Each runtime (Claude
  Code, Codex, OpenCode, Hermes) is proven on its own, including subagents.
- An interactive session's requests are attributed through its session binding (FR-21), not through a header the
  session would have to be relaunched to change.
- A process working two tickets in turn carries the current one only; a request made between them is unattributed.
- The ref is the worked ticket (usually a leaf), not its root.
- A runtime without a proven mechanism sends no ref; its requests count as unattributed.

#### FR-12: Node and subtree spend

**Consequences (testable):**
- Candystore reports node spend and subtree spend for any ticket over any time window.
- Node spend never moves: a request stays on the ticket it was attributed to.
- Subtree spend is computed against the current lineage tree. After a reparent, the moved ticket's spend counts toward
  its new ancestors and leaves its old ones, for every window. A report names the tree version it used, and the change
  history (FR-1) can reproduce an older one.
- Subtree spend equals the sum of its tickets' node spend; nothing is double-counted through epic membership.
- Spend attributed by inference (branch name, prompt mention, session lineage) is labelled inferred, separately from
  spend carrying an explicit ref. Spend attributed through a session binding counts as explicit: the binding is a
  recorded decision, not a guess.
- Unattributed spend is reported as its own total.

#### FR-19: Board-bound interactive sessions

Every interactive session on a supported harness resolves its working directory to a board when it starts.

**Consequences (testable):**
- Supported harnesses are Claude Code, Codex, OpenCode, Kimi Code, Gemini CLI and Hermes; Pi joins when its hook
  adapter exists. Each is proven on its own.
- A session in a bound directory knows its board before the first prompt is answered.
- A session in an unbound directory (outside a registered project, a project without a board, a Trello board, or a
  board not yet on the 33GOD workspace) shows one warning that names the reason, then continues normally.
- An unbound directory only removes the intake's default board. A ticket ref in a prompt, or a binding the session
  already holds, still applies; otherwise the session's requests are unattributed.
- Two sessions in the same directory are resolved and bound independently; nothing is keyed by directory alone.

#### FR-20: First-prompt intake

On an interactive session's first operator prompt, the intake ties the session to a ticket.

**Consequences (testable):**
- A ticket ref named in the prompt, or a ticket the session already holds (a Krebs dispatch, an earlier `px claim`),
  wins without classification.
- Otherwise Jev compares the prompt with open tickets, the bound board's first and then a bounded shortlist from the
  rest of the workspace, with "none of these" always a possible answer. The intake does exactly one of:
  - **link**: a clear match binds the session to that ticket. Any open ticket can be linked, including one created
    before the cutover: its spend is recorded, but it joins no tree;
  - **child**: a clear parent but no matching ticket creates a new ticket under that parent, from the prompt, and binds
    the session to it. Only a ticket eligible as a provenance parent (created after the cutover, not deleted) can be
    the parent; otherwise the intake asks;
  - **ask**: no clear match asks the operator one question, whether this is a new human root on the bound board. Yes
    creates the root with the prompt as its operator directive; no lets the operator name a ticket, or skip and leave
    the session unattributed.
- The intake is one idempotent operation per session and prompt. A retry after a timeout or an uncertain Plane answer
  finds the earlier outcome or the ticket it created; it never creates a second ticket or a competing binding.
- The agent's context shows one line with the outcome (ticket ref, link or child, and Jev's confidence), so a wrong
  match is visible at once.
- The operator can correct the binding with one command; the correction applies from the next turn and is recorded as
  a Jev miss.
- A prompt that contains a Crank tag anywhere (`[crank]` or `[crank relay]`) can link or create a child, but never
  creates a root; the question waits for the next untagged prompt.
- The intake never blocks the session, and it changes no ticket state. A ticket the intake creates is estimated by the
  sizer afterwards; if sizing fails, the estimate stays unset and the roll-up shows it incomplete (FR-9). The claim gate
  (FR-10) governs agent transitions, not the operator's interactive work.
- If the intake fails or exceeds its time budget, the session continues and the intake tries again on the next prompt.
- The thresholds for link and child are calibrated on the operator's first real sessions and published with their
  measured accuracy. [ASSUMPTION: thresholds are set after calibration, not fixed in this PRD.]

#### FR-21: Session binding for the whole thread

Once bound, a session keeps its ticket for every later prompt, resumed thread and subagent, until the operator changes
it.

**Consequences (testable):**
- Later prompts in the thread are attributed to the session's ticket without another classification.
- Resuming or continuing the thread, and compaction, keep the binding, for each supported harness.
- The binding outlives the ticket's state: work in the thread after the ticket closes still lands on it. Only an
  explicit correction or rebind changes it.
- Subagents inherit their parent session's binding where the harness exposes the parent-child link; a subagent whose
  parent cannot be established is unattributed. Each harness is proven on its own, including subagents started before
  the binding.
- The binding is stored durably, keyed by harness and native session id, and survives a restart of any service.
- The gateway records each harness's native session id on every request, so requests can be joined to bindings. Each
  harness is proven to send the same id its hooks report.
- A binding takes effect from the prompt that triggered it, by that prompt's submission time, so the first turn's
  requests land on the ticket even when the intake finishes after they start. A correction or rebind takes effect from
  the next prompt and never moves spend made before it.
- A request whose session id cannot be joined to a binding is unattributed, never assigned by guess. A binding recorded
  late is applied to already-ingested requests of its interval.

### 4.5 Hindsight value

**Description:** Value belongs to human roots only, and only after the fact. When a human root's development is
complete, it enters the value queue. The operator grades it once they have actually used what it delivered, in QA or in
daily use, and can revise the grade as ripple effects show up. Grolf files one adversarial value report per root. The
operator's grade is what makes value real; Grolf's report sharpens it but never stands in for it. Realizes UJ-3, UJ-4.

#### FR-13: Value grade on human roots

**Consequences (testable):**
- Only a development-complete human root can receive a value grade; any other ticket is refused.
- Only an operator identity can give or revise a value grade.
- A value grade is an integer 1-5 with an optional note, recorded with its time.
- Every revision is kept and the latest is current. A root reopened after grading keeps its grade.
- Value never blocks any lifecycle transition.

#### FR-14: Value queue

**Consequences (testable):**
- Development-complete, ungraded human roots appear in a value queue in Holocene with their rolled-up complexity,
  subtree spend, time since development completed, and Grolf's report if filed.
- The operator can grade from the queue in one action.
- A root stays in the queue until graded or explicitly dismissed. [ASSUMPTION: no automatic expiry.]

#### FR-15: Grolf's value report

**Consequences (testable):**
- When a human root becomes development-complete, a value report is started for it. Grolf files it within 24 hours, or
  the root shows the report as missing, with the reason. Reports run on a cheap model: the experiment is low risk
  (operator, 2026-12-20).
- A root has at most one current report: a 1-5 grade, findings, and the evidence read (estimates against spend, reverts,
  follow-up defects, signs of use).
- Grolf judges with knowledge of 33GOD and the main projects in its registry, and the report names any effect the work
  had on other projects.
- The report states, separately, whether the effort estimates in the tree were honest.
- Grolf may revise his report; revisions are kept.
- A report on a root without a value grade is marked provisional.

#### FR-16: Hindsight value

**Consequences (testable):**
- Hindsight value = 2/3 × latest value grade + 1/3 × latest value report grade, or the value grade alone when no report
  exists. The weights are a starting point the operator can revise. [ASSUMPTION]
- Both grades are always shown beside the hindsight value. Where they differ by two or more, the root is flagged for the
  operator.
- A root with only a provisional report has no hindsight value. [ASSUMPTION: Grolf alone never scores a root.]
- Value is a separate fact from effort everywhere it is stored or reported.

### 4.6 Consumers: router and operator view

**Description:** The gateway's strategy sweep scores arms on effort, which is available as soon as the work is done.
Value arrives weeks later and drives slower decisions: which mode or strategy is worth its spend for which kind of work,
and how much budget it deserves. The router modes and strategies work (client-portal AAI-87..AAI-90) consumes both.
Realizes UJ-5.

#### FR-17: Sweep on dollars per effort point

The arm score and its fallback follow the rule in addendum A6.

**Consequences (testable):**
- An arm's score is the dollars it spent on scored tickets divided by the effort points those tickets are credited to it.
  A scored ticket reached Done in the window with a set estimate and explicitly attributed spend.
- A ticket's points are split across the arms that worked it, in proportion to each arm's successful requests on it.
- Failed requests count their dollars and earn no points. A ticket closed without being done, and spend on rework
  children (children Grolf or the operator marked as rework), count their dollars and earn no points.
- Every arm of a role is compared on the same basis. If any arm of a role has fewer scored tickets than the minimum (A6),
  the whole role falls back to the per-request basis.
- The sweep never reads value.

#### FR-18: Return reports and mode decisions

**Consequences (testable):**
- A report shows, for graded human roots in a window: hindsight value, subtree spend, rolled-up complexity, value per
  dollar, and how the spend split by mode and strategy.
- Value is never apportioned across modes. A root counts toward a mode when that mode carried at least 60% of its
  explicitly attributed subtree spend; other roots are listed as mixed. [ASSUMPTION: 60%.]
- Every figure shows the number of graded roots behind it; a figure resting on fewer than five is marked insufficient.
  Graded and ungraded roots are always counted apart.
- Inferred and unattributed spend is shown but left out of value per dollar.
- Monthly, the report proposes mode or budget changes where value per dollar differs between modes on sufficient roots,
  labelled as association rather than cause. The operator decides; nothing switches automatically.
- Holocene's Gateway tab shows value per dollar by mode and strategy with those counts.

## 5. Non-goals

- Not a time tracker or productivity score for agents.
- Not billing: Milkshake owns money, and nothing here computes a client amount.
- No value on non-root tickets, and no value forecast at intake in v1.
- No replacement of Plane as the ticket store. Redis holds a read model only.
- Nothing retroactive: no gate on, and no adoption of, tickets created before the cutover.
- Never blocking a session: an unbound directory, a failed intake or an unattributed request warns and carries on.
- No automatic mode or budget change driven by value.

## 6. MVP scope

### 6.1 In scope

- FR-1..FR-21 for the boards of the 33GOD workspace.
- One cutover date for FR-2, FR-10 and FR-19..FR-21, announced to every PM.
- Before the cutover: every registered project with a Plane board has it on the 33GOD workspace (§8 Q1).

### 6.2 Out of scope for MVP

- Trello boards, and boards outside the 33GOD workspace.
- Predicting value from a root's description to choose a mode before work starts (v2, once enough graded roots exist).
- Backfilling attribution for spend recorded before FR-11 ships.

## 7. Success metrics

The request population for SM-1 is every gateway request made with a 33GOD fleet token (agents, Hermes, the operator's
own tools); client tokens are excluded. A request counts as attributed when it carries an explicit ticket ref, or when
its session had an effective binding at the request's time (FR-21).

**Primary**
- **SM-1:** share of that population that is attributed: from 5.2% (353 of 6,847 carried an explicit ref,
  2026-12-20) to 80% within 30 days of FR-11 and FR-21. Validates FR-11, FR-12, FR-21.
- **SM-2:** development-complete human roots with a value grade within 21 days: at least 60%. Validates FR-13, FR-14.

**Secondary**
- **SM-3:** agent transitions of unestimated leaves to In Progress after the cutover that stick: 0. Validates FR-10.
- **SM-4:** warm `px lineage` p95 under 200 ms; reconciliation repairs per week trending to 0. Validates FR-5, FR-6.
- **SM-5:** orphans older than 7 days: 0. Validates FR-3.
- **SM-6:** interactive sessions in bound directories that are bound to a ticket after their first operator prompt: at
  least 90%. Sessions the operator chose to skip, and intake failures, are counted apart and not hidden in the rate.
  Validates FR-19, FR-20.
- **SM-7:** intake corrections (FR-20) per 100 bound sessions, trending down after calibration. Validates FR-20.

**Counter-metrics (do not optimize)**
- **SM-C1:** median effort estimate per ticket. Inflating estimates lowers dollars per point without any work getting
  cheaper. Grolf's estimate-honesty finding watches it. Counterbalances FR-17.
- **SM-C2:** grading speed. A grade given before using the product is a guess, not hindsight. Counterbalances SM-2.
- **SM-C3:** ticket count. Splitting work into more tickets to look productive adds tree noise. Counterbalances SM-1.
- **SM-C4:** tickets the intake creates per day, and how many are later closed as duplicates. Binding every session by
  creating a child each time would raise SM-6 while flooding the boards. Counterbalances SM-6.

## 8. Open questions

None blocks architecture.

1. Two registered projects have boards in the `automaticai` workspace, not 33GOD: client-portal (AAI) and
   james-brennan (2026-12-20 registry). Moving them to the 33GOD workspace is a prerequisite of the cutover (§6.1);
   until then their sessions get the FR-19 warning. Plane may not move a project across workspaces in place, so the
   move may mean recreating the boards and updating each `.project.json`. Owner: operator.
   **Resolved 2026-12-21:** no move. Both repos were rebound to new 33god boards, client-portal to PORTAL and
   james-brennan to BRENNAN; the old `automaticai` AAI and JIMB boards are abandoned history, neither migrated nor deleted.

Resolved:
- The sweep does not use value (FR-17); value drives monthly mode and budget proposals (FR-18).
- Trello does not take part; one workspace, 33GOD (operator, 2026-12-20).
- Interactive sessions get their ticket from the intake and the session binding (FR-19..FR-21; operator, 2026-12-20).
- No tree that existed before the cutover is adopted (operator, 2026-12-20).
- Grolf's value reports run on a cheap model (operator, 2026-12-20).

## 9. Assumptions index

- FR-5: the latency budgets (warm structural read under 10 ms, full `px lineage` p95 under 200 ms for 200 nodes).
- FR-6: Plane's issue-update event carries the parent field, so UI reparents arrive within five minutes.
- FR-14: the value queue has no automatic expiry.
- FR-16: the 2/3 and 1/3 weights are a revisable starting point; a root with only Grolf's report has no hindsight
  value. The operator's change said Grolf's report is weighted with the operator's grade; excluding Grolf-only scoring
  is inferred.
- FR-18: a root counts toward a mode at 60% of its attributed subtree spend.
- FR-20: link and child thresholds are set by calibration on real sessions, not fixed here.
- FR-21: every supported harness exposes a native session id that both its hooks and its gateway requests carry, so a
  binding can be joined server-side. Today the gateway records task, agent and parent-session headers but not a native
  session id (`request_facts.go:64-99`), so recording it is new gateway work. Verified per harness in architecture; a
  harness that fails stays unattributed.
- §3 Human root: a root an agent created on an operator directive counts as human-created and can receive a value grade.
  The operator's "only the human-created root tickets" is read as "roots, not every ticket", since the drawing defines a
  root as created or explicitly derived by the operator.
- Initiative number I-19 (the latest in `initiatives.md` was I-18).
