# Refresh: the dashboard

The dashboard is one HTML page on MinIO, republished in place whenever the desk learns something new.
It is a projection of the boards. Nothing is entered on it.

## When it updates

- **A PM reports.** Every desk prompt ends with the callback, whose last step is
  `python3 -I /home/delorenj/code/33GOD/.agents/skills/i19-desk/scripts/desk.py refresh`. The page
  follows a PM's update within seconds of its turn.
- **The clock.** The `i19-desk` Candybar runs `desk.py tick` every 10 minutes. It lists every roster
  board (cheap), re-reads tickets when a listing changed or the last full read is an hour old, and
  republishes only when the rendered content changed.
- **By hand.** `desk.py refresh` (add `--force` to republish an unchanged page, `--no-publish` to
  render locally only, into `~/.local/state/i19-desk/site/index.html`).

## What the page shows

1. Header: the roots (33GOD-193, 33GOD-194) and a tally of workstreams by phase.
2. Needs Jarad: only operator-only items (the AAI board move, spending, credentials, logins).
3. Gates: each cross-owner contract ticket, its state and owner. These are the seams everything waits on.
4. The latest decision pass: its summary, decisions and the actions the desk took.
5. One card per workstream: phase, current task, next task, what the PM last said, contract, held
   tickets, epics doc and its last commit, last board update, flags, and its ticket table.
6. Desk dispatches with their gateway receipts.
7. Read errors, if a board or ticket could not be read.

Phase is derived (see [status.md](status.md)): `unplanned`, `moving`, `blocked`, `parked`, `done`.

## The link

`desk.py url` prints it. The location is fixed: `projects/33god/2026-12-21/i19-desk/index.html` with
the date pinned in `roster.json`, so the same URL is replaced in place on every publish. A publish
receipt of `pending` is not verified; the desk records it as pending and checks the served bytes on
the next refresh before it calls the page current.
