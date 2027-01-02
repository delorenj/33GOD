# Which ticket a session works on

Every token an agent session spends should land on a ticket. This directory keeps the record that makes it possible:
for each turn of each session, the ticket it belongs to, who said so, and since when. The contract is section 5 of
[authority-contract.md](../_bmad-output/planning-artifacts/i19-lineage-binding/authority-contract.md); 5.5 is the part
callers use.

```
prompt → hook hub ──session-intake──▶ Krebs ──ticket.binding.recorded──▶ Candystore ──▶ cost per ticket
agent  → px bind  ──session-bind────▶   │
                                        └─ one line back to the agent, when there is something to say
```

| File | What it does |
| --- | --- |
| `session.mjs` | The five `session-*` verbs. One decision per turn, in one transaction. What it needs from outside (Plane, the journal, Jev) is read between transactions, never inside one |
| `evidence.mjs` | The readers: refs in a prompt, tickets in Plane, what Krebs sent out, and Jev's closest open ticket. Nothing here writes |
| `index.mjs` | The rows: append-only, one interval of turns each, with compare-and-set on the last revision. `bindIn` is the one writer |
| `resolve.mjs` | Which row wins for a turn. Pure |
| `policy.json` | From which confidence on Jev's answer may bind by itself. `null`: never, it only suggests |
| `intake.mjs` | Journalled ticket creation through an injected provider. Nothing uses it yet |

## How a turn gets its ticket

1. The turn already has one: nothing changes. Naming another ticket later does not move it; `px bind` does, from the
   next prompt on.
2. The same session in a new process goes on with the ticket it had.
3. The operator's own words name exactly one open ticket.
4. Krebs sent this turn out, and its own journal says for which ticket: the launched process carries the command id,
   or the prompt is word for word the one Krebs sent to that agent.
5. The session that started this one has a ticket. If the parent gets one later, the child's turns from then on get it too.
6. Jev names the closest open ticket. Until `policy.json` has a threshold that is a suggestion, kept with its
   confidence so that a threshold can be measured.
7. Otherwise the agent is told once: bind it, ask the operator about a new ticket, or skip. A new ticket needs the
   operator's own prompt asking for one or saying yes; a prompt with a Crank tag anywhere in it never counts.

A session that gets nothing stays unattributed, which is what Candystore then reports. Nothing here creates a ticket,
moves one, or starts work.

## When something is missing

- **Plane or the store is down:** the answer is `unknown`, nothing is written, and the hub sends the same request again.
  The turn is the operation, so a late answer still lands on the right turn and never moves a later one.
- **A prompt never arrived:** its turn is a gap. It stays unattributed and stops nothing.
- **Look at it:** `px bind` inside the session, or
  `echo '{"schema":"krebs.session-show/1","harness":"claude","native_session_id":"…"}' | krebs authority session-show`.

Callers are processes of the same user on the same machine. `certified` in a row's evidence is that caller's word, not a
signature.
