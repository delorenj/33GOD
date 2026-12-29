# Configurable conversation signals

Owner: `33god-platform/conversation-signals/` in the platform root. Bloodbank owns the new `bloodbank.conversation.signal.detected` contract; Candystore is the public event read model. This is one event-driven Jev multi-label watcher, not a per-bucket detector or a replacement for manual Pushback, incidents or turn-enricher.

## Operator paths

From `~/code/33GOD`:

```sh
python3 33god-platform/conversation-signals/signals.py list
python3 33god-platform/conversation-signals/signals.py add /path/to/new-bucket.toml
python3 33god-platform/conversation-signals/signals.py reload
python3 33god-platform/conversation-signals/signals.py status
python3 33god-platform/conversation-signals/signals.py detections --bucket pushback
python3 33god-platform/conversation-signals/signals.py evidence <signal-uuid>
python3 33god-platform/conversation-signals/signals.py review --bucket pushback --output /path/outside/repo
```

Read the owner's README before changing definitions or recovery state. Full TOML definitions are validated/fingerprinted. Each completion freezes its taxonomy; new or changed buckets affect future completions, not silent historical relabeling. Pushback starts enabled; dependency and important-fact examples are disabled. Independent `noul` probabilities permit several or no matches. Bucket config never names executable handlers.

`status` exposes missing content, incomplete source pairs, classifier failures, conflicts and pending output. `evidence` prints private frozen excerpt plus current local source status: never publish that output by default. `review` renders a sanitized immutable HTML/Markdown snapshot with exact opaque source IDs, not source text. Publish through `artifacts`; its copy-back form does not save or submit. Operator determination, score, scale, scope and rationale remain empty until explicitly supplied. Existing accepted cases/assessments still use [Operator Pushback](operator-pushback.md). A candidate signal does not itself establish adoption, accuracy, an incident or an operator decision.

## Boundaries

- `conversation-signals.service` is a host event consumer; there is no new timer or recurring model sweep. First registration is future-only; restart binds its cursor.
- Exact namespace + thread + turn joins; no timestamp/correlation-only attribution or harness-private-store scraping. Optional prior context requires an eligible causal source pair and is labeled causal, not guaranteed adjacent.
- Carrier `agent_cli` does not prove a human author. Known Crank, subagent and scheduled markers are excluded; remaining uncertainty is recorded.
- Claude, Codex, OpenCode, Gemini, Kimi and Hermes have content-dependent source paths. Copilot lacks promoted reply, Antigravity lacks supported turn pairs. This is not a claim that every fleet session is fully captured. Missing/truncated/oversized content is a gap, not no-match.
- No PM dispatch, Hindsight retention, automatic acceptance, score or influence percentage. Downstream actions require their own explicit integration/policy and source-validity check.
- Source conflicts found later remain visible in private state; unsent output is suppressed. Published immutable detections describe the originally frozen source revision, not a perpetual source-validity guarantee.
- The private ledger is capped, not a rolling archive. Capacity is a visible intake halt with broker-retained retry, not eviction. Inspect disk and the README before increasing its cap; long-term compaction is not shipped.
