# Technology reality review — I-19 / I-20

**Verdict: conditional / not yet ready to finalize the shared contract.** No new runtime technology or version is selected, so a web-version pin is not applicable. The draft generally labels proposed interfaces honestly and preserves parallel I-19/I-20 execution; the issues below are technical proof and contract-definition gates, not renewed permission or a blanket block on independent work.

**Scope and candidate:** reviewed `ARCHITECTURE-SPINE.md` as of requested commit `3158378`; root HEAD is `5bf3bfe`, and `git diff 3158378 -- <spine>` was empty. Source spot-checks are of the current local checkout, not proof of deployment: Pilot `5ef3a18`, Candystore `5e1e7a1`, Bloodbank `c27dc63`, client-portal `824ee37c`; Krebs is a root-checkout directory at `5bf3bfe`, not an independent checkout. No services, raw event history, vendor/model calls, tests or workspace migrations were run. CodeGraph status failed on an existing merge-conflict marker in its CLI; lexical source reads were used instead.

## Findings

### High — AD-8's raw-history wording needs a byte-level boundary

`candystore/migrations/001_events.sql:18-22` stores `raw` as JSONB, and `candystore/candystore/db.py:353-398` serializes the parsed envelope through `Json(envelope)`. This preserves a structured envelope, not original wire bytes, whitespace, key order, duplicate JSON keys, or necessarily the original value if sanitization occurred. `db.py:406-442` describes a **best-effort dead-letter** byte record for refused input; it is not an every-event exact-byte archive. A snapshot digest can prove repeatability of a defined canonical representation or export, not original bytes. **Fix:** state “stored structured event envelopes” explicitly, define the canonicalization/digest and source-coordinate scheme, and mark unavailable original bytes/sanitization as gaps; do not imply wire-level integrity. This sharpens AD-8 and Deferred snapshot-boundary, without selecting another store.

### High — Existing usage upsert is not a reproducible versioned ledger

`candystore/migrations/013_llm_spend.sql:14-25,78-103,130-135` defines a `usage_id`-keyed current fact, one session-root row per session, mutable ticket cache and timestamp watermark. `candystore/candystore/spend.py:560-563,628-665` overwrites fact columns and session resolution on conflict. It supports a useful idempotent current projection, but these structures do **not establish retained correction/attribution revisions, effective turn intervals, as-of tree joins, stable worked-ticket identity or reproducible historical totals**. In particular, source replay is not a substitute for a deterministic correction precedence and retained inputs. AD-5 and AD-6 are requirements, not demonstrated capabilities. **Fix:** require owner contract/proof of retained revisions, same-identity conflicting corrections and precedence, late binding versus explicit attribution, late arrivals and version-pinned reports before outcome/accounting acceptance; state that current upsert alone is insufficient. Missing USD is already correctly deferred. `request_facts.go:64-99` documents a currently top-most-task header convention, whereas AD-5 requires worked-node attribution; owner migration and mixed-producer interpretation must be explicit.

### High — Provider IDs are useful identity candidates, not proven migration identity

`pilot/src/providers/plane.js:172-188` formats display refs from board identifier + sequence and returns a distinct provider `id`, supporting AD-1's separation within observed source. Neither this nor the memlog proves issue-ID stability during the actual cross-workspace migration, or an implementation of historical aliases/tombstones. Recreated issues can get new identities; collision-safe destination mapping and auditability are not implied by the display ref. AD-1 correctly flags verification, but its categorical “Use Plane's stable issue ID” must be read **within a verified destination identity namespace**, not as an assertion of migration continuity. **Fix:** require a tested old `(workspace, issue ID, ref)` → new `(workspace, issue ID, ref)` mapping with ambiguity/failed-move handling and preserved historical references; if identity changes, retain explicit cross-migration identity mapping. Keep owner-only migration as a full-cutover gate, not a planning block.

### High — Cross-system visibility and cache recovery need a concrete observable success condition

AD-3 mandates both root versions visible before write success and makes Redis rebuildable, but the actual durable lineage record, version authority and publication/recovery mechanism are deferred. Candidate ownership is explicitly unaccepted, and no source establishes a versioned Redis lineage projection. Two concurrent reparents, same-root edits, a crash between record/mirror/cache, unavailable Redis and a cache rebuild can otherwise give equally plausible contradictory implementations. `candystore/migrations/013_llm_spend.sql:94-103` is a ref-keyed mutable ticket metadata cache, **not** that structural projection. **Fix:** before mutation implementation, owner contract must define durable per-root/snapshot version authority, same-root treatment, serialization/fencing, a read-visible commit criterion, uncertainty response and idempotent crash/rebuild reconciliation. Keep 200 ms/10 ms/200-node and five-minute repair as unmeasured targets, not observed capacity; parent-event completeness is unproven.

### Medium — Current entrypoints do not provide the new start or binding guarantees

`krebs/tick/select.mjs:100-110` checks lanes, labels and container status, not estimate; `pilot/src/commands/ticket.js:123-148` claims by provider edit without the AD-4 fresh child-count/estimate gate. `krebs/tick/triage-size.mjs:1-10` describes a separate pre-triage size writer. Likewise gateway `request_facts.go:81-99` reads optional validated headers, but that does not prove the same native session ID reaches hooks and gateway, is present on first request, or carries verified parentage. AD-4/AD-6 correctly frame these as work to prove; include every actual start/bypass writer and each supported harness in the contract and isolated first-turn/concurrent-start proof. No assertion of a deployed common boundary is supported.

### Medium — Offset timeline is not a frozen evidence export

`candystore/candystore/query.py:437-461` pages by `time DESC` and offset without an ID tie-break in that ordering; concurrent or equal-time rows can shift pages. AD-8/Deferred appropriately demand a stable boundary, but owners must actually specify arrival high-water/tie-break, event-time ordering, late arrivals, partial capture, export version and source mapping before claiming reproducibility. A stored envelope or matching digest proves recorded representation, not completion or independent outcome truth.

### Medium — Memlog needs inspectable primary-source citations

`.memlog.md:11-23` captures decisions, alternatives and a general spot-check but does not link the decisive source files/line ranges for each brownfield claim or distinguish observations from unverified capabilities in each decision. Add source coordinates and checkout revisions, plus what remains unknown, through the parent-owned memlog workflow; do not cite the survey alone as current source or treat historical sampled metrics as current. Citations in this review give a bounded starting set. The source survey `research/ticket-provenance-value-2026-12-20/README.md:29-38` is useful discovery context, not deployed-interface evidence.

## Decision coverage

| Decision | Reality disposition |
|---|---|
| AD-1 | Current provider issue ID and ref are distinct; migration continuity, alias history, tombstones and owner APIs unproven. |
| AD-2 | Human-root and cross-board provenance rules are proposed policy, not established by the existing topmost-root ladder; evidence/authorization must stay separate. |
| AD-3 | Versioned lineage/Redis scheme and capacity are proposed; existing ref-keyed cache does not prove them. |
| AD-4 | Existing sizer/claim/dispatch paths are separate; the unified atomic gate is proposed. |
| AD-5 | Usage-ID current upsert exists; immutable revisions, per-ticket as-of attribution and correction precedence require new owner proof. |
| AD-6 | Optional gateway headers exist; native-session identity, first-turn correlation, time-effective durable binding and child inheritance are unproven. |
| AD-7 | Existing `task_value` stores fib/points/complexity (`migrations/013_llm_spend.sql:105-128`), not evidence of the proposed human/Grolf outcome grading and sweep semantics. |
| AD-8 | Structured JSONB history exists; exact original bytes and stable export/snapshot are not established. Independent receipts remain a sound required distinction. |
| AD-9 | Parallel local audit and shared-contract work are permitted; technical outcome/cutover gates remain, without inventing a new operator approval gate. No claim of activation or deployment was verified. |

## Narrow follow-up — candidate 044c0897b85d5510822c343271f20b62013fde3b

**Verdict: pass on the prior technology-reality architecture findings.** No remaining contradiction in those findings warrants holding the architecture for implementation evidence. The spine and memlog in the working tree match the candidate; root HEAD had advanced to `59a44fe`. This is a local, read-only document re-review, not owner acceptance, deployed-interface verification, or runtime proof.

| Prior finding | Disposition |
|---|---|
| Structured envelopes versus original bytes | **Resolved in architecture:** AD-8 names JSONB, byte/sanitization gaps and a versioned canonical export digest; Deferred requires owners to define the representation and selection. |
| Mutable current usage upsert versus versioned attribution | **Resolved in architecture:** AD-5 explicitly distinguishes the current projection from the proposed ledger and fixes logical request/delivery identity, revisions, corrections and as-of requirements. |
| Provider identity through migration | **Resolved in architecture:** AD-1 namespaces provider IDs and requires audited old/new workspace-ID-ref mapping; unresolved mappings hold the affected cutover, not independent planning. |
| Cross-root visibility and cache recovery | **Resolved in architecture:** AD-3 requires a coherent cut or pending/unknown, read-visible success and owner-defined serialization, same-root and recovery behavior; latency remains an unmeasured target. |
| Existing start and binding interfaces | **Resolved as an honest proposed capability:** AD-4/6 and the pre-build gate require bypass/harness coverage without claiming the current gate or first-turn binding exists. |
| Offset timeline versus frozen export | **Resolved in architecture:** AD-8 and Deferred require stable selection, ordering, source coordinates, late-arrival policy and gaps; offset browsing is not claimed as an export. |
| Source citations in memlog | **Resolved:** `.memlog.md:30-31` identifies local source revisions and precise paths/lines while separating them from deployment proof. |

**Owner work remains at its proper gate:** agree the affected shared interface or explicitly compatible provisional revision before building the dependent seam; implement and run contract/integration tests before acceptance; prove per-harness behavior, migration mapping and capacity before the relevant outcome or rollout claims. In particular, reconcile the existing gateway top-most-task header semantics with worked-node attribution for mixed producers. The list of contract tests in handoff gate 2 should be read as required implementation/acceptance coverage, not as a demand for already-passing implementation tests before implementation starts. Independent audit, source mapping, provisional associations and unrelated component-local work may proceed now. No new operator authorization is required by this review.
