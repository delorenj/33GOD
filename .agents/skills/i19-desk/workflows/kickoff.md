# Kickoff: owners plan their epics and stories

Use this to start (or restart) owner planning, or to send one PM one bounded ask.

## What a kickoff is

One Bloodbank `bloodbank.agent.invocation.start` command per workstream in `roster.json`, sent to that
workstream's PM. The prompt (template `KICKOFF` in `desk.py`) tells the PM to:

1. run `bmad-create-epics-and-stories` for its own seam in its own repo, writing or reconciling the
   `epics_path` named in the roster (an existing doc is reconciled, never replaced);
2. put the stories on its own board under one I-19 epic, reusing the seed tickets, sized on the
   Fibonacci scale;
3. send local work to Todo (Krebs dispatches it) and park seam-dependent work in Backlog with
   `lifecycle:blocked` plus a blocks-link to the contract ticket it waits on;
4. answer its own open contract ticket in the same turn; the critical path is 33GOD-195;
5. run the desk callback: link to 33GOD-193/194 (or nest under its I-19 epic when the board is in
   another Plane workspace), post one `[i19-desk:status]` line, and run `desk.py refresh`.

The desk never writes another repo's plan. This is the Director Rule.

## Run it

```bash
D=/home/delorenj/code/33GOD/.agents/skills/i19-desk/scripts/desk.py
python3 -I $D kickoff --dry-run              # every owner; prints the first full prompt
python3 -I $D kickoff --owner gateway --dry-run
python3 -I $D kickoff                        # send
```

- The command id is `uuid5(kickoff:<kickoff_rev>:<workstream>)`. Rerunning sends nothing twice. To
  kick everyone off again after the plan changes, bump `kickoff_rev` in `roster.json`.
- A PM with an unresolved desk dispatch, or an open gateway turn from any producer in the last 3 hours,
  is skipped with the reason. Rerun later; nothing was recorded for a skip.
- Receipts: `desk.py refresh` reads each command's execution row from the Hermes gateway journal and
  shows it in the dashboard's dispatch table. `completed` is terminal. `pending`, `started` or no row
  means still running or not yet picked up.

## A single ask

```bash
python3 -I $D ask candystore-pm --ref CANDYS-94 --text "Post your answer to the Krebs binding terms on 33GOD-195."
```

The ask carries the same callback. It is deduplicated by agent, ref and text for 12 hours.

## Changing an owner

Edit `roster.json` only: agent, board, repo (the cwd px needs for that board's workspace), epics path,
seeds, contract. Then `desk.py refresh`. A new owner gets its kickoff with `kickoff --owner <id>`.
