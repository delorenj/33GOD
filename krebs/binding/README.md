# Native binding candidate (r3)

`index.mjs` exports `bind`, `binding`, and `observeTurn`. CLI routes accept JSON on stdin. The authority store, principal checks, operation replay and outbox are shared with lineage. `observe-turn` currently accepts caller-supplied `evidence.certified: true`; this is a provisional adapter contract, not proof that ASM supplies certified identity or order. Do not use it for production attribution until the ASM evidence boundary is integrated and independently reviewed.

`intake.mjs` accepts an injected provider adapter. `createOrGet` must use Pilot's durable keyed parentless create. `recoverCreate` and `recoverParent` must reconcile the same operation, not infer a receipt from the current issue state. No provider implementation is supplied. Concurrent invocation and crash recovery have not been fully proven; this is not a production-ready intake workflow. It does not bind the created issue to a native session.

The Bloodbank binding schema is not present in the inspected local source. The outbox record follows r3 fields but has not been validated against that schema. No real publish was attempted.
