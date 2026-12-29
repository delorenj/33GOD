# Crank state: crank.lua, Redis and the prompt segment

*Live* crank state lives in Redis (127.0.0.1:6379, AOF on since 2026-11-18). *History* (periods,
goals, fires, flags) lives in Postgres; see [fire-and-officer.md](fire-and-officer.md). **One writer** holds
it: `crank.lua`, a Redis Functions library named `crank`. The `crank` command sends it signals;
the prompt, the watchdog and Wingman ask it questions. None of them writes a key.

## The arbiter

- Source: `~/code/33GOD/crank/bin/crank.lua`. It is loaded through
  `statekit.Library` (`bloodbank/services/agent-hooks/core/statekit.py`) by
  `crank_arbiter.py`. The library carries a `crank_version` function; every attach, fire and
  end compares it and reloads the library when it differs, so an edit goes live by itself.
- statekit is the shared kit for 33GOD Redis state machines: a single Lua writer, a resolved
  hash per subject, a capped transition stream, one pubsub channel, a TTL and a heartbeat.
  ASM is consumer 1 and crank is consumer 2. Reuse it for the next state machine instead of
  copying either.
- pjangler's tests vendor `crank.lua` and `statekit_prelude.lua`. A drift test fails when the
  copies diverge, so refresh the vendored copies whenever you change the originals.

| Function | Kind | Does |
|---|---|---|
| `crank_attach`, `crank_fire`, `crank_end` | write | binding hash `crank:b:<binding>` + pane pointer `crank:idx:pane:<session>:terminal_<N>` |
| `crank_get` | read-only | follow a pane pointer to its binding. An expired hash under a live pointer returns `{binding, pane, expired:"1"}` |

## Keys and channels

| Key | Holds |
|---|---|
| `crank:b:<binding>` | cli, session_id, pid, pid_start, project, root, zellij_session, pane, interval, schedule, candybar_id, next_due, on, since, last_fire, fires, last_class, last_officer(_ms), reclocked_ms |
| `crank:idx:pane:<session>:terminal_<N>` | pane → binding pointer |
| `crank:idx:bindings` | every `crank:b` key |
| `crank:t:<session>:<pane>`, `crank:t` | transition streams (capped) |
| `crank:transitions` | pubsub channel, one JSON per edge |

Only edges escape: a signal that changes nothing writes no transition.

## The prompt and status-line segment

`pjangler-prompt` (`pjangler/src/prompt-pipeline.ts`, `readPaneCrank`) asks `FCALL_RO crank_get`
for its pane over one RESP connection with a 150ms budget. It is shared by the starship prompt
and the Claude Code status line.

1. Bound pane: `⚡ crank ↑<uptime> ↻<interval> ⏳<countdown>`, with the countdown read from the
   binding's own cron. `⚠ crank stalled <age>` appears when no fire has come for
   max(15m, 2×interval + 5m), or when the hash expired under a live pointer.
2. Unbound pane, no pane, or Redis down or slow → no segment. It is never shown as OFF.

After editing the prompt: `npm run build`, then copy `dist/prompt*.js*` into
`~/.local/lib/node_modules/@delorenj/pjangler/dist/`, or reinstall.

## Tests

- pjangler: `TMPDIR=/tmp node scripts/run-tests.mjs --no-build crank prompt`
- crank: `mise run test` (each file in its own process)
- agent-hooks: `tests/test_statekit.py`

All of them start a throwaway redis-server on a port the kernel picks. Never the live 6379.
