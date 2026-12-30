# Evaluations

A shared journal for automated classifiers, and a private inspector for the person who checks them. Any evaluator can use both (`belsky-doctrine`). [Conversation signals](../conversation-signals/README.md) is the first.

It answers: which turns were evaluated, by which buckets, with what result, at what token use, and exactly what the model read.

| Part | Where | What it holds |
|---|---|---|
| Journal | `journal.py`, inside the evaluator's own SQLite file | Every cycle, model request, frozen bucket definition and outgoing event |
| Events | `bloodbank.evaluation.run.recorded`, `bloodbank.evaluation.assessment.recorded` | Metadata only: no prompt, reply, note or raw error |
| History | Candystore `/evaluations`, `/evaluations/summary`, `/evaluations/<id>` | The newest revision of each cycle, totals, coverage |
| Page | Holocene `/evaluations` | Live log, filters, coverage and the inspector |
| Inspector | `evaluation-inspector.service` | Private evidence and verdicts, over a Unix socket |

## Words

- A **cycle** is one trigger handled by one evaluator. It has one `evaluation_id`, however often it is retried.
- A **revision** is the whole state of a cycle at one moment. The highest revision counts; never add revisions together.
- An **attempt** is one HTTP request to the model. A cycle can have several: one for each chunk of 25 buckets, plus retries.
- A **bucket result** is `matched`, `no_match`, `not_evaluated`, `pending`, `failed` or `disabled`. Only the first two mean the model answered.

| Cycle status | Meaning |
|---|---|
| `waiting` | The start of the turn has not arrived |
| `completed` | Every enabled bucket has an answer |
| `partial`, `failed` | Some or all buckets have no answer; `retrying` says whether it will try again |
| `excluded` | Skipped on purpose: an automated prompt, or a reply the agent gave without a new one |
| `gap` | The text was missing, cut short, too long or ambiguous |
| `rejected` | The event could not be read |
| `invalidated` | A conflicting copy of a source arrived after the answer. The answer is kept |

Missing token counts, cost and latency stay null. Null is never zero, and no price is worked out from tokens. An attempt with outcome `unknown` was sent, but the evaluator stopped before the answer arrived; it may have been charged.

During a long outage a revision is recorded at attempt 1, 2, 4, 8 and so on, not for each retry. The latest 64 attempts travel in the event; the totals count all of them.

## Look at it

```sh
candystore evaluations list --status gap
candystore evaluations summary
candystore evaluations show <evaluation-id>
S=$XDG_RUNTIME_DIR/33god-evaluations/inspector.sock
curl --unix-socket $S http://x/health
curl --unix-socket $S http://x/evaluations/<evaluation-id>   # private: prompts and replies
```

## Inspector

| Request | Answer |
|---|---|
| `GET /health` | Whether each evaluator's ledger can be read |
| `GET /evaluators` | Triggers, buckets and supported agents, as configured now |
| `GET /evaluations/<id>` | `model_inputs` (the exact requests), `definitions` (as frozen for that cycle), `sources` (the stored events, each `available`, `truncated` or `missing`, and `conflicted` or not), revisions, verdicts |
| `POST /evaluations/<id>/assessments` | Stores one verdict and publishes it without its note |

A verdict has exactly `assessment_id`, `revision`, `bucket_id` (null for the whole cycle), `verdict` (`valid`, `invalid`, `uncertain`), `rationale` and `supersedes`. Sending the same one again returns the stored one; the same ID with other contents is a 409. A verdict is saved before it is published, so a bus outage delays it and does not lose it. Verdicts never change a result, a threshold or a bucket.

The socket is mode 0600 in a 0700 directory. The ledger is opened read-only. Verdicts and their notes live in `~/.local/state/33god/evaluations/assessments.db`. Holocene relays the socket only to the signed-in operator.

Install: link `evaluation-inspector.service` into `~/.config/systemd/user/`, then `systemctl --user daemon-reload` and `systemctl --user enable --now evaluation-inspector.service`.

## Add an evaluator

1. Create `Journal(db, "<evaluator-id>", "<version>")` on the evaluator's own SQLite connection.
2. Call `admit` when a trigger arrives, `begin` before each model request and `finish` after it, `result` for each answer, and `settle` at the end. Use `reject` for an event that cannot be read. Wrap changes in `with db:`, so they commit with the evaluator's own rows.
3. Call `drain(publish)` to send what is queued. Call it before acknowledging the trigger.
4. Add the evaluator to `evaluators.toml`. The page, Candystore and the inspector then show it with no further change.

The inspector shows `sources` when the ledger has `sources(id, body)` and `conflicts(id, body)` tables; otherwise that list is empty.

## Test

```sh
uv run --no-project --with nats-py --with jsonschema --with referencing python -m unittest discover -s 33god-platform/evaluations/tests
```
