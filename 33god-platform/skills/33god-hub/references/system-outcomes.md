# System outcomes

| Need | Owner / route |
|---|---|
| Daily operator-recognized accomplishments, query or record | Platform outcome workflow, `33god-platform/outcomes/README.md` |
| Event transport, retained history | Bloodbank / Candystore |
| Independent verified outcome linkage, evaluation and gating | I-20 Agent Lake / I-19, not this workflow |
| Incidents or pushback | Their independent record owners |

Resolve the platform source checkout from `skillex vendor show 33god-platform --json` at `data.checkout.root`, then run `python3 <checkout.root>/33god-platform/outcomes/outcomes.py --help`. Follow the README for input shape, exact commands, privacy and pagination caveats. Do not put private source prompts in public Git or public reports. A recognition is an operator value judgment, not evidence that a ticket succeeded or an I-20 evaluation.

## Add-accomplishment authoring procedure

The canonical `/add-accomplishment <context>` command is **agentic research and artifact authoring**, not a list/query shortcut. Resolve the source checkout, then read and follow `33god-platform/outcomes/add-accomplishment.md`. Research the initiating prompt, discussion, decisions and delivery evidence; synthesize an audience-safe accomplishment artifact linked to the existing recognition contract. Empty or unclear context asks what should be recognized; it never defaults to today's list. Keep exact private sources in the private archive, not the report or fanout event. A successful result includes the delivered artifact, exact recognition readback and verified publication receipt; a draft or pending stage is labeled incomplete.

Listing, filtering and showing records remain deterministic CLI operations documented in `33god-platform/outcomes/README.md`; they can support research/deduplication but do not count as creating an accomplishment. `command-create` remains the separate agentic command-authoring workflow. No new direct-execution command layer is implied.
