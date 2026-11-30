---
title: '33GOD-152: Reach flagship demo footage on short screens'
type: 'bugfix'
created: '2026-11-30'
status: 'in-review'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">
## Intent

**Problem:** A visitor entering the Holocene Auto flagship at a short viewport sees its heading but not the real demo footage, which sits below the fold. The same gap would affect any flagship with `piece.video`.

**Approach:** Give every video-bearing flagship a clear, keyboard-accessible in-page route beside its heading that positions its existing demo below the fixed header, without altering the media or its playback contract. Keep the original section and player links intact.
</frozen-after-approval>

## Implementation Notes

- Code map: `33god-platform/overnight/site/front.js` renders `piece.video` through `demo()` for Holocene Auto in its panel and for other flagships under the set piece via `demoAfter()`. `exhibit()` renders all headings and `go()` already offsets hash targets by the fixed header; do not alter pinning or video observer logic.
- `33god-platform/overnight/site/front.css` owns exhibit layout, phone `display: contents` copy order and fixed header. A demo target needs native `scroll-margin-top` as fallback and a 44px minimum-height link.
- `33god-platform/overnight/site/manifest.json` is the copy SSOT; only one new short action label for `front` is needed. `33god-platform/tests/test_overnight_site.py` has isolated HTTP-server/Chromium fixtures, crop, link, reduced-motion and deep-link checks.
- Irreversibles: none; no live checkout writes, media publication or deployment. The parent performs exact-candidate independent review before any landing.
- Verification: run static suite, focused browser regressions on 800x513/360x780/390x844, existing video/crop/deep-link tests, and hosted video link probes. Commit only the candidate paths.
- Implemented a manifest-owned action beside headings for every valid video record and a stable `#video-f-<id>` target. The existing `go()` offsets short-screen demos under the fixed header; pinned stages land on their section to keep the media visible without changing pinning. Added direct-video-hash, reduced-motion, offscreen pause, real playback and generic flagship tests. No media asset or other product path was changed.
- Candidate self-checks: static suite 523 passed/52 skipped; `OVERNIGHT_LAYOUT=1` `-k TestFront` 20 passed; focused crop/generic/deep-link/jump suite 4 passed; direct video hash on phone and pinned desktop passed; live video links 1 passed; JS syntax and `git diff --check` passed. Python in this Hermes runtime lacks pytest directly, so checks used `uv run --no-project --with pytest --with playwright python -m pytest`; Chromium was available. An initial play-button assertion incorrectly assumed autoplay had not already started and was corrected to inspect real media state.
- Awaiting parent's independent exact-candidate review before any main checkout write, merge, push or live publication. No board state changed.
