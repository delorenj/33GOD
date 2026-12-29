# One crank fire: the gate, the crank agent and the ledger

A fire is an **interval driver** (the `interval-driver` skill). A deterministic gate decides,
and the LLM runs only when the pane changed in a way that needs it.

## The chain

1. Candybar runs the binding's row → `crank fire <binding>`, which checks that the agent
   process is the same incarnation and that the project still wants cranking, then pipes
   the policy JSON (project, root, cli, session_id, pid, pid_start, interval, prompt,
   goal, rules) into the engine.
2. `crank-pane --binding NAME --pane-id N [--session S] < policy.json`
   (`~/.local/bin/crank-pane` → `~/code/33GOD/crank/bin/crank-pane` → `crank.engine`). Set
   `CRANK_ENGINE` to swap it out in tests.

## The gate (crank-pane)

| Pane state | Result |
|---|---|
| zellij no longer lists the pane | exit 10 → `crank fire` ends the binding, `pane_closed` |
| working (this session's own ASM row, else the pane's ASM row, else the screen moving) | log only |
| working 2h+ straight, first fire of each new hour | crank agent, class `burn<H>` |
| shell or unknown screen | log only (never type into a shell) |
| waiting, response changed | crank agent, class `poke` |
| waiting, unchanged for 2 or 6 fires | crank agent, class `interrogate<N>` |
| waiting, otherwise unchanged | log only |

ASM state is trusted only when the `asm:sweeper` key is present and the row's process is
alive. `failed`, `starting`, `stale` and `gone` fall back to the screen. `failed` is
**not** waiting.

Exit codes: `0` fired or skipped, `10` pane gone, `2` bad input, `3` crank agent failed.
State: `~/.local/state/crank/<binding>.json` (last class, last crank agent run, current goal). Log:
`~/.local/state/crank/log/<binding>.jsonl`. `pj crank sessions` surfaces both as
`last_class` and `last_officer`.

## The crank agent

One chat completion through the gateway (`crank.agent`), no tools and no Hermes. The brief holds
the goal, the operator's prompt, at most the last 100 lines of the terminal, crank's recent
messages, live ticket states and Jev's label. The reply is one JSON decision: what the agent has
been doing, the goal status, and an action (`send`, `none`, `relay_draft`, `compact`, `attend`, or
one `lookup` of a ticket, more screen or earlier prompts, after which it must decide). The engine
does the typing. The contract is `crank/prompts/crank-agent.md`, the source of truth for what it
may do; the reasons are in [officer-contract.md](officer-contract.md).

## The goal

The operator's own prompt just before the first crank. Once the crank agent judges it met, the run
closes and the next one uses the project's standing goal, first one set: `.project.json`
`crank.goal`, the `.launch.yaml` finish line, `goal` in `crank.toml`, else the next unblocked
tickets on the board. A new operator prompt starts a new run.

## The ledger

Postgres database `crank`: `project_period`, `run`, `invocation`, `flag` (schema in
`crank/src/crank/migrations/`). Each `invocation` holds the time, Jev's label and its streak, the
understanding, the message, tokens, and two Candystore event ids: the crank prompt as received and
the operator prompt the run started from. A fire decides from the pane and its state file only;
failed writes wait in `~/.local/state/crank/spool/` and are replayed by a later fire.

Four labels in a row (`drift_streak`) make the brief ask about drift. Only a "drifted" answer
raises a `drift` flag; asking for the same thing three times running, reworded or not, raises
`repeated_nudge` (`src/crank/drift.py` holds the threshold and how it was measured). Both are published as
`bloodbank.crank.flag.raised`.

## Changing it

- Gate and brief → `crank/src/crank/engine.py`. Wording → `crank/prompts/crank-agent.md`. Policy keys and
  fire preconditions → `crank/src/crank/policy.py` and `sessions.py`.
- The gate reads screens through `bin/zcrank_screen.py` and `bin/zcrank.py` (pane reader library).
- Tests: crank `mise run test`; pjangler `TMPDIR=/tmp node scripts/run-tests.mjs --no-build crank`. They use a
  throwaway redis-server, never the live 6379.
