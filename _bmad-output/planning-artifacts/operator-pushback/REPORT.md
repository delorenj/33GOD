# Operator Pushback: a provenance-linked record of human influence

**Recorded:** 2026-12-28. **Disposition:** concept captured, not a deployed event family or scoring implementation.

**Neighbouring level:** record accepted operator corrections to agent recommendations across projects, not just one incident conversation (`belsky-doctrine`). Reuse the source → assessment → decision → report provenance path being developed for incidents. Do not call a pushback an incident, duplicate its runtime, or build a universal workflow engine.

## 1. The idea

An **Operator Pushback** record is triggered when an operator challenges an identifiable agent recommendation, the agent reconsiders it, and adopts a materially better alternative according to an explicit assessment. Preserve the initial recommendation, objection, changed decision, stated reason, and resulting action with provenance back to the original messages.

The operator wants a longitudinal dataset of influence over a project's lifetime. At one extreme, accepting recommendations or delegating every decision represents trivial intervention. At the other, challenging every decision represents maximal intervention. Neither extreme is inherently good or bad. The motivating question is whether an excellent product would have been equally excellent with much less operator involvement; this record alone cannot answer that counterfactual.

This is an **idea-intake and dogfood record**, not authority to build scoring, deploy automatic detectors, or modify another thread's ongoing implementation.

## 2. Original concept prompt

Source: Candystore event `d1c0dfd2-9c3d-5c66-acfb-94ac5e4cb2c2`, `bloodbank.conversation.turn.started`, received `2026-12-28T17:55:45.286Z`.

> Similar to this "Incident report Event with full providence" I have a completely new concept that I want a full report with Providence. We can just record the idea and dog food the solution that I have running in another thread. That will prove the Belski doctrine was invoked and that I can use this system to create more chains of provenance for auditing. Instead of incident reports that are triggered by incident prompt, I would like an Operator Pushback event triggered by a prompt in which I push back on one of your decisions which after you think about it You decide it was an objectively Better plan or decision. The result will be A trove of data. That will track how useful the operator is. Or how much influence the operator has. Over the project's lifetime. For instance, just accepting everything Or delegating all of the decisions to an agent Should result in a 0% or "trivial" contribution score. On the other hand, an operator pushing back on every decision and every recommendation will result in a 100% or "maximal" contribution score. This does not imply good or bad. It's just data and I don't know what the end result will mean yet. For example, what does it mean? If the product is overwhelmingly fantastic. And the operator score is maximal. Would it have been just as fantastic with a trivial contribution score? I don't know, but I have A feeling that this data will be extremely Interesting to dig through.

The event actor identifies the OpenCode **carrier**, not the human author. Human origin is established by the attended request; do not mistake `actor.type=agent_cli` for an agent-authored idea. Native thread `ses_d423d2002ffeLAp9chkRdas4Ba`, turn `msg_2bdcb3dd0001UjVCwavREjvHSF`, correlation `7c291e9f-473d-5f50-b56d-af448093b474`. Native session identity and correlation identity remain distinct.

## 3. What qualifies

1. A specific initial agent decision/recommendation exists.
2. A human pushback prompt refers to that decision, explicitly or through a verified conversation link.
3. An assessment says what changed and why the alternative better satisfies a constraint, removes an error, reduces waste, or fits a stated objective.
4. The agent adopts all or part of the correction, or records that no change was justified.
5. A changed plan and an applied implementation are recorded separately.

The requested positive event is the **accepted improvement** case. Simple agreement, a new unrelated request, repetition without a decision change, or an automatic relay's own suggestion must not be counted as one. Preference corrections and newly supplied requirements are valuable influence but should be labeled as such rather than misrepresented as independently proven technical improvements.

“Objectively better” must not be inferred merely because an agent says “you're right.” Store the assessment's criterion, author and evidence. Distinguish agent-assessed improvement, operator preference/constraint, and independently measured outcome. Only recorded public findings and explicit assessments belong in the report, not private model reasoning.

## 4. First real example: remove the verification backlog

| Stage | Recorded material | Provenance / coverage |
|---|---|---|
| Original recommendation | The agent suggested incident disposition “mitigation applied; resolution unverified” pending sustained stability | Visible inherited conversation. The completed-turn event does not contain the assistant reply; no exact source-event link for this intermediate recommendation was established |
| Operator objection | Resolve applied fixes by default; revisit the minority that recur instead of accumulating hundreds of unverified records | Verified prompt event `6478ac4d-60a5-5939-9c30-0193959cfbd8`, `2026-12-28T17:26:16.465Z` |
| Agent acceptance | “Resolve by default after the fix is applied; reopen when recurrence or contrary evidence shows it didn’t hold.” | Visible inherited assistant response, preserved in the accompanying evidence record; not falsely attributed to a content-bearing completed-turn event |
| Changed decision | Status reflects operational closure; evidence/checks/unknowns remain separately factual; no compulsory operator verification queue | Committed incident plan, policy section |
| Applied planning change | Plan includes resolved-by-default policy and append-only reopening | Platform commit `6d076ca0eebda13c916959983cb5e9377b70fd6c`, `_bmad-output/planning-artifacts/incident-records/PLAN.md` |
| Implementation/outcome | Policy recorded in the plan. Incident runtime activation and long-term effects were not verified in this fork | No deployed detector/scoring or measured product-quality improvement claimed |

### Exact objection

> With there no way for me to verify every single thing I foresee a future of just hundreds of resolution unverified, which is just as useless. Or perhaps more useless. Imagine the opposite. If everything was just resolved, giving you the benefit of the doubt, most will be correct. The ones that are not resolved you will find in the history and then mark unresolved. I think this is a better compromise.

### Explicit assessment

The original recommendation would make the operator's manual verification the implied completion gate, despite the single-operator workflow. The accepted alternative removes that recurring workload while preserving applied-action evidence and a reopening trail when a fix fails. It better fits the stated operating constraint. This is a documented policy/operational improvement assessed against the operator's needs, **not an experiment proving that all default-resolved fixes are correct**.

This example demonstrates a real recommendation → pushback → accepted policy → committed plan chain. It supplies a second semantic use case for reusable provenance (`belsky-doctrine`), but successful reuse by the other thread's new system still needs an actual intake/readback receipt.

## 5. Measure involvement without calling it quality

Keep primitive observations first. Do not collapse all participation into a single “usefulness” percentage.

Proposed versioned metrics, with a fixed project/window and a declared definition of an eligible recommendation:

- **D:** distinct eligible agent decisions/recommendations, whether challenged or not.
- **P:** distinct decisions in D that received operator pushback. Ten objection messages on one decision still count once here.
- **A:** distinct challenged decisions whose adopted revision was assessed as an improvement. Partial adoption carries a separate label, not an arbitrary fractional weight.
- **Intervention rate = 100 × P / D.** None challenged → 0%; every decision challenged → 100%. This matches the operator's trivial/maximal involvement endpoints regardless of whether the objections were accepted.
- **Accepted-influence rate = 100 × A / D.** How often a recorded decision changed through accepted pushback.
- **Pushback adoption rate = 100 × A / P.** How often challenges led to an accepted improvement.

If D or P is zero, report the relevant rate as **not defined**, not zero. If coverage is incomplete, publish counts and a coverage statement; label any rate as observed-cohort only, not lifetime contribution. Silence does not prove approval; explicit delegation, acceptance, rejection and no observed response remain distinct dispositions.

**Selection bias to avoid:** collecting only accepted-pushback events cannot establish D or the rate of rejected objections. Denominator coverage needs the unchallenged decision opportunities and a minimal disposition for non-adopted challenges too, even if only accepted cases receive full reports. This requirement belongs in the future analytics design, not a new detector built during idea intake.

The record unit must be a stable decision ID, not every sentence or tool call. Version segmentation rules, record project/time scope and capture coverage, and preserve deduplication across retries/forks. A single sampled case here is not a 100% project-lifetime score. **No contribution percentage is calculated in this report.**

Observed associations with product success do not identify the effect of human input: project difficulty, model capability and intervention selection can confound them. Later controlled comparisons or other defensible evaluation would be needed for the counterfactual. Keep product outcomes separately sourced so future analyses remain possible without pretending causation is already known.

## 6. Minimal provenance record for future intake

Candidate fields, **not a deployed schema**:

- Record/decision/project identities, event IDs and actual recorded times.
- Original recommendation text and exact source reference or explicit coverage gap.
- Operator objection prompt/text, source event/thread/turn and author-vs-carrier attribution.
- Adoption disposition: accepted / partially accepted / not adopted / not assessed.
- Before and after decision statements, concise explicit assessment, criterion and evidence basis.
- Planning/implementation action references and independently observed outcomes, if any.
- Related incident or other record IDs without turning this into an incident.
- Report revision/publication fact and immutable input/source digests.
- Corrections/supersession links, including later evidence that reverses an earlier assessment.

Use Bloodbank's canonical schema and publisher when the owner defines the new event. Candystore owns querying/projection. The report uses the same versioned artifact path and source-retention conventions as incident records. Skills should route human pushback capture through that owner, not reimplement transport or score the operator ad hoc.

## 7. What is being dogfooded now

The bounded checkout and CLI inspection found only the incident plan, existing `reporting.incident.observed`, generic Candystore queries, and the established repo-decision/artifact publication paths. It did **not verify** a live general provenance intake in the parallel thread. That thread may have newer work elsewhere; absence here is a coverage limit, not a claim that it has done nothing.

This fork will record the actual repo-scoped decision **to capture this idea and preserve the example**, through the existing `bloodbank.repo.decision.recorded` contract, with this concept's source event as causation. Reserved decision event ID: `c5c708fa-6f3d-4557-848b-3449f74fe6e1`; publication and Candystore readback must be confirmed in the delivery receipt, not inferred from the reserved ID. It does not misuse that event as evidence that an Operator Pushback schema or scoring feature exists. A terminal artifact publication receipt will identify its publication event; neither receipt is asserted complete inside this pre-publication snapshot.

The accompanying evidence JSON preserves the source prompt, objection, visible before/after statements, source IDs and coverage gaps. Report and evidence can be ingested into the other thread's supported system once its intake is identified. No other thread's branch, schema, runtime, skill selection or schedule was altered. No new incident, repeated reboot investigation, scoring engine or parallel record service was created.

## 8. Success criteria for the later general-system dogfood

1. Import this concept as an Operator Pushback idea and the closure-policy example as its first accepted-correction case without calling either an operational failure.
2. From the record/report, navigate to the original recommendation where captured, objection event, accepted policy, changed plan and exact publication revision.
3. Preserve the explicit assistant-reply capture gap rather than fabricating an event edge.
4. Query by project, challenged decision, actor/source and adopted disposition using the same provenance infrastructure.
5. Replay/import twice without duplicate cases; retain later reassessment as another fact.
6. Show contribution metrics as unavailable until denominators/coverage exist; never equate influence with quality or causal benefit.

These are handoff criteria, not claims of implementation delivered by this report.
