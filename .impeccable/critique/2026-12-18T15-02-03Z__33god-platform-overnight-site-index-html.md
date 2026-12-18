---
target: 33god.delo.sh front page
total_score: 23
max_score: 32
na_heuristics: 7,10
p0_count: 0
p1_count: 4
timestamp: 2026-12-18T15-02-03Z
slug: 33god-platform-overnight-site-index-html
---
Method: dual-agent (A: A-design · B: B-detector) + copy, delivery and three platform-mining agents with fact-check verifiers.

| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of system status | 3 | Progress strip is strong. Figures dated 21 Nov look stale on 18 Dec. |
| 2 | Match system / real world | 3 | Building metaphor is rich. The 12/13/80/96 numbers read as contradicting each other. |
| 3 | User control and freedom | 3 | Video pause latches. Pinned beats can't be stepped by keyboard. |
| 4 | Consistency and standards | 3 | Five identical exhibit templates. |
| 5 | Error prevention | 3 | Night-to-morning hard cut reads like a bug before it reads like a choice. |
| 6 | Recognition rather than recall | 2 | Icon-only nav on phone and tablet. Part names are metaphors. |
| 7 | Flexibility | n/a | Persuade surface. |
| 8 | Aesthetic and minimalist design | 3 | Counts shown twice. Chips repeat their panels. |
| 9 | Error recovery | 3 | Form errors are plain. No-JS is a dead end. |
| 10 | Help | n/a | Persuade surface. |
| **Total** | | **23/32 (72%)** | **Good** |

Priority issues
- [P1] The building is demoted to a thumbnail, and F-02 to F-04 are the same card. Fix: rhythm breaks now; a persistent building companion next.
- [P1] The front page lost the tour's voice and reads like a compliance spec. Fix: first-person, humanized rewrites.
- [P1] Numbers contradict each other, repeat, and are 27 days stale. "Five of its twelve departments" is untrue. Fix: recount and re-date.
- [P1] Delivery: no Cache-Control, no gzip at the origin, Cloudflare 4h TTL on js/css, no og/share card, fonts are 78% of the bytes (Google, full variable), and the manifest fetch waits on front.js.
- [P2] The ending is a whimper: org grid, then stats grid, then form. Fix: one closing scene where the last dark window is yours.
- [P2] A11y: focus ring missing on the CTA, tiles and store buttons. Holocene accent is 4.2:1 on the morning band. Invalid dl.
- [P2] Bare nginx 404, no color-scheme, poster loaded at first paint, the no-JS page is a dead end.

Detector: CLI found 2 (side-tab on .gw__say, layout-transition on .meter i). In the browser it found 26-31, mostly by-design or false positives.
