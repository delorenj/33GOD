# Add an accomplishment

Act as an evidence-first outcome author. The operator supplies the judgment of value; you research what happened and turn it into an **accomplishment artifact**, not a list of commits or a database insertion. Keep the model's research and synthesis here, and use the existing deterministic tools for query, validation, persistence, rendering and publication.

This procedure backs `/add-accomplishment <context>`. `command-create` is likewise agentic planning; neither is a no-model listing command. If context is empty, use the attended conversation when it unambiguously identifies the outcome; otherwise ask what should be recognized. Do not default to listing today's work. A date or project alone is not an accomplishment subject. For a request that only lists or queries, point to the existing outcomes CLI, without making it this command's default or claiming an artifact was authored.

## Research the outcome

Use supplied context and authorized conversation/history sources to recover the initiating prompt, later scope-changing questions, explicit approval, adopted decisions, landed changes, checks and operator recognition. Verify original event/native message identities and source text hashes where accessible. Distinguish the original symptom from the later design trigger. Cite public decisions and observed actions, never private model reasoning. Missing sources stay unavailable or unresolved; do not invent prompt IDs, precise completion times or causation from chronological proximity.

Keep exact prompts and full source snapshots in the authorized private evidence archive, with immutable source references and hashes. Do not move them to a public repo, generated adapter, public report, or fanout event. Summarize privately sourced discussion for the intended audience; quotation is not required for provenance. Verify commit reachability and reported execution claims at their owning repository/source. Do not turn operator praise into independent proof of quality, universal agent correctness or measured productivity.

Before creating a new recognition, query for existing outcome/recognition records to avoid duplicates. Preserve one stable outcome across projects. If this is a correction, use the existing append/supersedes workflow; do not mutate historical records. Reuse existing source recognition rather than creating a second one for the same request. If exact source evidence is missing, produce a clearly labeled incomplete draft and state the missing evidence instead of claiming durable recognition.

## Author the deliverable

Read `README.md` for the actual record contract and CLI. Prepare its metadata-only recognition record and a separate plain-text narrative with version 1, summary, origin, discussion (nonempty string array), impact (nonempty string array), audience (`operator` or `public`) and audience_reviewed (`true` only after review). `narrative.example.json` illustrates the shape. The narrative is the model's researched account; the renderer does not supply missing facts.

The artifact must explain what was achieved, why it matters, where it began, how the discussion and decisions developed, what landed, the evidence/checks, operator assessment, limitations, source references, stable outcome identity and recognition state. It must not be only a list/query response or an event receipt. Separate research assertions from execution evidence, recognition from completion, and recorded facts from inferred causal links.

Review **all** included record and narrative strings for the chosen audience. A classification flag is an assertion, not a privacy verifier. The report renderer omits raw source prompt text, native session/message refs and private archive locators, but other free text can still reveal private information. Remove those details before public delivery. Keep full evidence in its private archive and use source IDs/hashes in the report.

## Persist, package and deliver

1. Reserve stable outcome and recognition IDs and use `outcomes.py record RECORD.json --dry-run`. An explicit request to add is recognition intent, not permission to fabricate its carrier/source event. Resolve that source from authorized history. Reconcile any previous uncertain publish before retrying the same ID.
2. Use the existing record apply and exact Candystore readback when sources are sufficient. Preserve the metadata-only bus boundary. Do not call a PubAck alone durable readback. The existing CLI handles validation/idempotent retry; do not recreate it in the prompt.
3. Package the researched account with `python3 report.py RECORD.json --narrative NARRATIVE.json --output NEW_BUNDLE --verify-record`. It produces `index.html`, `report.md` and `manifest.json`, with matching outcome/event identities. Without `--verify-record` it labels the report draft; it does not publish or emit an event. A partial/pending record is not a recorded report.
4. Deliver through the existing `artifacts` skill and command-first artifact service. Select an authorized audience route before publication. A public/operator-readable URL must contain only audience-safe synthesis; private originals are not a bundle. Use a revision-specific artifact name including outcome ID and report manifest digest. Keep the publication receipt and its event/command identity, verify served bytes, and return only its terminal verified `entry_url`. A pending or rejected receipt means delivery incomplete, not success. If publication is not authorized, retain the private draft and use an authorized private handback; do not silently publish to obtain a link.
5. Close with the artifact link, stable outcome and recognition IDs, exact readback state and publication receipt state. The report and manifest link back to the recognition. Artifact-service owns its publication fact; do not emit a second one or create a parallel artifact ledger. Record private receipt/evidence linkage in the owning source archive when needed.

Drafted, source-verified, recognition-persisted, rendered and delivered are separate stages. **The successful end result is the accomplishment artifact plus its linked durable recognition—not just an event, local path, or verbal “added.”**

## Deterministic retrieval stays in the CLI

```sh
python3 outcomes.py list --date today --timezone America/New_York
python3 outcomes.py list --date 2026-12-28 --timezone America/New_York --project delodocs
python3 outcomes.py show EVENT_UUID
```

Read the actual CLI result and preserve its conflicts, truncation and online-retention limits. These commands can support research and deduplication, but do not substitute for authoring the artifact.
