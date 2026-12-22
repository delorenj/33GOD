---
name: i19-desk
description: Temporary coordination desk for I-19 (ticket provenance, effort, hindsight value) and I-20 (Agent Lake). Use when asked about I-19 or I-20 status, which component PM is doing what, what each owner works on now and next, the I-19 dashboard, kicking off owner epics and stories, analyzing the cross-project situation and deciding the next actions, or when an owner PM reports I-19 progress. Retire when 33GOD-193 and 33GOD-194 are Done.
---

# I-19 desk

The desk coordinates one cross-repo program: I-19 (every new ticket traces to a human root, carries a
Fibonacci estimate, knows its own and its subtree's spend, and gets a hindsight value grade) and its
sibling I-20 (Agent Lake evidence). Eight owners build it in their own repos. The desk does not build
anything. It reads their boards, publishes one dashboard, and decides who should be asked to do what
next.

**It is temporary.** Retire it when 33GOD-193 and 33GOD-194 are Done: pause its Candybar row, remove
this skill directory and its `.gitignore` exception, and say so on both tickets.

The directory sits under the ignored skill projection `/.agents/skills`, so stage changes with
`git add -f .agents/skills/i19-desk` (as `33god-merge-forward` does).

## Truth and ownership

- Boards are the record. The dashboard is a projection of what the desk last read; it is never a
  second status ledger. If the dashboard and a board disagree, the board wins and the next refresh
  fixes the page.
- Requirements: the final PRD and addendum. Decisions: the architecture spine (AD-1..AD-9). Paths are
  in `roster.json` under `docs`.
- Each owner PM plans and builds in its own repo (the Director Rule). The desk never writes another
  repo's epics, stories or code. It asks the owner.
- `33god-pm` (Grolf) is the coordinator. It owns the root workstream (Krebs lineage, binding and the
  start gate; the Grolf value report; Waybill) and runs the analyze-and-decide pass.
- Jarad approved the I-19 and I-20 build on 2026-12-20. Nothing goes back to him for re-approval,
  review or sign-off. Only operator-only facts, spending and credentials belong under Needs
  Jarad. (The AAI/james-brennan board move is gone: on 2026-12-21 both repos were rebound to new
  33god boards PORTAL and BRENNAN; the old automaticai boards are abandoned history.)

## Files

| Path | What |
|---|---|
| `roster.json` | Workstreams: owner agent, board, repo, epics doc, decisions, seam, contract ticket, seed tickets. Gates. Dashboard location. The only file to edit when an owner or ticket changes. |
| `scripts/desk.py` | Every desk operation. Stdlib Python; run it with `python3 -I`. |
| `scripts/test_desk.py` | Offline tests: `python3 -I -m unittest discover -s .agents/skills/i19-desk/scripts -p 'test_*.py'` from the 33GOD root. |
| `workflows/*.md` | The four workflows below. |
| `~/.local/state/i19-desk/` | Runtime: last snapshot, dispatch receipts, decisions log, plans, Needs Jarad list, the rendered page. Never committed. |

## Workflows

| When | Read |
|---|---|
| Send owners the epics-and-stories kickoff, or a single bounded ask | [workflows/kickoff.md](workflows/kickoff.md) |
| Update the dashboard after any I-19 board change, or find its URL | [workflows/refresh.md](workflows/refresh.md) |
| See or report each PM's current and next task | [workflows/status.md](workflows/status.md) |
| Analyze the situation and decide the next actions (the coordinator's pass) | [workflows/analyze.md](workflows/analyze.md) |

## Commands

```bash
D=/home/delorenj/code/33GOD/.agents/skills/i19-desk/scripts/desk.py
python3 -I $D refresh            # read boards, render, publish on change; prints the URL
python3 -I $D url                # the dashboard link
python3 -I $D brief              # the compact state an analysis pass reads
python3 -I $D kickoff --dry-run  # preview the owner kickoff; drop --dry-run to send
python3 -I $D ask <agent> --ref REF --text "..."
python3 -I $D apply PLAN.json    # execute an analyze-and-decide plan
python3 -I $D analyze            # send an analysis pass now
python3 -I $D tick               # what the Candybar row runs
```

## Clock

One Candybar row fires `desk.py tick` every 10 minutes from the 33GOD repo
(`.candybars/i19-desk.candybar.toml`). A tick costs no model tokens: it lists each roster board,
re-reads tickets only when something moved (or hourly), republishes the page when its content changed,
and sends `33god-pm` an analysis pass only when the boards changed and the last pass is over an hour
old. PMs also run `desk.py refresh` after their own updates, so the page follows them within seconds.
It replaced the earlier `33god-value-evidence-crank`, which is paused.
