# Analyze and decide: what happens next

The coordinator (`33god-pm`, Grolf) runs this pass on a cheap model. The desk sends it when the boards
changed and the last pass is over an hour old, or on demand with `desk.py analyze`. The prompt carries
the brief; do not re-read the boards.

## Budget

At most 4 tool calls: write the plan file, run `desk.py apply <plan>`, end with its output. No skills,
no board reads, no other files.

## Decide, in this order

1. **Critical path first.** Name the one gate everything waits on (today 33GOD-203, the Krebs authority store; 33GOD-195 was settled
   2026-12-23 as krebs-i19-authority/3). If its owner has not answered, the first action is an ask to
   that owner with the exact terms the dependants named.
2. **Unanswered contracts.** For each open gate ticket, ask the owner who has not posted an answer or
   counterproposal. One ask per owner per pass, naming the ticket and the specific question.
   An answer that only names a private checkpoint, Hermes memory or packet is unanswered: ask its owner to
   commit the terms as a file in their repo and link the commit URL on the ticket.
3. **Momentum.** A workstream whose open work sits only in Backlog with no hold label and no seam
   dependency: promote its next ticket to Todo so Krebs dispatches it (`promote`). Never promote an
   epic, a held ticket or one that waits on an open contract.
4. **Unplanned or silent owners.** An owner with no epics doc or no status after its kickoff gets one ask
   to finish planning.
5. **Unblock.** When a contract ticket closed, ask each dependant to drop its `lifecycle:blocked` hold
   and move the work to Todo.
6. **Needs Jarad.** Only operator-only facts, spending, credentials and logins. The list you write replaces the old one, so carry forward what is still open. Never a
   review, sign-off, playtest or approval: Jarad approved the build, and his checks count as passed.

Do nothing that adds an evidence loop, a review handback or a re-approval. If nothing needs doing,
write a plan with an empty `actions` list.

## Plan file

```json
{
  "pass_id": "<the pass id from the prompt>",
  "summary": "One or two sentences: where I-19 stands and the single most important next move.",
  "decisions": [
    {"workstream": "root", "status": "blocked", "why": "33GOD-195 unanswered; pilot, candystore and holocene wait on it"}
  ],
  "actions": [
    {"kind": "ask", "agent": "33god-pm", "ref": "33GOD-195", "text": "Post the Krebs cut, binding and fencing answer on 33GOD-195 ..."},
    {"kind": "promote", "ref": "PJAN-257", "reason": "local work, no seam dependency"},
    {"kind": "comment", "ref": "33GOD-193", "text": "Desk pass: ..."},
    {"kind": "needs_jarad", "text": "<an operator-only fact, a spend or a credential only Jarad holds>"}
  ]
}
```

- `kind`: `ask` (agent, text, optional ref), `promote` (ref, reason), `comment` (ref, text),
  `needs_jarad` (text).
- `agent` must be a roster PM or the coordinator. `ref` must be a ticket in the brief.
- Caps per pass: 6 asks, 5 promotes, 3 comments, 20 actions in all. Extra actions are skipped.

## What apply does

It rejects a plan for a pass that is not the active one, or whose snapshot changed since the brief
(the boards moved; the next pass decides again). It reserves the pass before any effect, so a pass is
never applied twice. It re-reads every ticket before touching it and skips held or changed ones. Asks
are deduplicated for 12 hours and skipped when the PM already has a turn open. It records the pass in
`decisions.jsonl` and republishes the dashboard.
