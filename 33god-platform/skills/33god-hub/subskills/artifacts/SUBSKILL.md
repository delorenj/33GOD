---
name: artifacts
description: The artifact system as a whole (I-21) - who owns the service, clients, gallery, list, checks and storage policies, which direct writers are allowed, and where a change goes. Use when changing, tracing or adding anything that stores, lists or displays artifacts across repos, when a script wants to write object storage directly, or when the gallery and the daily report disagree. To publish something, use the `artifacts` skill instead.
---

# The artifact system

The map lives in one repo: `~/code/33GOD/artifacts` (`delorenj/artifacts`, board ARTIF). It holds no service code.

| Question | Read |
|---|---|
| Who owns this part, and whose board does the ticket go on? | `artifacts/README.md` |
| Which message or id does this part rely on? | `artifacts/docs/contracts.md` |
| May this script write storage directly? | `artifacts/docs/exceptions.md`. Not listed means no |
| Does the whole system work? | `artifacts/docs/acceptance.md` |
| What is open, and in which order? | `_bmad-output/planning-artifacts/artifacts-hub/PLAN.md`, and I-21 in `initiatives.md` |

To publish something, load the `artifacts` skill. To operate or trace the service, load `artifact-service`.

## Rules

- **One door.** Everything goes through `publish.py`. A new direct writer needs a row in `exceptions.md` with an
  owner and a reason, in the same change.
- **One list.** Candystore will own it. Until then Holocene's storage listing stands in. Do not build another.
- **Key on `artifact_id`, never on the name.** Private and shared artifacts have no link in their events. That is
  correct, not an error.
- **Leave the artifact services alone while the I-16 seven-day check runs.** A miss restarts it.
- **Fix a part in its owner's repo.** ARTIF tickets are for the map, the exceptions and checks that span owners.
