---
name: krebs
description: Krebs lifecycle v2, the one ticket lifecycle for every 33GOD Plane board, and the doctrine for agents working it. Use for any board, lifecycle, triage, dispatch, handback, hold, verdict or review work - triaging a Todo ticket, implementing a dispatched one, handing work back with evidence, parking a ticket on a person or a blocker, giving a verdict, or recording a decision event. Replaces the momo skill. Triggers - "triage this ticket", "lifecycle:triaged", "lifecycle:review", "needs-input", "hand back", "SENT BACK", "who dispatches", "krebs tick", "work the board".
---

# Krebs: the board lifecycle (v2)

Source of truth: `~/code/33GOD/krebs/spec/lifecycle.v2.yaml` (rules) and
`~/code/33GOD/krebs/docs/lifecycle.md` (explanation). If this file and the spec disagree, the spec
wins. Krebs retires Momo: no nine-lane boards, no prompt-driven dispatch, no WIP-by-prose.

A repo with a linked Plane board and no scope gets one from pj (`pj migrate fleet.krebs-scope`, which runs `flume hire pm`, and `pj init` does it for every new project); `krebs coverage --repo <path>` says whether a repo is covered, exempt (client workspace, TIKT, `plane.krebs: false`, not Plane) or uncovered.

## Lanes: stock five, everywhere

| Lane | Meaning |
|---|---|
| Backlog | Owner's queue (default lane). Nothing runs from here. |
| Todo | Accepted work. Entering Todo starts triage; a triaged ticket waits here for a slot. |
| In Progress | Being implemented, or waiting for its verdict. |
| Done / Cancelled | Terminal. |

Lifecycle meaning lives in **labels**, never in extra lanes. Do not invent lanes or states.

## Labels and who sets them

| Label | Meaning | Set by |
|---|---|---|
| `agent:working` | an agent turn is running on it now | pickup chip, krebs dispatch, `px claim` |
| `lifecycle:triaged` | triage finished; ready for a slot (on an epic container: planned) | the sized triage runner (or a triage turn), as its last write |
| `lifecycle:review` | handed back, awaiting verdict (only valid in In Progress) | the implementation turn |
| `lifecycle:needs-input` | waiting on a person; question is in a comment | any turn |
| `lifecycle:blocked` | waiting on another ticket or outside thing | any turn |
| `agent:failed` | a turn failed, nobody has looked | lane errors |
| `lifecycle:human` | the owner took this ticket by hand (emergency hold) | the owner only |

Hold labels = `needs-input`, `blocked`, `agent:failed`, `human`. A held ticket is never dispatched and never
occupies a slot. **`lifecycle:human` means hands off entirely:** no agent adds or removes it, and on a
ticket that carries it you write nothing at all (no label, state, comment or claim); stop the turn. `px task create -l` refuses `agent:` labels on purpose: they are automation-only.

## Hard rules

1. **Agents never touch `agent:working`.** Not add, not remove, not "to be safe". The pickup chip owns
   it during a turn; otherwise only `px claim` (adds) and `px release|close|cancel` (remove) touch it.
2. **Only `krebs tick` dispatches Todo to In Progress.** It is the one dispatcher: the Candybar
   `krebs-tick` schedule (every 10 minutes, the backstop) plus `krebs watch`, which runs the same tick
   for one board within about a minute of a Plane edit or a finished agent turn. Never move a Todo ticket to In Progress yourself, never `px claim` a ticket
   you were not dispatched, never re-dispatch around a full scope. No slot means wait.
3. **Never change a ticket's state from a triage turn.** Triage writes labels, comments, a size and,
   at L/XL, child tickets; never the state.
4. **Hold with a label, not a lane.** The lane does not change.
5. **Evidence over status.** A label or lane is a claim; the evidence comment is the proof.
6. Never publish `repo.task.*` / `repo.board.*` events by hand; Plane writes echo through the webhook.

## Triage contract

**Krebs triages for you, sized.** Since 2026-12-09 (lifecycle spec 2.8.0) `krebs tick` sends no PM
turn for triage by default. For every Todo ticket without `lifecycle:triaged` or a hold label, it
starts the sized triage runner (`krebs/tick/triage-runner.mjs`):

1. **Size.** Pilot stores Fibonacci own-work points, using an if-unset write so an existing estimate wins. Jev and structural floors select a separate t-shirt workflow budget; that budget is not written to the native estimate. On a board with no active Fibonacci scheme nothing is written: a t-shirt-sized ticket keeps its size, which also picks the budget, and an unsized one stays unset. Both are triaged.
2. **Triage at that size.** One capped one-shot runs that size's workflow from the
   `triage` skill hub (`~/.agents/skills/triage`: `policy.json` caps the route, turns,
   token budget, wall clock and the `todo`-only toolset). The model sees a bounded pack: the
   ticket, its newest comments and, by size, neighbours, the README and linked specs.
3. **Apply.** The runner writes the result: AC and scope comment, labels, priority, at L the child
   tickets (each blocking the parent), and `lifecycle:triaged` last. An epic container gets the XL
   planning pass instead: a planning page and stories in Backlog. It is never dispatched itself.

The old path, one uncapped PM turn per ticket, is still there behind
`KREBS_TRIAGE_EXECUTOR=bloodbank`. Read or set numeric own-work using `krebs size REF [POINTS]` from the bound repo. Supported points are 1, 2, 3, 5, 8, 13 and 21; 21 warns. This does not select a workflow budget.

**When a triage turn is still sent to you** (the bloodbank executor, or a person asks you to triage),
first skip the ticket if it already has `lifecycle:triaged` or a hold label (SENT BACK and release
re-entries skip triage). Otherwise choose the appropriate triage workflow budget independently of the ticket's own-work points:
read the ticket and its comments. Later comments win over the description. Check the acceptance
criteria: non-empty, testable, enumerated and covering the requirement. Repair thin criteria by
editing the description or by commenting. Do not start the work. End with exactly one of:

- **Finished:** add `+lifecycle:triaged` as your **last action**. The chip clears `agent:working` at turn end.
- **Cannot finish without a person:** add `+lifecycle:needs-input` and post the question as a comment
  (one concrete question, what you tried, what answer unblocks it). Do not add `triaged`.

Never both, never neither, and never `triaged` before the work of triage is actually done: it is what
makes the ticket dispatchable.

## Implementation (krebs dispatched you to In Progress)

The ticket is already In Progress with `agent:working`. Do the work in the child repo's own workflow
(delegate code to workers where your role says so). Finish with a handback, which depends on the
scope's registry row (`plane.review`):

| Scope has a verdict giver (`plane.review: true`) | Handback |
|---|---|
| yes | add `+lifecycle:review` and post an evidence comment. Leave it In Progress. Do not close it. |
| no | close it Done (`px close <ref> -m "<evidence>"`) with the evidence comment. |

Evidence comment: a few plain sentences for Jarad: what changed, how you know it works (the check
you ran and its result, in words), and anything you did not do. Link the commit or PR rather than
pasting SHAs, hashes, ids, test counts or command output; those belong in the commit message. A
handback with no evidence is a failed handback, and so is one nobody can read in ten seconds.
Keep implemented, tested, installed, deployed and outstanding apart: say which of those each
change actually reached, and never let "implemented" stand in for "deployed".

A user-visible change (a page, screen, UI or rendered output) also gets pictures: run the
`ticket-capture` skill (`open-capture assess-pr`, then `oc-evidence --publish`) and put its links
in the evidence comment. It captures headless, never in the live browser. It is best effort: if
it fails, say so in one line and hand back anyway, because a capture never holds a ticket (spec 2.10.0).

Stuck mid-work: `+lifecycle:needs-input` (question as a comment) or `+lifecycle:blocked` (comment what
it waits on; record the blocker as a Plane relation, `px link add A B --blocks`). The lane stays In
Progress and the ticket stops holding a slot, so krebs can dispatch the next one. Park, do not tunnel.
The relation is what wakes it: once every `blocked_by` ticket is Done or Cancelled, krebs removes
`lifecycle:blocked` and the ticket re-enters the flow. A blocked label with no relation lapses after 3
quiet days: krebs lifts it and the ticket gets a turn (at most once a week). If the wait is on a person,
use `lifecycle:needs-input`; if it is on something outside Plane (an inbox, a store review), give it a
Candybar that removes the hold when the answer arrives (play-closed-test-coordinator's reply watch).

## Verdict giver (the PM)

You see tickets In Progress + `lifecycle:review`, either in your own pass or because krebs tick sent
you a **review turn** (reason `ticket-review`) for one that has waited 30 quiet minutes. Judge against
the acceptance criteria and the evidence you check yourself, not the implementer's summary; the
reviewer is never the implementer, so have an independent worker check code. For a user-visible
change, open the linked screenshots or video and judge from them; with none, you may run
`ticket-capture` yourself. A missing capture earns a note, never a send-back on its own. End with exactly one:

- **Accepted:** `px close <ref> -m "<one-line reason>"` (Done).
- **SENT BACK:** `px release <ref> -m "returned: <criterion>"` naming the specific unmet criterion.
  It goes to Todo, keeps `lifecycle:triaged` and waits for a slot; it is not re-triaged.
  `lifecycle:review` is cleared when it leaves In Progress.
- **Needs a person:** `px attention <ref> -m "<question>"`.

A review turn that ends with none of these is sent again after 3 hours, at most 3 times per handback; then Krebs parks the ticket with `agent:failed` and one comment (the count is per ticket since `lifecycle:review` was added, not per ticket version, because the pickup chip rewrites the version every turn). Remove `agent:failed` to start a fresh count.

**Review turn false premise.** The dispatch prompt asserts the ticket "is In Progress with
`lifecycle:review`: its implementation turn handed it back." That assertion is not evidence — the
live ticket is. Krebs can dispatch a review turn for a ticket that never carried `lifecycle:review`
(e.g. the implementation turn failed, was never run, or the handback label was never added). The
gate check is the first and only thing that matters: re-read the ticket live. If it is not In
Progress, does not carry `lifecycle:review`, or carries a hold label, **stop and change nothing** —
do not judge, do not comment, do not add `lifecycle:review` yourself to make the turn "work", and
do not attempt to fix the dispatch. Fabricating a handback label is worse than a missed turn: it
puts a fake `lifecycle:review` on the board that a future verdict giver will treat as real. Report
the false premise and end the turn.

The PM ranks, flags and judges. It does not dispatch. In launch mode (`.launch.yaml`
`mode: launch`; `live` and `steady` run no launch pass) the same PM gives the verdict through the launch pass's `--apply`: a reviewed ticket
shipped in a published build is accepted and closed citing that build. There is no Launch Director
desk; the role is retired.

## PM passes

PMs accept (Backlog to Todo), order Todo (Plane `sort_order` is dispatch order, then priority, then
sequence id), park (to Backlog), cancel, close accepted work and relay answers to `needs-input`
tickets. Writes go through `px`, `px-apply.py` or, in launch mode, the launch pass's
`launch-pass.py --apply` (interval-driver), under the board-driver lease
(`interval-driver/scripts/board-lease.py`) when passes can overlap. The lease serializes board
writes; it is not a work limit.

## Slots (what krebs enforces, so you never have to)

Per scope (registry row): 2 implementation slots, `plane.wip` overrides. Occupied = In Progress AND
NOT `lifecycle:review` AND NOT a hold label AND NOT an epic. Over the limit it drains, never evicts. Dispatch guard:
free slot, `lifecycle:triaged`, no `agent:working`, no hold label, not an `epic` container, no open
blocking relation. Krebs also repairs `lifecycle:review` outside In Progress and `agent:working` on
Done/Cancelled. And it releases orphans: a ticket quiet for 30 minutes whose agent turn is over
(Candystore shows no live turn) but that still holds a slot goes back to Todo with its other labels
kept; a stale `agent:working` elsewhere is removed; a ticket released twice in a week gets
`agent:failed`. So a turn that ends without a handback or a hold label costs a re-dispatch, not a
slot forever. End your turn with a handback or a hold label anyway: that is the contract.

## Recording a decision

For a consequential judgment (accepting a review, cutting scope, choosing an approach, parking work),
emit one decision event citing pillars. It writes the local trail and publishes
`bloodbank.repo.decision.recorded` (repo slug in `data.repo`, pillars in `data.basis`):

```bash
python3 ~/code/33GOD/krebs/skills/krebs/scripts/record-decision.py \
  --decision "<one line>" --basis "<pillar-slug>" [--basis "<pillar-slug>" ...] \
  --reasoning "<why: tradeoffs, what you rejected>" [--issue <REF>] --actor <your agent id>
```

Run from inside the repo (it needs the nearest `.project.json`). `--dry-run` prints the envelope
only; `--local-only` skips the bus. Exit 3 means the trail is saved but the bus publish failed. This
records your judgment, not the Plane write itself.

## Commands

The command inventory below is generated by Skillex from the colocated `usage.kdl`,
which is copied byte-for-byte from the authoritative `krebs/krebs.usage.kdl`.
After changing that CLI spec, refresh this copy and run
`node ~/code/skillex/dist/cli.js skill commands --path krebs/skills/krebs`
from the 33GOD root. The installed `skillex` on PATH may not expose `skill commands`;
check its help rather than substituting a handwritten list. Check drift with
`node ~/code/skillex/dist/cli.js skill lint --path krebs/skills/krebs --json`.
The existing three-skill `krebs/skills/` layout independently causes `E_HUB_COUNT`
(exit 3) on direct root-hub lint; verify drift exit 6 in an isolated one-hub
fixture with `python3 krebs/skills/krebs/check-generated-commands.py`.

<!-- skillex:commands:start -->
- `krebs`
- `krebs tick` — `--board <KEY>`, `--dry-run`, `--json`, `--trigger <KIND>`, `--verbose`, `--registry <PATH>`, `--journal <PATH>`, `-h --help`
- `krebs watch` — `--consumer <NAME>`, `--registry <PATH>`, `--journal <PATH>`, `--verbose`, `-h --help`
- `krebs status` — `--board <KEY>`, `--ticket <KEY>`, `--json`, `--registry <PATH>`, `--journal <PATH>`, `-h --help`
- `krebs size` — `--if-unset`, `--json`, `-h --help`
- `krebs delivery` — `-h --help`
- `krebs delivery ingest` — `--input <PATH>`, `--json`
- `krebs delivery validate-observation` — `--input <PATH>`, `--json`
- `krebs delivery read-observation` — `--id <SHA256>`, `--json`
- `krebs delivery read-snapshot` — `--sha256 <SHA256>`, `--json`
- `krebs delivery observation-schema` — `--json`
- `krebs coverage` — `--board <KEY>`, `--workspace <W>`, `--repo <PATH>`, `--json`, `--registry <PATH>`, `-h --help`
- `krebs authority` — `--db <PATH>`, `--json`, `-h --help`
- `krebs authority init` — `--json`
- `krebs authority mutate` — `--json`
- `krebs authority operation` — `--json`
- `krebs authority close` — `--json`
- `krebs authority snapshot` — `--json`
- `krebs authority project` — `--rebuild`, `--json`
- `krebs authority bind` — `--json`
- `krebs authority binding` — `--json`
- `krebs authority session-intake` — `--json`
- `krebs authority session-edge` — `--json`
- `krebs authority session-bind` — `--json`
- `krebs authority session-directive` — `--json`
- `krebs authority session-show` — `--json`
- `krebs authority start` — `--json`
- `krebs authority start-receipt` — `--json`
- `krebs authority start-reconcile` — `--json`
- `krebs authority start-begin` — `--json`
- `krebs authority start-settle` — `--json`
- `krebs authority start-status` — `--json`
- `krebs authority publish` — `--json`
- `krebs authority backup` — `--json`
- `krebs authority restore` — `--json`
- `krebs authority payload-hash` — `--json`
<!-- skillex:commands:end -->

## Never

- Touch `agent:working`, dispatch, or move Todo to In Progress (rules 1 and 2).
- Change state during triage, or end triage without `triaged` or `needs-input`.
- Hold by moving lanes, or leave `lifecycle:review` on a ticket outside In Progress.
- Close a review-required ticket yourself, or review your own work.
- Restate ticket status in docs; link `REF-123` and let the board be the source.
