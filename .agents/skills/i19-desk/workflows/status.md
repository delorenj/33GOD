# Status: each PM's current and next task

## How the desk derives it

For each workstream the desk reads every ticket reachable from the roots, the seeds and the gate
tickets (links, sub-issues and parents on roster boards, three hops, at most 250 tickets), keeps the
ones on that workstream's board, and derives:

| Field | Rule |
|---|---|
| Current | The In Progress ticket(s) on the board, most recently updated first. |
| Next | The first Todo ticket with no hold label; else the highest-priority unheld Backlog ticket (then lowest number). Epics are skipped. |
| Reported | The PM's newest `[i19-desk:status]` marker (`current`, `next`, `blocked-on`), shown beside the derived fields. When the two disagree, both show: the board says what Krebs will do, the marker says what the PM intends. |
| Contract | The workstream's contract ticket and its state. |
| Phase | `unplanned` with no epics doc and no epic ticket; `done` when every I-19 ticket is closed; `moving` when something is In Progress or unheld Todo; `blocked` when every open story is held; `parked` when work sits only in Backlog (Krebs has nothing to dispatch). |
| Last update | The latest non-desk comment on its tickets. Over 24 hours old raises a flag. |

Hold labels: `lifecycle:blocked`, `lifecycle:needs-input`, `agent:failed`, `lifecycle:human`. The desk
never moves or comments on a held ticket, and never touches `agent:working`.

## The status marker (what PMs post)

One comment, on the PM's I-19 epic or the ticket the ask named:

```
[i19-desk:status] current: PX-54 pilot contract answer; next: PX-55 lineage write path; blocked-on: 33GOD-195
```

Fields are `current:`, `next:`, `blocked-on:` separated by `;`. `blocked-on: none` is fine. The newest
marker per workstream wins. A PM that never posts one still gets a derived status from its board.

## Reading it

- Fastest: the dashboard (`desk.py url`).
- In a terminal or for an agent: `desk.py brief` prints the same state compactly from the last snapshot.
- Fresh: `desk.py refresh --no-publish` first.

Boards are the record. If the brief and a board disagree, the board is right and the next refresh
fixes the brief.
