# System outcomes

| Need | Owner / route |
|---|---|
| Daily operator-recognized accomplishments, query or record | Platform outcome workflow, `33god-platform/outcomes/README.md` |
| Event transport, retained history | Bloodbank / Candystore |
| Independent verified outcome linkage, evaluation and gating | I-20 Agent Lake / I-19, not this workflow |
| Incidents or pushback | Their independent record owners |

Resolve the platform source checkout from `skillex vendor show 33god-platform --json` at `data.checkout.root`, then run `python3 <checkout.root>/33god-platform/outcomes/outcomes.py --help`. Follow the README for input shape, exact commands, privacy and pagination caveats. Do not put private source prompts in public Git or public reports. A recognition is an operator value judgment, not evidence that a ticket succeeded or an I-20 evaluation.

## Accomplishments command procedure

For the canonical `accomplishments` entrypoint, resolve and read `33god-platform/outcomes/README.md` from that source checkout, then use the existing CLI. No input means `list --date today --timezone America/New_York`, across affected projects. A supplied date (`today` or `YYYY-MM-DD`) and optional `project <registered-id>` filter select the same list; project filtering is not ownership or a fixed command binding. Validate date/project option values, reject ambiguous input, and pass subprocess arguments as an argument vector, not an interpolated shell string. `show <event-uuid>` uses the existing show operation.

Only an explicit request to record or correct an accomplishment enters the existing record workflow. Do not infer recognition, fabricate source prompts, or publish events just because a list query found nothing. Preserve private source evidence, audience review, stable IDs, dry-run and exact-event readback as documented by the owning workflow. A normal query has no publication side effect.

Return the real query result with recognition date/timezone, deduplicated outcomes, conflicts and coverage caveats. A failure, cap or uncertainty must not become a definitive empty/complete claim. Do not paste full private evidence or raw internal JSON into a public summary.
