---
title: 'Operator Pushback companion: source-linked decision adoption'
created: '2026-12-28'
status: 'done'
route: 'oneshot'
baseline_commit: '9b8697e7b7d032f76b4f08f544c4e40a25968614'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Implement the supplied Operator Pushback handoff as a companion to incident provenance. Record and query identifiable recommendation → operator objection → assessment → adopted decision → action/report, without treating the record as an incident. Dogfood the closure-policy correction. Keep influence distinct from quality; never fabricate a lifetime contribution percentage without decision-denominator coverage. Preserve missing intermediate assistant event IDs as explicit gaps.

</frozen-after-approval>

## Implementation Notes

Parent delivery: live accepted case `467c54a6-937b-4576-a3b4-b3e113a4125d`, assessment event `7a843e9b-0272-450d-a3ea-349187c8edd2`, source objection exact prompt verified, concept/intake source refs preserved. Source improvement report renderer version frozen and Markdown/HTML/manifest publication bytes verified. Report publication `9868a37a-5f57-55ff-85a8-210c5ee1ba6a`; independent report-link event `e79ce68e-666c-56a4-8126-c046c36fbfaa` durably read back. Retry returns already_recorded and show with report-links yields one link. Eleven tests passed. Hub source and active Skillex catalog include the route; no automatic detector or project-lifetime score claimed. `before/after` remains provided-conversation evidence, not a fabricated assistant completion event.

- Source handoff: infra/session-97fde656-c2a5-44e2-8be2-9c763a0a8527.md; existing concept/evidence platform commit dd39166d33ebcd26dacae75000450b8060b73cb2.
- Implement a bounded platform authoring/query/HTML+MD report workflow under 33god-platform/pushback/, tests and source hub route. Use existing bloodbank.repo.decision.recorded for the actual decision to adopt a correction, not an invented incident fact or quality proof. No new persistent service, transport implementation, scheduler or shared provenance schema. Supported CLI shells owner publisher and reads Candystore.
- Use stable case_id/decision_id plus event_id per immutable assessment; explicit supersedes for later reassessment. Exact available source snapshots stay in committed/source evidence or private artifact refs, with hashes and coverage gaps. Free-text on bus/public report requires author review; no hidden reasoning.
- Source references explicitly identify event/git/provided-conversation provenance. Source event identities are verified before real import; no invented event for inherited assistant text. Record issuer actor is service; operator authorship is linked objection evidence not inferred from carrier.
- Lifecycle/assessment fields: accepted, partially_accepted, not_adopted, not_assessed, with criterion/assessor and before/after/objection text snapshots or refs. No automatic detector/scoring service in this slice; capture/query/report is the supported workflow for agents. Metrics return unavailable without complete eligible-decision cohort and challenged/accepted counts.
- Reuse incident snapshot rendering/transport helpers if suitable once available, through small pure functions rather than general workflow engine. Preserve separate outcomes and incident meanings and routes. Coordinate source hub merge with incident worker; companion edits only its own subtree until merging.
- Verify duplicate/reassessment handling, missing links, filter/query coverage, HTML escaping, report manifest reproducibility, undefined denominators and no false quality claims. Parent owns integration, main landing and authorized live import/publication; companion worker does not publish.

## Implementation evidence and remaining review

- `33god-platform/pushback/pushback.py` implements owner `bb emit` dry-run/apply and exact Candystore raw readback, bounded query and conflict-aware supersession, plus deterministic local manifest/Markdown/HTML rendering. It imports existing outcomes' Candystore and JSON primitives rather than copying their transport or query code.
- `closure-policy.seed.json` preserves the committed example and its missing assistant-event links; event source identity, type and exact objection prompt were verified read-only. The source evidence Git object and SHA-256 were verified. No bus event or report was published.
- Nine stdlib unit tests pass, including owner `bb emit --check`, retry, source mismatch, reassessment/fork, pagination, filters, output escaping and immutable manifest reproducibility. Live empty list query succeeded; no apply/readback is claimed.
- Independent review remains with the parent: explicit delegation forbids further subagents. Status remains in-review rather than claiming that review passed. Multiwriter exactly-once, report publication, live apply/projection and full decision-cohort analytics remain unproven or out of scope.
