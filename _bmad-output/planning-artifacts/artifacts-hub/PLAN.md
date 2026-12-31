# Artifacts: one hub repo for the whole artifact system

Neighbouring level (`belsky-doctrine`): every producer and every reader of artifacts in 33GOD, not only the bloodbank service that stores them.

Status: proposed, 2026-12-31. Initiative [I-21](../initiatives.md). The repo, its board and the new tickets below do not exist yet. Rows marked done were done on 2026-12-31.

## 1. Outcome

Today an artifact is written through one door (I-16). The parts around that door live in seven places: bloodbank, skillex, Holocene, Candystore, Candybar, monitoring and `~/docker`. No repo says who owns which part, and the readers each work out for themselves what exists.

When this is finished:

1. One repo, `delorenj/artifacts`, names every part, its owner, its contract and its open work.
2. One list answers "what artifacts exist?" for the gallery, the daily report and any later reader. Hub pages stay a rendering of storage (section 5).
3. Every human-readable report goes through the door. Any other direct write to object storage is a named exception with an owner.
4. A check fails when a new direct writer appears.

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | The hub is `delorenj/artifacts`, private, mounted at `33GOD/artifacts` | Named for the feature, not for one service in it. The name is free on GitHub. |
| D2 | The hub starts thin: map, contracts index, cross-owner acceptance checks, BMAD, a Plane board. No code moves in | I-9 rule F1: a hub binds parts and leaves them with their owners. Crank started from a repo of the same shape. |
| D3 | The three services stay in bloodbank until the go-live gate has passed. Moving them is a separate decision (section 6) | A miss during the 7-day soak resets it. All three import `services/agent-hooks/core` and the schemas. |
| D4 | Three shared building blocks get one owner each (section 3) | I-9: one owner per atom. |
| D5 | `feature.toml` waits for `pj feature check` | Nothing reads it yet. Crank is listed as `formal` on the same interim terms, although the catalog's definition asks for the file. |
| D6 | No new service, store, scheduler or publisher | Everything needed exists; the gap is ownership and one read model. |

## 3. Owners

| Atom | Owner | Interface | State |
|---|---|---|---|
| `artifact.write` | bloodbank, `services/artifact-service` | `bloodbank.cmd.project.artifact.create` and `.delete`; client `publish.py` | owned |
| `artifact.identity` | bloodbank contract | `artifact_id` for the location, `manifest_sha256` for the bytes, on the published fact | owned |
| `artifact.catalog` | Candystore, a read model over the published and deleted facts | to build. Today readers use the generic `/events` API or query Postgres directly | proposed; provisional provider is Holocene `apps/api/src/artifacts.ts`, which lists storage |

Each owner writes its atom's contract and a live probe in its own repo (`contracts/atoms/`, as the I-9 design asks) and links it from its Atlas record. An atom is not `owned` until its probe passes; the first two are listed as owned because their code already runs.

| Part | Stays with |
|---|---|
| Service, sidecar, vault projector, schemas, parity, live gate | bloodbank |
| `publish.py`, `video.py`, the `artifacts` and `artifact-service` skills, daily report | skillex |
| Gallery, preview, review revisions and feedback | Holocene |
| MinIO users and policies | `~/docker` |
| Alert rules | monitoring |
| When jobs run | Candybar |
| Atlas records, ship board | 33god-platform |

Holocene review revisions keep their own hash. A revision is a preserved review copy, not another name for the artifact. The catalog adds a link from one to the other and changes neither.

## 4. Every loose end

### Closed on 2026-12-31

| Item | Result |
|---|---|
| Daily report skipped "malformed" artifacts (INFR-231) | They were private and shared artifacts, which carry no link by contract. The count of such facts equals the skip count on all nine archived reports checked. Now counted as "links withheld by design" (skills `8c9468e`) |
| Daily report merged artifacts that share a name | Now keyed by `artifact_id`. This had happened six times, counted by calendar day, since the facts began |
| HOLOC-129 live check | Works in the signed-in gallery; controls and links also pass at phone width in a headless copy. The preserved-revision check is left with the Holocene PM |
| Hub token in a public repo (DW-36) | Rotated, 451 hub pages rewritten, old links answer 404. Git history not rewritten: 190 main commits, 9 branches and 26 commits pinned by 33GOD would change, and the leaked value opens nothing |
| Three old refusal records | Deleted |
| Parity after the rotation | All six legs at zero, 13:43 UTC |

### Open

| # | Item | Owner | Ticket | Done when | Wave |
|---|---|---|---|---|---|
| A1 | Go-live gate: 7 clean days on six legs | bloodbank | I-16 | Atlas record says `live`. Earliest run is 2027-01-07 09:40 EST. A3 does not hold it back: I-16 covers `projects`, `share`, the private bucket and R2, never `daily-reports` | 0 |
| A2 | Separate lists. The gallery and hub pages list storage. The daily report, vault projector, parity check, incident tool and pushback tool read facts, some straight from Postgres | Candystore, then Holocene | new | Section 5 | 2, 3 |
| A3 | Dev Journal, memory report, token report and Candybar evaluations are written with `mc cp` to a separate `daily-reports` bucket, outside the door. A 06:30 job mirrors a folder there too | skillex, Candybar | new, one each | Each human-readable report is published with `publish.py` and appears in the gallery. The JSON feeds under `token-cost/` stay as a declared exception | 2 |
| A4 | Ship board writes straight to `projects` with a key limited to its own prefix. Last write 2026-12-05 | 33god-platform | new | Listed as an exception. Its next update publishes normally and the old address points to the new one | 2 |
| A5 | Holocene voice files go to `holocene-auto` | Holocene | new | Listed as an exception: message transport, not artifacts | 1 |
| A6 | The writer inventory only finds the credential names it already knows | bloodbank | new | It also reports any tracked `mc cp`, `put_object` or S3 PUT that is not on the exceptions list. A planted one fails it | 2 |
| A7 | `web-artifacts-builder` still teaches claude.ai artifacts; `html-artifact-delivery` is superseded. Both remain in the catalog, neither is installed globally | skillex | new | Both retired through `skillex`, with no live references | 1 |
| A8 | `.json.gz` files are served as plain JSON. Confirmed still true | skillex | SKRILL-54 | Served as `application/gzip` | 2 |
| A9 | A file marked private can still be published | bloodbank (content rules live only in the service) | SKRILL-60, plus a bloodbank ticket | Refused before any write, with a clear message | 2, after A1 |
| A10 | SKRILL-53 asks for a publish event that the service now sends | skillex | SKRILL-53 | Its remaining criteria are checked against I-16, the changed failure behaviour is noted on the ticket (a bus outage now gives `pending`, not a finished upload with a failed event), then it closes | 1 |
| A11 | Interactive artifacts: authoring path and preserved revision | skillex, Holocene | SKRILL-75, HOLOC-129, 33GOD-192 | All three closed | 1 |
| A12 | Dev Journal recovery | skillex | SKRILL-74 | Already in progress. A3 lands after it, since both change delivery | 1 |
| A13 | Redis on 6379 was down 18 hours and nobody was told. Prometheus has no Redis series. The artifact services do not use it; it came out of the same work | monitoring | BB-92 (DW-59); see INFR-232 | A `redis_up` alert reaches the operator in a test with a throwaway Redis | 1 |
| A14 | `px` says a relation was replaced but the old one stays | pilot | PX-63, 49, 66, 67, 68: same symptom, one cause not established | Reproduced once, then fixed; true duplicates closed. Then HOLOC-129 can be linked to SKRILL-75 | 1 |
| A15 | tiny-chungus may still hold an old storage key | bloodbank | DW-43 | Its `mc` config is read and cleaned when it is next online | 1 |
| A16 | Dead entries in the writer inventory | bloodbank | DW-54 | Pruned | after A1 |
| A17 | Nine shared-artifact facts from before 2026-12-04 use an old id formula | none | DW-1 | Accepted as they are. The catalog must read them without failing | 2 |
| A18 | BB-53 is open and waiting for input, though its artifact part has shipped | bloodbank | BB-53 | The artifact line is ticked off; the rest is not artifact work | 1 |

## 5. One list (A2)

1. **Build.** Candystore projects published and deleted facts into one row per `artifact_id`: project, name, date, host, kind, title, current manifest, first and last published, deleted.
2. **Rules.** Reading a fact twice changes nothing. The newest publish or delete for a location wins, whatever order facts arrive in. A delete leaves a tombstone, and a later publish brings the row back. The nine old-formula facts (A17) are kept under the id they carry. Dropping the table and replaying the facts gives the same rows.
3. **Private stays private.** Private and shared rows appear with no link. The row never contains a share token.
4. **Compare.** A daily check lists each host's storage and the live rows, and reports three numbers: in storage only, in the catalog only, and different bytes. Private and shared hosts are included, by id. All three must be zero, or on a written list of explained cases, for 7 days running. Storage remains the authority on whether bytes exist.
5. **Switch.** Holocene reads the catalog for listing and storage for bytes. The daily report reads the catalog. These stay as they are:
   - the vault projector, which consumes facts as a sink;
   - the parity check, which must stay independent of the catalog;
   - the incident and pushback tools, which verify one publication by its event id;
   - hub pages, which the service renders from storage at publish time. Bloodbank must not call up to Candystore, so the daily check is what keeps them honest.

The known risk is history. Artifacts from before I-16 were backfilled as facts, and how complete that was is unknown until step 4 runs.

## 6. Moving the services (decide later)

Not part of this plan's approval. Take it up when all three are true:

- the live gate has passed;
- the ASM split (I-9) has settled how `services/agent-hooks/core` is shared outside bloodbank;
- the hub has been in use long enough to show that ownership alone was not enough.

What a move costs: three services (about 25,000 tracked lines without their test folders), three systemd units, the paths in `redeploy-landed.py`, the parity and gate scripts, and the Atlas records. It also needs a new soak. The schemas stay in bloodbank either way.

## 7. Waves

| Wave | Work | Can start |
|---|---|---|
| 0 | Leave the artifact services' code alone while they soak. Reads, docs and other repos are fine | now |
| 1 | Create the hub: repo, `pj` registration, board, BMAD, submodule, Atlas record, hub sub-skill, exceptions list. File the new tickets on their owners' boards, including one per atom contract, and record their refs in I-21. Do A5, A7, A10 to A15 and A18 | on approval |
| 2 | A3, A4, A6, A8 and A9; catalog build and comparison | A3 after SKRILL-74; A9 after A1; the rest after wave 1 |
| 3 | Readers switch to the catalog | after 7 days of agreement |
| 4 | Decide on section 6 | when its three conditions hold |

Each child repo plans and builds its own stories (Director Rule). The hub board holds only the map, the exceptions and the cross-owner checks.

## 8. What the hub contains

- `README.md`: what an artifact is, the one door, who owns what.
- `docs/contracts.md`: links to the command, reply, published and deleted schemas. Links, not copies.
- `docs/exceptions.md`: every permitted direct writer, its bucket, owner and reason. A6 reads this file.
- `docs/acceptance.md`: the checks in section 9 and how to run each.
- `.project.json`, `_bmad/`, a Plane board.

The hub's skill lives with the others, in 33god-platform's `33god-hub`. `artifacts` and `artifact-service` remain the skills agents load to publish.

## 9. Finished when

1. The Atlas record says `live`, and the I-16 gate's own measure (`artifact_parity_zero_streak_days`, which allows the small budget of unpaired hook calls) reads 7 or more again after A3 lands.
2. The three catalog numbers in section 5 are clean for 7 days.
3. A report made by the Dev Journal, one by Candybar and one by an agent all show up in the gallery under the right project.
4. A planted direct write in a test repo makes the drift check fail.
5. Every row in section 4 is closed or on the exceptions list.
6. `features.toml` lists `feature.artifacts` as `formal`, all three atoms are `owned` with a passing probe, and `feature.toml` exists if `pj feature check` has shipped by then.
