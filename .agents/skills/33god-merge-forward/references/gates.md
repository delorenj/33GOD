# Changed-behavior gates

Select checks that demonstrate the slice's actual behavior:

- Live routing failures: check the public response, backend, and affected data endpoint; an authentication redirect alone does not prove backend health. Correlate Traefik DNS/health errors with container recreation timestamps and the configured health-check interval. If service recovers without intervention, verify current route health and endpoint responses, then stop without a speculative restart or patch. Distinguish the observed failure and recovery from any unproven recreation trigger.
- Hook changes: native loader registration, one event to one handler receipt, payload and context output, hub-down behavior, and concurrent session identity.
  For session/project binding changes, replay compaction after changing cwd:
  retain the session's starting project, reconcile an existing wrong binding,
  and preserve explicit session opt-outs without changing other sessions.
  For journal-contention fixes, replay the reproduced concurrency
  and prove selected work runs or receives an explicit failure even if journaling
  fails; a short low-load window does not establish lossless burst handling.
  For restart-loss fixes, exercise queued/in-flight publication across a restart,
  not just an idle restart.
- Event changes: validate the contract, broker delivery, and durable Candystore
  arrival. For ticket ingress or grooming, trace one ticket from Plane webhook
  through publication, trigger, eligibility, and invocation receipt; inspect
  successful runs for `skipped` output. For n8n consumers, exercise the intended
  node in the running server and read back its durable receipt and downstream
  result. A separate `n8n execute` process or native Data Table node does not
  prove Code or custom node table access.
- Parity/reconciliation changes: a failed source read must fail the check, not
  become an empty clean source. Retiring project lifecycle status means removing
  its writers, projections, and consumer gates, not replacing `active` with a
  different status exemption. Test legacy manifests and missing-field defaults;
  preserve unrelated registry-health, ticket, identity, and operation statuses.
  For tool-call pairing, classify abandoned calls
  from explicit failure/refusal receipts, not current file absence or mtime:
  both misclassified landed writes. Test the changed classifier against known
  landed and failed calls. If a tolerance budget changes, check it per producer
  type and ensure a producer with no paired completions cannot hide behind
  another's volume.
- Dev Journal processing changes: verify the configured model route with one
  structured extraction before bulk processing. Check representative history
  for recurring faults described in different words, unrelated faults grouped
  together, and collector caveats promoted to tickets. For schedule changes,
  verify previous-day targeting and that a verified partial report counts as
  generated. For replay changes, check that reruns create no duplicate tickets
  or rollups. When accepting historical reports after a section-list change,
  relax only that mismatch: reject wrong current-marker identity and failed or
  tampered manifests through both reconciliation and snapshot export.
  For report delivery retries, prove one real delivery receipt and
  a second invocation that sends nothing; distinguish provider delivery from
  Inbox placement and manual execution from a scheduled fire.
- Scheduled-job recovery: during a provider block, honor its retry deadline
  rather than repeatedly probing and extending the block. After it lifts, read
  the next scheduled invocation's terminal result and intended effect; do not
  require another manual run or arbitrary extra successful fires. For
  refusal/backoff changes, test the exact provider/endpoint exception and a later distinct failure:
  a cached refusal must not turn a new rate limit or authorization error into
  success. For persisted waits, check malformed entries, supported retry-time
  formats, and save failure; an unsaved required backoff must not report success.
- Managed ticket changes: resolve the canonical project and board binding, then
  prove the actual `px`/Krebs path with provider readback. A worker must claim
  before execution; evidence must belong to that attempt; an unanswered
  question must enter **Needs Attention**; and successful work is moved to Done
  automatically only after its evidence gate passes. A turn ending, review
  label, or accepted handoff is not completion. For recovery changes, exercise restart/lost-reply
  behavior, ensure old attempts cannot close newer ones, and ensure parked or
  expired workers do not retain execution capacity. For label writes, prove PM
  updates preserve unrelated labels and assignees and cannot remove the
  pipeline-owned `agent:working` label. For a board that looks stalled, read
  `krebs status` or the tick journal before changing anything; triage and
  queued turns write nothing visible to Plane. For trigger or cadence changes,
  prove overlapping scheduled and event-triggered ticks both complete, and that
  a scope never holds two board turns at once; a removed fixed interval may
  have been the only thing spacing them.
- Deferred-work integration: use Pilot's existing `px deferred sync`, not a
  second Plane writer or manual duplicate tickets. New ledger entries sync on
  the default branch through the post-commit hook and Candybar backstop; entries
  predating the fixed cutoff are not backfilled. Resolve work by marking its
  ledger entry `status: done <date>` in the fix commit. When changing this path,
  prove one new entry creates a ticket on the bound board, marking it done
  closes that same ticket, and a rerun is a no-op; verify old entries stay untouched.
- Board consolidation: read archived status and tickets directly before moving
  or archiving a board; an archived board's empty list is not evidence that it
  has no open tickets. Read back the destination tickets before retiring a board.
- Managed activation: verify the exact native Plane actor, board membership,
  credential binding, and runtime loader before enabling a board. If enrollment
  is missing, leave the controller disabled and report activation as blocked;
  NewAPI model OAuth is not a substitute for Plane attribution. PM dispatch
  eligibility is separate: a missing `bloodbank.enabled` means enabled, while
  explicit `false` opts out. Verify provisioning preserves existing routing
  fields rather than writing empty values. For default-on enrollment, check
  inherited `px` environment switches as well as the `pj` setting; do not claim
  one off switch while an intentional lower-layer identity opt-out still applies.
- Cross-host or cross-repository distribution: check source provenance and
  authorized destination before copying private files or committing them into
  a public component. A curated bundle, not the full upstream catalog, is the
  parity baseline when that is what the owner shipped. A stale gitdir, renamed
  remote, or staged deletions do not alone prove that tree needs repair.
  For skills, compare the authorized bundle with the installed selection and
  load it through each affected installed native runtime; a catalog entry or
  valid symlink alone does not prove runtime loading. Mark absent clients
  unverified rather than claiming parity. When correcting a public exposure,
  distinguish current-tree removal from reachable history and external copies;
  rewriting history requires explicit authorization.
- Holocene code changes: typecheck and build; add browser interaction or live
  route verification when the changed behavior is visible there.
- Factory asset changes: read the fixed overview and station camera views
  before shaping the model. Compare early, middle, and late poses of meaningful
  action beats from those views in exported playback: travel hidden behind
  props, an output covering the screen, or a parked pose can obscure the action
  despite a clean modeling close-up. The Factory
  exporter can drop a property held constant for a whole clip and restore its
  resting value; check held states such as lit lamps in the export. A passing
  verifier does not prove fixed-camera readability; do not move an out-of-scope
  camera to make the asset pass. Forge stills omit behavior a
  runtime Driver adds; exercise it on the floor or report it unverified. If no
  relevant traffic reaches the station, report idle-only floor proof and hand
  off the integration gap rather than editing out-of-scope simulation code.
  Use the Factory's temporary-output checks; its normal build output is a live
  deploy, not an authorized validation step in an asset-only run. Check the
  verifier's manifest rules against the assigned placement before building. If
  a required field cannot be true (for example, nothing hideable at the
  station), leave it honest, flag it for the integrator, and report the
  verifier failure rather than a pass.
- Public video embeds: use the requested existing hosted clip, not an
  illustration or a replacement render. Verify actual inline playback and
  framing on the changed page; a reachable player link or poster is not proof.
  For viewport-paused, lazy-loaded video, scroll away while `play()` is pending,
  then return: an observer's own `pause()` can reject it with `AbortError` and
  must not permanently disable autoplay intent. Treat `NotAllowedError` as
  autoplay denial, not every rejected play promise.
- Static-site delivery: identify whether edits feed a live bind mount; saving
  there is an origin change, not an isolated preview. For cached assets, use the
  site's existing purge path after landing, then compare one changed asset's
  public response with the landed bytes. This bounded readback separates a
  stale CDN copy from a code failure; do not repeat the full test or design
  review after a cache-only purge.
- Scroll/playhead and page-layout changes: select only affected behavior.
  For playhead changes, exercise small wheel and keyboard inputs separated by
  pauses in both directions across a transition, stopping midway and holding
  a key. Progress must not snap back or be outrun by auto-repeat; one fast
  continuous scroll misses these failures. For layout changes, check affected
  placements at representative phone and laptop sizes; add tablet or widescreen
  checks when their layout differs. On phones, check sideways scroll, fixed
  header overlap, and pinned-stage height where present. When positions are cached
  rather than measured per frame, resize a loaded page and
  compare it with a fresh load at the target size, snapshotting both only after
  fonts load and page height stops changing. For frame-rate or animation work
  on the shared box, run old and new interleaved and compare main-thread busy
  time under CPU throttling at 1x and 2x pixel density; 60 fps can hide a
  costly frame loop. If a timing test fails under load, check whether its page
  loads the changed code, then rerun it and the untested remainder on a
  settled box rather than the whole suite.
- Event-derived replay changes (select affected paths): reconcile totals with
  source events, separating activity credited to another component from counted
  events. Check attribution precedence with representative jobs and handlers.
  On the page, verify real versus staged labels and behavior at beat boundaries,
  view-switch restoration, and staged fallback for malformed or incompatible
  replay data. Public output must copy only an allowlist of event fields; fetch
  the published copy anonymously and search it for private names, paths, and
  keys, even though those events still count.
- Public product copy: check changed capability claims against live source and
  runtime state, such as route config and scheduler history, not the brief or
  design docs. A paused job or unbuilt input is not a present capability; reword
  it or label it staged, and tell the user where copy departs from the brief.
  Recount changed figures from their owning sources and keep the counting
  command and as-of date beside the data. An explicitly dated historical tour
  need not be refreshed merely because the front page gets current figures.
  For outbound product or store links, read the landed page's content: a host
  that serves its home page with 200 for unknown paths hides a missing page.
- Release-console uploads: a platform consumes a version/build identifier once it enters any release draft, so `already used` means attached to a draft elsewhere, not uploaded. Before minting a new identifier or re-dropping the same artifact, read the track's drafts, its artifact library, and sibling tracks read-only to find the owning draft, and add from the library rather than re-uploading. Page metadata can lag processing or drop entries; decode the artifact's own manifest and signature to confirm version, package, and signing identity.
- Configuration or credential-location changes: inspect consumers of the old
  location, including scheduled jobs and generators, before removing it. For
  shared defaults, resolve launcher/environment precedence and keep the saved
  value valid for every reader. Exercise the direct path without the wrapper's
  override; a working wrapper can mask an incompatible persisted default.
  For holds or retirements, check the affected renewal, funding-recovery, and
  generation paths cannot reactivate the target. Retirement checks cover active
  consumer defaults and choices, not deletion of historical records. Report
  consumers left without an authorized route rather than silently substituting
  another account; gateway policy remains owned by its repository.
  Preserve unrelated native settings; exercise affected consumers with their
  actual scheduler or noninteractive environment, not just the newly working CLI.
  Do not restore a plaintext credential to satisfy a legacy reader; migrate that
  reader. Inspect credential metadata without printing token-bearing files. For an authorized
  rotation, preserve effective access through the owning product's workflow;
  catalog cleanup is not implicit scope-reduction authority. Check an affected
  consumer's real request after its running process loads the replacement;
  acceptance of the new key alone does not prove recovery. When
  disabling a platform integration, remove only platform-owned blocks; shared
  settings such as a global git ignore may guard the user's own automation.
  A running GUI app keeps its startup config until relaunched; a CLI turn with
  its bundled binary proves the file, not the live app.
- Compose, systemd, or launchd changes: resolve the effective configuration;
  select container contexts explicitly and restart only affected units.
  Verify the running artifact and intended client's reachability, not just
  server-local health. For changed readiness probes, prove an unreachable
  endpoint fails. For startup or credential-unlock changes, distinguish warm
  service restart, GUI login, and boot recovery; claim only the path and installed
  artifact exercised. A warm restart can restore service without proving boot repair.
  For loop-clone landings, discover affected units by effective checkout/script
  paths and imported code, not unit-name prefixes alone. Use the owning redeploy
  path to remove temporary clone overrides, restart affected units on the landed
  shared checkout, and reconcile stale clone-owned holds without clearing live
  work. Read back the running source and exercise the changed route after landing.
  For deferred restarts, check the actual process transition, not the helper's
  receipt; a watchdog pause does not prove other recovery actors honor it.
  For supervisor takeover changes, reproduce the process-replacement race and
  stop only the exact process whose identity was revalidated. Exercise active
  use with the real client's connection protocol; an inert socket may be closed
  by the server and falsely look idle. Distinguish that from a genuinely frozen copy.
- Template or generator changes: render an affected existing role into an
  isolated directory and compare owned files, executable modes, and retained
  routing fields while preserving foreign settings. Include a role that omits
  optional fields when that is the reported failure.
- Regression tests: run the focused test for the reproduced failure first.
  Check the allowed and denied behavior of a changed guard; use fault injection
  only when an ordinary assertion cannot prove the boundary. Expand to a broad
  suite only for a concrete remaining risk. When retiring code or tests, remove
  obsolete assertions but retain coverage of still-used behavior. Refresh the
  existing usage snapshot when CLI help changes. After a release fails its
  coverage gate, run that coverage command before another release attempt;
  focused passes and estimated percentages do not establish the aggregate result.
- Build/check tooling failures: when parallel runs empty a shared output tree,
  stage builds separately and serialize shared publication/check access; verify
  overlapping runs, not just a serial retry. When ownership guards reject test
  fixtures because TMPDIR is inside a checkout, use a non-repository temp root
  for those fixtures rather than weakening the guard.
  For command-list runners, isolate each check's stdin from the list reader
  (for example, `</dev/null`) and compare executed versus selected counts,
  failing on a mismatch. Reproduce with a check that consumes stdin; a green
  runner that silently skips the remaining commands is a partial gate.
- Workflow changes: inspect `paths`/`paths-ignore`, required checks, and jobs
  with deployment or restart side effects before merge. If the change triggers
  one, verify its completion and the running commit separately from the merge.
- CI-backed package delivery: read the run's terminal conclusion for the exact
  target SHA; a watcher exiting zero can still mean failure or cancellation.
  A superseding push requires following the replacement run, not relaunching
  the old watcher. When publication is claimed, verify the published version
  is registry-visible with bounded retries; use the actual release commit for
  the parent pin. When installation is in scope, resolve the command in a fresh
  shell and affected project environments, then check its version and changed
  command path. A new package can still be shadowed by an older PATH entry;
  reconcile the duplicate through its owning installer rather than adding
  another override. Keep the runtime ticket open until that installed path works,
  without delaying the verified source merge.

Run the affected tests and direct boundary checks, not a fixed suite by habit. A
config file, selected handler, board status, or zero exit status alone is not
proof that its downstream work succeeded. For nested components, verify the
parent's pinned source is the committed canonical revision before integrated
checks. Treat idle clients as unobserved until exercised.

Preserve unrelated WIP. Triage audit failures against the current slice before
remediating them: a finding caused by another agent's in-progress work is a
coordination input, not a gate for unrelated delivery. Land coherent units
promptly on component main and root main unless the task assigns delivery to a
wrapper. Do not add speculative review layers or repeat unchanged checks.
