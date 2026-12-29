# Deferred work

### DW-3: Conversation-signal retention and downstream source-validity lifecycle

origin: Shared Jev conversation watcher, 2026-12-29
location: 33god-platform/conversation-signals/runtime.py and README.md
severity: medium
reason: The live private ledger has an explicit 2,000,000-source safety cap, not rolling archive/eviction. Conflicts/failures grow until operator-managed retention exists. Intake pressure remains visible and broker-retained delayed retries are unlimited but bounded by broker retention. Already published detections are immutable snapshots; later conflicts invalidate private state and suppress unsent outputs, but no correction/withdrawal event exists. Before adding automatic PM/Hindsight action consumers, design source-validity reconciliation and evidence-preserving compaction through the owning platform/Bloodbank contracts. Do not erase unfinished inputs or pretend the current cap is a rolling bounded cache.
status: open

### DW-4: Verify a natural positive conversation signal in Candystore

origin: Shared Jev watcher activation, 2026-12-29
location: 33god-platform/conversation-signals and Candystore bloodbank.conversation.signal.detected read model
severity: low
reason: Real online pairs were consumed/classified and a source-linked no-match plus automation exclusion were verified against Candystore raw source IDs. Positive output passed isolated NATS with real Jev and the canonical Bloodbank schema; the initial production review had zero detections. A natural positive production signal has not yet occurred, so its exact Candystore readback and meaningful operator review remain unverified. On the next legitimate positive, read back its exact signal ID and source/config fingerprints without inserting fake turns or manufacturing a human judgment. This is not an operator approval gate or a new polling schedule.
status: open

### DW-1: Complete native canonical-command verification across client boundaries

origin: Canonical command runtime rollout, 2026-12-28
location: 33god-platform/agent-cli/VERIFICATION.md and native client configuration/authentication
severity: medium
reason: OpenCode successfully invokes accomplishments with empty and date/project input, and command-create inspects the canonical record. Codex invokes the explicit plugin skill and reaches the correct query but its read-only sandbox blocks Candystore network access; do not bypass the refusal. Claude rejects the selected model route and the auto-route probe. Kimi installs/reloads/registers the command but rejects its stored token and requires operator login. Agy discovers the private wrapper but headless tool permission is denied; Gemini rejects an existing editor setting before invocation. Six renderer/install checks and repeated no-op do not prove two unlike runtimes both retrieved data successfully. Resolve each through its existing owner and applicable authority; no blanket credential/permission changes were authorized or made.
status: open

### DW-2: Complete Skillex catalog activation without discarding preserved guidance

origin: Canonical command authoring source reconciliation, 2026-12-28
location: Skillex source hub and catalog vendor provenance; Skillex deferred-work DW-5
severity: medium
reason: Skillex source reconciliation and usage docs are landed, but supported vendor preview still refuses existing digest drift. Source-qualified command-create loads the maintained source and is verified through OpenCode, but this is not automatic installed-hub activation. Preserve the vendor refusal and authored contributions; use an owner-supported reconciliation path rather than hand-copying or edit-discard. Partial Skillex graph output likewise keeps wild classification unavailable rather than guessing. Domain-specific optional binding verification requires a domain-capable PJangler interface.
status: open
