# Native binding authority (r3)

`submit` is exported from `submit.mjs` and available as `krebs authority submit --json`, with JSON on stdin. `index.mjs` exports `bind`, `binding`, and `observeTurn`. The authority store, principal checks, operation replay and outbox are shared with lineage. This is a **local OS-process trust boundary**: callers must be trusted adapters of the owning harness/ASM facts, not arbitrary untrusted clients. `certified: true` is the adapter's assertion, not a cryptographic proof or evidence that ASM integration is deployed. No hooks, gateway ledger, or provider is implemented here.

## Submit facts

Every prompt submission has `principal`, `workspace_key`, authority-store `incarnation`, `binding_key` (`<harness>:<native_session_id>:<pid>:<start>`), stable `prompt_id`, positive ordered `turn_seq`, and `evidence` containing nonempty `source`, `ref`, `observed_at`, `actor_member_uuid`, and `certified: true`. The adapter must obtain the session/process identity and ordered prompt event from the native owner; cwd is never identity. An enrolled principal must match the evidence actor. Gaps, conflicting facts and unsupported identity/order return an `open` warning without a binding transition. The normal initial `candidates` object may contain `explicit`, `dispatch`, `claim`, and `match`, each `{ticket_key, evidence}`. Dispatch and claim require `verified: true` and `held: true`; precedence is explicit, held verified dispatch, held verified claim, then match. Ordinary later prompts record their turn but do not rebind on mention. `kind: "resume"`, `"compaction"`, or `"closed"` is read-only on the supplied binding key and returns its current binding; it does not certify continuity to a different process incarnation.

For late first-turn evidence, resubmit the **original** `prompt_id`, `turn_seq: 1` and unchanged original prompt `evidence`, set `kind: "late_first_turn"` and `late_evidence_id` to the distinct new evidence ref, and supply the selected candidate with its own `evidence` whose `ref` equals `late_evidence_id` and `certified` is true. This appends only `[1,2)`; pinned revisions and later turns stay unchanged. Replaying identical input uses the exact prepared request; changing the payload under the same late evidence identity conflicts. The adapter must only certify evidence actually identifying the first turn; this API does not discover it.

## Verified children and existing requests

A prompt submit may include `children`, an array of trusted, verified native spawn facts:

```json
{
  "edge_id": "stable-native-spawn-event-id",
  "binding_key": "claude:child-session:1234:process-start",
  "from_turn": 1,
  "to_turn": 4,
  "parent_turn": 1,
  "parent_binding_rev": 1,
  "evidence": {
    "source": "harness.spawn",
    "ref": "spawn-event-ref",
    "observed_at": "2026-12-23T12:00:00Z",
    "actor_member_uuid": "enrolled-agent-member",
    "certified": true,
    "verified_parent_edge": true
  },
  "requests": [{"request_id": "existing-request-id", "turn_seq": 2}]
}
```

The enclosing submission's `binding_key` is the parent. The owner adapter must certify the exact finite half-open child interval, the parent-to-child edge and pinned parent turn/revision, and only include existing request identities known to be in that interval. The authority checks the pinned parent turn exists, resolves it at the pinned revision in the same workspace, and appends an inherited child assertion only over that interval. Independent child explicit assertions retain higher priority. Results include each edge's outcome and supplied `requests`; this is metadata, not a request-ledger mutation or an attribution claim that supersedes request-level evidence. Child prompt turns must still be independently observed before binding reads can resolve them. A malformed or unverified edge returns its own open result and makes no child transition; successful siblings may already be committed. Reuse the same edge id with exactly the same payload for retry.

## Provider intake and events

`intake.mjs` accepts an injected provider adapter. `createOrGet` must use Pilot's durable keyed parentless create; `recoverCreate` and `recoverParent` reconcile the same operation, not an inferred receipt from issue state. No provider implementation is supplied. Disposable SQLite tests exercise separate-process in-flight contention, killed owners after accepted create and parent operations, recovery against the same fake-provider journal, replay after head advance, and fencing of a superseded worker. They do not prove a real Pilot provider implementation.

The outbox record follows r3 fields; no live Bloodbank publication or schema validation was attempted.
