# DeLoDocs as a knowledge workspace

- Status: Accepted
- Date: 2026-12-28

## Decision

DeLoDocs curates original notes and independent synthesis next to managed projections. Authority follows the producer, not the vault path: project/domain repositories own specs, Plane owns work state, Wax owns outputs, artifact-service owns published storage, and Candystore owns event evidence. Memory and rollups are retrieval leads requiring source verification. Current explicit operator direction can supersede older decisions; update the owner.

The repo-owned `delodocs` hub defines knowledge procedures; the official `obsidian-cli` skill defines vendor CLI usage. Agents use explicit vault and exact path, inspect output and read back results; desktop failure is reported, not a silent file-write fallback. Headless producer paths remain independent. Unknown ownership is investigated, not mutated. Managed projections and transcripts receive separate linked original annotations or corrections through their writer. Publication requires an explicitly shareable original and verified existing-service receipt.

This creates no service, database, scheduler, bidirectional sync, vault migration, automatic memory ingestion or background dependency on Obsidian. Documents remain portable Markdown and policy is agent-framework independent. Projected copies are derivative, not a complete history; location identity is not a revision, and concurrent edits are not guaranteed atomic.
