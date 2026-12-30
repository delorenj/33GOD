# Conversation signals

One Jev-backed, multi-label conversation watcher for every content-bearing agent-platform source. Pushback is the first enabled bucket, not a dedicated detector (`belsky-doctrine`). Existing manual Pushback and incident workflows are unchanged.

## Commands

From the platform root:

```sh
python3 33god-platform/conversation-signals/signals.py list
python3 33god-platform/conversation-signals/signals.py validate
python3 33god-platform/conversation-signals/signals.py add /path/to/new-bucket.toml
python3 33god-platform/conversation-signals/signals.py reload
python3 33god-platform/conversation-signals/signals.py status
python3 33god-platform/conversation-signals/signals.py recheck
python3 33god-platform/conversation-signals/signals.py detections --bucket pushback
python3 33god-platform/conversation-signals/signals.py evidence <signal-uuid>
python3 33god-platform/conversation-signals/signals.py review --bucket pushback --output /path/outside/repo
```

`recheck` queues every skipped turn on the Evaluations page, and the running watcher pairs prompts and replies again under the rules it has now (see [Runtime](#runtime)). A turn that comes out different gets a new revision with its real outcome; the others stay as they are.

`evidence` is private terminal output: it includes the frozen excerpt and current local source-validity status. Do not publish it by default. `review` generates an immutable metadata-only HTML/Markdown snapshot and manifest. Publish the returned directory through the artifacts skill. Operator determination, score, scale, scope and rationale are blank until supplied; its form copies a response but neither saves nor transmits it. Existing accepted Pushback assessments still use the manual Pushback workflow, with operator source provenance. A signal is not silently promoted to an accepted decision.

## See every evaluation

Holocene `/evaluations` shows each turn as it is handled: the result of every bucket, or why there is none, the model requests and their tokens, and coverage per agent, project and bucket. Sign in there to read the exact model input and record whether a result was right. The journal, its words and its commands are described in [Evaluations](../evaluations/README.md). `status` includes a `journal` section with cycle counts and unsent revisions. The journal starts when this version first runs; older turns are not added to it.

## Add a bucket

Copy one TOML definition in `buckets/`, change its `id`, `version`, instructions and criteria, and run `add` or edit the existing file then `reload`. The full registry is validated atomically on each pair; a malformed definition stops new processing visibly rather than falling back to old semantics. A completion freezes its configuration, so changes apply to future completions, never silently relabel old inputs. Definitions are data, not handler code. Up to 256 buckets are supported; independent Jev `noul` questions are chunked in groups of 25. When one chunk fails, the answers of the others are kept and only the failed chunk is asked again. One excerpt may match several or none. Dependency and important-fact examples ship disabled. PM notifications and Hindsight writes are deliberately not implemented by classification.

Every bucket has exactly `id`, `version`, `enabled`, `description`, `instructions`, `threshold`, `[criteria]` (`true`/`false`), `[context]` (`require_prior`) and `[eligibility]` (`require_project`). `require_prior` requires a complete eligible causally linked prior turn; it does **not** assert chronological adjacency. No correlation-only joins occur, and time orders events only inside one thread (see [Runtime](#runtime)). A reply with no causal edge is never invented as a prior recommendation. Current prompt/reply alone can still support a candidate, with missing-prior/author-attribution coverage markers.

## Runtime

The event-driven `conversation-signals.service` consumes exact `bloodbank.evt.conversation.turn.started` and `.completed` subjects from `BLOODBANK_EVENTS` using one explicit-ack durable. First creation starts at new messages; restart binds the existing cursor. There is no new clock, historical scan, harness-store reader, gateway restart, or replacement of turn-enricher. Retries are delayed within the durable event consumer, not a recurring agent pass.

Install the unit as a symlink from `~/.config/systemd/user/conversation-signals.service`, run `systemctl --user daemon-reload` and `systemctl --user enable --now conversation-signals.service`. The service executes source on main. Dependencies: Python 3.11+, nats-py, jsonschema and referencing via UV. Environment: `NATS_URL`, `BLOODBANK_STREAM`, `CONVERSATION_SIGNALS_DURABLE`, `CONVERSATION_SIGNALS_DB`, `CONVERSATION_SIGNALS_BUCKETS`, `CONVERSATION_SIGNALS_MAX_SOURCES`, `CANDYSTORE_URL`, `BLOODBANK_HOOKS_DIR`, `JEV_URL`, `JEV_MODEL`, and `JEV_API_KEY_REF` (existing DeLoSecrets reference). Secrets resolve in memory with `op`; no secret file is written. Default Jev front door is `https://jev.delo.sh/typesafe/v1/systemone`, model `jev-latest`.

Private SQLite lives outside Git under `~/.local/state/33god/conversation-signals/state.db`, mode 0600. It retains source conflicts, frozen excerpts/configs, per-bucket results, failures and an outbox. Positive output is committed before publishing; canonical Bloodbank validation runs before publication. `Nats-Msg-Id` plus deterministic source/config/model identities make redelivery reuse frozen results. A remote model response lost between receipt and the local commit can be requested again; exactly-once paid inference is not promised. Broker retention still bounds outage recovery.

The source cap is an explicit safety halt, not an eviction cache. Default live cap is 2,000,000 events; `status` exposes source count and pending/failure reasons. Increase `CONVERSATION_SIGNALS_MAX_SOURCES` only with disk headroom and restart this unit; no unfinished evidence is deleted. Long-term source archiving/compaction is not implemented. Late conflicts invalidate local results and suppress unsent output. Already published immutable facts retain the classification's original source revision; they are not retracted. Action consumers must check source validity before acting. No such automatic action consumer ships here.

A prompt and its reply are joined by thread and turn id. An agent can publish one id more than once: some CLIs restarted their count, and an agent that is woken by a teammate or a hook replies again without a new prompt. Then the order of events in that thread decides. A reply belongs to the prompt directly before it. A reply directly after another reply of the same turn, or one its producer marks `unprompted`, had no prompt: it is excluded as `unprompted_reply` and the first reply keeps its result. While an agent works, its CLI also hands it task notifications and teammates' messages as new prompts, and one reply closes them all. Such a reply is judged against the operator's last prompt since the reply before, with `messages_in_between` among its gaps. When the order leaves doubt, the turn stays `ambiguous_source` and nothing is guessed. A turn that was scored on a prompt that turns out to be the wrong one is invalidated for good.

## Coverage, not an all-fleet guarantee

| Source | Source-level ability; not a live fleet census |
|---|---|
| Claude Code | Prompt and reply are promoted; missing/truncated content remains a gap. |
| Codex | Prompt/reply when supplied by native payload. |
| OpenCode | Canonical events only; publisher fallback sometimes omits reply text. |
| Gemini / Kimi | Native maps exist; completeness depends on native payload fields, not verified fleet-wide. |
| Copilot | Prompt may exist; completed events currently omit promoted reply: coverage gap. |
| Hermes | Hook/gateway paths differ; model-call prompt is not proof of human authorship. Known automation/subagents excluded. |
| Antigravity | No supported content-bearing turn pair in current hooks. |

Carrier namespace + exact native thread/turn are required. Carrier actor is not proof of a human author. Known Crank, scheduled and subagent markers, and messages a harness writes itself (task notifications, agent messages), are excluded; remaining author attribution is explicitly unverified. Missing/redacted/oversized/truncated/canceled sources, incomplete starts, invalid JSON, conflicts, lookup failures and model failures are visible in private status. Missing content is never a model no-match. The table above is what the watcher is built for. What was really seen and evaluated is in the coverage counts on the Evaluations page. A bounded detection report is not a denominator for influence or quality, and no contribution score is generated.

## Verification

```sh
uv run --no-project --with nats-py --with jsonschema --with referencing python -m unittest discover -s 33god-platform/conversation-signals/tests -v
```

Broker tests create and remove disposable NATS Docker containers on random ports; they do not use the production broker. Real envelope tests use the source-owned Bloodbank validator via `BLOODBANK_HOOKS_DIR` or the main checkout. Synthetic classifier probes never masquerade as production conversation sources.
