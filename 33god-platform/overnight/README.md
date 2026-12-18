# Overnight: the 33GOD front page and component tour

A building with one window per component. Scroll down it, one section at a time, and each department lights up with what it does and a few numbers counted from the real system. The stage is In Development; the page says so and is noindex.

(The folder is still called `overnight/`. It used to tell one night as a story; on 21 Nov 2026 it became a tour, because the story read as a brag reel. Nothing night-shaped is left, and a test keeps it that way.)

**Live (preview, noindex):** https://33god.delo.sh (the front page). The 21-section tour is at https://33god.delo.sh/tour.html.

- Design system: [33GOD Overnight](https://claude.ai/artifact/3fX6X9vkEHw6tTG9z3DTQN), which extends [33GOD](https://claude.ai/artifact/BujKg4bcBTeuW1b1qwHDRA)
- Copy source for the first pass: [33GOD Landing Page](https://claude.ai/artifact/Liw6BUy95RR77TxhammtPo), `Main`. The tour's own copy is `site/manifest.json`; every number in it is counted and dated 21 Nov 2026.

The tour has 21 sections in six parts: Arrival (building, thesis, lobby), The bylaws (org chart, bus, the loop), The platform (clock and records, the agents' desk), The work (PJangler, Flume, Krebs, Pilot, Skillex, the Gateway), The voice (HeyMa, Wax, Voice-ID, Jev, Holocene Auto) and The staff (the roll, and "Watch it work").

## The front page ("Flagships")

`site/index.html` is the front page; the tour that used to be the front page is `site/tour.html` (same scripts, unchanged). The front page picks five flagships and gives each one a set piece: **PJangler** (a crane lifts a building; the 13th floor is the one that gets dropped), **the Gateway** (one door, a pool of subscriptions, metered and free routes), **HeyMa** (transcription, translation and dictation, with a phone frame for the call), **Flume** (the workforce: hire, onboard, review) and **Holocene Auto** (an Android Automotive app in internal testing: the real footage of it on a car's dash, in a morning-lit section). Then one band of icon tiles for the org chart, the counts, and the briefing form.

Order on the page: header (mark, flagship nav, one CTA, a five-segment progress strip), hero, five exhibits (with the store shelf right after HeyMa), the org band, "The building, counted." (five counts, dated 21 Nov 2026), the ask, the footer. The hero and the footer link to the tour ("Take the tour", `site.viewFilm`). Old tour links keep working: `index.html?view=` or `?pace=` redirects at once (an inline script), and `index.html#<beat-id>` redirects once the manifest is loaded, both to `tour.html` with the same query and hash. Front anchors are `top`, `flagships`, `f-<id>`, `org-band`, `counts` and `briefing`; a test keeps them from ever equalling a tour beat id.

**Every word is in `manifest.json`'s top-level `front` record**, plus the org band's department names and lines, which it reads from the tour's `org-chart` beat so the two cannot drift. `front.js` fetches the manifest and renders everything from it; there is no copy in `index.html`, `front.js` or `front.css`, except the `<noscript>` note (the headline, one line saying who 33GOD is, a link to the raw `manifest.json` and one to the tour: checked by `test_noscript_says_who_and_where_to_read`) and the head's `<title>`, description and share-card strings (a test keeps `og:*` equal to the description, and the front title equal to `front.title`). The two other pages with their own words are `404.html` (below) and `tour.html`'s `<noscript>`. The five flagship accents are `:root` tokens at the top of `front.css` (a dark and a morning variant each); they go upstream into the design system's `tokens.json`, and then out of `front.css`. No raw colours anywhere else.

What was borrowed from the two other directions (and what was not):

| Graft | Became |
|---|---|
| Tour link | "Take the tour" in the hero (a text link beside the one button) and in the footer |
| Night-lite illustration | the PJangler crane and 13th floor, the sunrise behind the Holocene Auto screen, a skyline strip under a live sky along the foot of each dark stage (in flow, never behind text), a phone frame for the HeyMa call |
| Showroom stats row | four registry counts with icons in the hero (components, domains, event schemas, connections); the closing band shows all five, with "1 human" |
| Showroom "Next F-0n" | a "Next: name" link with three step markers on every exhibit |
| Org chart icons | one band of 12 department tiles in one neutral family colour, with one ochre "You" row, between Holocene Auto and the counts |
| Not borrowed | hover-only content, six department colours, the bento grid |

### Demo videos (`piece.video`)

Any flagship's `piece` may carry a `video` record: real footage of the thing, not a drawing. Holocene Auto has one, and it takes the place of the drawn car screen (the panel then drops its "Illustration" pill, and its stamp says the video is the real thing; a test holds both ways). On any other flagship the video sits under the set piece. The record is data only, so adding one is a manifest edit with no JS or CSS:

| Field | What |
|---|---|
| `page`, `src`, `poster` | the share page, mp4 and poster from a `video.py` receipt (the `artifacts` skill). Only `https://v.delo.sh/` is ever drawn, and a test checks all three belong to one published video (same token and name) |
| `size` | the file's `[width, height]` |
| `crop` | optional `[x, y, w, h]` of the source that holds the picture. The Holocene Auto clip is a 402x300 picture inside 1280x720 of black, so the page shows only that box. The poster crops the same way; it is pure CSS on the hosted file, nothing re-encoded |
| `label`, `tag`, `open`, `play`, `pause` | the accessible name, the "Real footage" pill, the "Watch it with sound" link (to the share page, new tab) and the button's two names |

It plays muted and looped while at least half of it is on screen and pauses off screen; the button pauses it for good (until pressed again); under `prefers-reduced-motion` it never starts by itself. The frame is never taller than about a third of the screen (`max(34svh, 200px)`), so a pinned exhibit still fits. To swap the clip, publish the new one with `video.py` and paste its three URLs (republishing under the same name changes the file hashes, so the old `src` and `poster` stop working; `OVERNIGHT_LIVE_LINKS=1 python3 -m pytest tests/test_overnight_site.py -k videos` catches that). The poster is a request of its own and the frame sits several screens down, so `front.js` parks it in `data-poster` and sets the real one from an IntersectionObserver (`rootMargin` 800px) when the frame is within about a screen of view. Tests: `test_front_videos_are_real_and_on_the_video_host`, `test_front_videos_are_live` (live), `TestFront.test_demo_video_is_cropped_and_fits` and `TestFront.test_demo_poster_waits_until_the_frame_is_near`.

A deep link to a flagship (`#f-holocene-auto`) lands on it at every width: late fonts re-pin the exhibits above it, so every re-measure lands it again until the reader touches the page (`TestFront.test_deep_link_to_a_flagship_lands_on_it`). A video-bearing flagship also shows **Jump to demo video** beside its heading; the link targets `#video-f-<id>`, positions the frame below the fixed header on short screens and keeps the sound-player link and original section anchor. A pinned stage fits in the viewport, so its jump lands on the section instead. `TestFront.test_demo_jump_on_short_viewports` exercises 800x513, 360x780 and 390x844 with real Chromium playback.

### The store shelf (`front.shelf[]`)

Not a sixth flagship: Earshot is a $4.99 Android app, not a department, and the registry does not make it a HeyMa child. Pieces that already ship on their own in the AutomaticAI store ([store.automaticai.io](https://store.automaticai.io)) get one compact card each, in a section (`#shelf`) right after the HeyMa exhibit. No F-number, no pinning, no hero tile, no progress segment, and it is not in the header nav. Its heading says a few pieces ship on their own and live in the store "apart from the platform in development", so the "In Development" kicker and the briefing ask stay true.

**It is data, not a section.** `front.shelfHead` holds the heading words and `after` (the flagship it follows); `front.shelf[]` holds one record per product: `id`, `name`, `status` (`on-sale` or `preview`), `pill` (the store's status label), `line` (110 chars), up to three `chips` (34 chars), `offer` (the store's own offer text, `null` while nothing is for sale), `asOf` (only with an offer: the date the offer was read, shown as "Offer as of 23 Nov 2026"; a test requires it to equal the catalog's `updated`, and a card with nothing for sale has no date), `href` and `button`. `front.js` draws one generic card per record: a product on sale gets the primary button, anything else a quiet one; buyable products are drawn first whatever the data order; an `href` that is not a page on `https://store.automaticai.io/` is never drawn; the link opens in a new tab with `rel="noopener"`. Adding a store product is one entry, with no JS or CSS.

Rules for an entry: link only to the product's store page (`/<id>/`), never a payment link or a download URL; a button never says Buy (it opens a page); no battery, latency, emergency, traction, Google Play or iPhone claims, no "clone anyone", no consent or verification claim (HeyMa's Voxxy is "clone your own voice" and "not on sale yet"). The Next chain is HeyMa, then the shelf (`In the store`), then Flume (the shelf's own Next link), so nothing skips it.

**The store's catalog is the source of truth.** `https://store.automaticai.io/products.json` (CORS `*`) lists every product with its page `<title>`, `status`, `statusLabel` and `offer.text`; the store's own home cards are drawn from it. Two tests keep the shelf from drifting: `test_front_shelf_agrees_with_the_store_catalog_on_disk` reads `~/code/automaticai-store/site/products.json` when that checkout exists (`STORE_REPO` overrides the path), and `OVERNIGHT_LIVE_LINKS=1 python3 -m pytest tests/test_overnight_site.py -k shelf` fetches the live catalog and each card's page, asserts the page `<title>` names the product and equals the catalog's, and that status, pill, price and URL agree. It never trusts a status code: `/heyma/` once answered HTTP 200 with the store home page.

### The phone is the binding viewport

The page is designed at 360x780 first (the design range is 360 to 430). Rules, each tested in `TestFront`:

- **Pin only if it fits.** An exhibit is pinned (sticky, three beats driven by scroll) only when its whole stage fits the small-viewport height minus the header, measured in JS (`measure()`, re-run on resize, on fonts loading and on rotation). Otherwise it flows, and its three beats advance off where the piece sits in the viewport. Nothing pins on a phone; at 820x1180, 1280x720, 1440x900 and 1920x1080 the exhibits that fit pin; HeyMa flows at 1024x768 (it needs 835px of 704).
- **Header:** the mark, a horizontally scrollable icon-only flagship nav (the active item scrolls into view), a 40px mail-icon CTA, and the progress strip. The wordmark appears from 400px, the CTA label ("Briefing") from 600px, short nav names from 900px, full names from 1180px.
- **Hero:** one column; the flagship index is a 2-column grid of tiles (Holocene Auto spans both), never five across below 760px; one primary button per screen, the tour as a text link.
- **Set pieces adapt to their own width**, not the viewport's (`@container piece`), so a pinned panel and a flowing panel use the same layout rules.
- **A 14px floor below 760px.** Nothing a person reads is under 14px on a phone (`--fs-s` in the phone block at the end of `front.css`); tap targets are 44px (Next links, footer links, the brand). Only the step bars and star dots are smaller. On a phone each exhibit reads badge, headline, line, the piece, the three bullets, Next; the gateway stats are 2x2, the HeyMa part cards are compact, the org tiles are 2 up (3 from 500px), and the closing band shows only "1 human" (the four registry counts are in the hero already).
- No horizontal scroll, nothing under the fixed header, nothing cut off; `prefers-reduced-motion` never pins and shows each piece's final state; a reload restores the scroll position.

### The night sky (`site/sky.js`)

The stars are live. `sky.js` is a small, dependency-free canvas module (`window.G33Sky`) that puts two canvases on a host: the host becomes an isolated stacking context, the sky canvas sits at `z-index: -1` behind the SVG city, and a spark canvas sits at `z-index: 1` in front of it, so sparks rise past the buildings. The sky canvas draws, back to front: three parallax star layers (each drifts against the scroll at its own rate, twinkles, leans toward a mouse pointer and streaks briefly on a fast flick), occasional meteors, and a two-layer distant skyline standing on the horizon with a warm horizon glow and windows that switch on and off (it sinks behind the ground line as you scroll). The spark canvas carries sparks that leave lit windows in their own colours and drift up; the pointer pushes them aside.

| Field | Where | What it gets |
|---|---|---|
| Hero | `.hero__art`, bled to the page's right edge and up to the header; dissolves before the copy (beside it on a two-column screen, above it on a phone) | everything: horizon = the SVG ground line; sparks from the flagship and "you" windows (weight 4), the antenna (3), the side buildings' windows (.5) and a third of the lit windows (.35) |
| Skyline strips | every `.ex__sky` under a dark exhibit, bled up into the empty space above the strip | stars, rare meteors, sparks from the strip's lit windows |
| PJangler | `.pj__sky`, horizon = the crane's baseline | a quiet sky, no pointer lean |

The page marks up, the module reads: `data-sky-horizon` on the element whose top edge is the ground, `data-sky-emit="weight"` on a lit window (its computed `fill` is the spark colour). Every colour is a token read inside the host at layout time (`--window-lit`, `--window-working`, `--window-you`, `--facade`, `--facade-edge`, `--stage-rule`), so a `[data-theme]` host re-colours it; a page without `--window-lit` gets no sky rather than a guessed colour. A static page can mount one without JS of its own: `<div data-sky="meteors motes skyline" data-sky-seed="7">` plus `<script src="sky.js">`. `bleed` and `fade` options (four edges, or a function of the host) let a field reach past its box and dissolve at the edges; the fade is a CSS mask, so the compositor does it.

Rules it keeps (the same as `front.js`): geometry is read at mount, on a ResizeObserver of the host, on a viewport resize and when `front.js` `geom()` calls `G33Sky.place()`, never per frame (a sticky host's position is computed from cached geometry); only fields on screen animate (IntersectionObserver), nothing runs in a hidden tab, a calm page (no scroll, pointer settled, no meteor) draws at 30 fps, the spark canvas clears only last frame's box, devicePixelRatio drops with canvas area (3 / 2 / 1.5), and `prefers-reduced-motion` draws one still frame per layout and never animates. Tests: `test_front_sky_is_live_and_tokens_only` (no static stars left, no raw colour in `sky.js`) and, in `TestFront`, `test_night_sky_is_live_where_it_is_seen` and `test_night_sky_is_still_under_reduced_motion`. `G33Sky.stats()` reports what each field is doing.

### The building companion (`site/tower.js`)

The hero's lit building does not stay behind. When the hero's building is under 55% in view it lifts off (a 600ms FLIP from the hero art's body to the bottom-left corner: the sideways move is the quick one and the drop a slow in-out, so it crosses under the header first and then comes down the empty gutter; its windows start half lit, so the lit building dims into the one that is found; reversible, and it comes back to the hero once 70% of it is in view) and rides down the page as a small tower, 56, 84 or 112px wide, in a rounded plate of night sky with a few static stars. Twelve floors of four windows, a roof line, a crane holding the thirteenth floor, a few lobby windows lit at the start. It lights up with what you have read, one authored effect a section, and at the end it flies into the closing building, which then shows the very same lit state. Nothing on the page is told the tower exists except through `front.js` `makeTower()`.

`tower.js` is the reusable half (`window.G33Tower`, plain JS, no libraries, no colour of its own, loaded between `sky.js` and `front.js`). It never learns a section id: the page hands it the floors.

```js
var tw = G33Tower.create({
  floors:  [{ id, target, label, accent, kind, units? }],  // target: a section element or id; accent: a colour token name; kind: one effect
  labels:  { nav, open, hint, tip, list, lit, notYet },    // every word; open (the button's name) and hint (the chip) take {lit} and {of}; tip is shown once
  key:     'front.tower',                                  // sessionStorage key, '' for no memory
  after:   headerEl,                                       // its <nav> goes right after this node: DOM order is tab order
  end:     footerEl,                                       // once this rises into the corner the tower hides (it never sits on the footer)
  origin:  { el: heroSvg, box: [x, y, w, h] },             // where it lifts off from, in the svg's own viewBox units
  dock:    { el: endSvg,  box: [x, y, w, h] },             // where it hands over to
  header:  function () { return 64; },                     // the fixed header's height
  onState: function (snapshot) {}                          // what is lit changed: draw it in your own building
});
tw.measure({ free: px })  tw.place()  tw.rect()  tw.snapshot()  tw.lightYou()  tw.stats()
```

`measure` is called from the page's own layout pass (`front.js` `geom()`) with the room left of the content column (`colLeft() - 12`); `place` re-reads where origin and dock sit. Nothing reads geometry per frame, a flight is arithmetic on `scrollY`, and nothing runs in a hidden tab. `rect()` is the viewport rect it covers, or `null`: Crank's idle chip treats it as occupied. `snapshot()` is `{ cells: { 'f,c': { f, c, t, a } }, reached, lit, of, landed, power, awning, you, acc }`: a pure union of what is lit, which is why the closing building can mirror it. `stats()` is `{ state, size, fits, lit, of, flying, queued, hero, dock }` with `state` one of `off | hero | corner | dock | fly`.

**The floors are manifest data** (`front.companion.floors[]`: `id`, `to` a front anchor, `kind`, `accent` a colour token, `label`). The flagship floors read exactly as the header does. The page order is the lighting order.

| kind | Floor | What lights, in the floor's accent |
|---|---|---|
| `crane` | PJangler | the crane lowers the thirteenth floor onto the roof with a judder, and the seam stays lit |
| `power` | Gateway | the basement power room, with a breaker flicker |
| `wave` | HeyMa | one floor lights left to right like a waveform |
| `shop` | In the store | a ground-floor shopfront and its awning |
| `spark` | Flume | one window that was never lit, with a spark |
| `dawn` | Holocene Auto | a window stays lit; while its section is on screen the plate's sky warms to dawn, with a car and its headlights |
| `fill` | The org chart | one floor per department tile you have seen (twelve), top down, one beat apart however the tiles arrive; neutral lit, never an accent |
| `lift` | Pinned by the lifts | the lift shaft, bottom to top |

Every effect also rings once: a thin ring in the floor's colour over the part it lit grows 1.6x and fades in 600ms (transform and opacity), because at 56px the effects themselves are two to six pixels. The thirteenth floor's "You" window stays dark, outlined in ochre, until `lightYou()` (called by the page's sign-up success) lights it in the tower and in the closing building. Cells are partitioned between effects, so each effect owns its windows and a reload can rebuild the picture from ids alone. If several floors are earned at once (a jump down the page), the older ones are applied silently and the last two play 1100ms apart; effects are held while the tower is still the hero's building or in flight.

**Where it shows.** It floats only if the measured free left gutter fits it: 112px wide if `free >= 136`, else 84px if `free >= 100`, else 56px if `free >= 66`, else not at all, and only if the viewport is tall enough for it. It stands a gutter's width from the column, not at the far edge of a wide screen: `left = max(24 | 16 | 10, free - size - 12)`, written as `--tw-left`, so at 1440px it is 56px wide at 10px from the edge (20px clear of the column) and at 1920px it is 112px wide beside the column. So it shows from 1440px up and never on a phone, a tablet or a laptop-width window, where it would have to cover words. The chip that names it (hover, focus and the first-landing tip) is sized to the same gutter (`--tw-chip-w`, `--tw-chip-x`) and wraps inside it, so it never lands on a word either. The floor list is a menu the visitor opened: it covers what is behind it, and closes on scroll, on Escape, on an outside press and on a jump. It also hides once the footer rises into its corner (`end`), so on a very short window it never sits on the footer links. The closing building carries the state there: after a full read it shows every floor you lit (two panes to each tower window), and its `sr`-only description (`#scene-sum`, `front.companion.summary`) says how many. Docking happens when the closing building is at least 45% on screen; scrolling up undocks it. Nothing of it is on screen, focusable or in the tab order while it is docked, hero or off.

**Keyboard and screen readers.** It is one `<nav aria-label="{companion.nav}">` placed right after the header, so Tab reaches it after the header's controls. The whole tower is one 44px-plus button (`aria-label` "Open the floor list, n of 8 lit": the action, then the count; the chip "Floors lit: n of 8" is drawn on hover and focus, never hover-only, and the first time it lands in a visit the chip says `front.companion.tip` for 3.2 seconds, remembered in `sessionStorage['front.tower.tip']`, never under reduced motion); Enter or ArrowDown opens a floor list above it (`front.companion.list`), one 44px row per floor with an accent dot, its name and "lit" or "not yet". Arrow keys, Home and End move between floors, Escape closes and gives the focus back, Enter on a floor jumps to its section. The row you are on rings its own windows in the tower.

**Memory.** What was read is kept in `sessionStorage['front.tower']` as `{ r: [ids], u: { id: n } }` (`u` counts the org units seen), every call in a try, so a reload brings the floors straight back without replaying, and a new tab starts fresh. With storage blocked it lasts until the page does. If `G33Tower` fails to load, `front.js` falls back to the closing building fully lit, as the page was before the tower.

**Craft.** Only transforms and opacity animate; every colour is a token (the five new ones, `--tower-sky`, `--tower-ring`, `--tower-star`, `--tower-earth`, `--tower-road`, are in `accents.css` with one value each: the tower is a child of `body`, outside every `[data-theme]` band, so a morning value could never apply, and the plate is deliberately one window of night on every section; the label colours are aliases of `--panel` and `--stage-ink`, 4.5:1 and up); nothing shifts layout: the box stays in its corner and a flight is a single transform on it (promoted with `will-change` while it flies), so landing changes nothing and a frame costs no layout, and the aux layer's opacity is its own element's, written only when it changes. Under `prefers-reduced-motion` there is no flight, no judder, no flicker, no dawn: it appears, lights and docks in its final state. The CSS is the `.tw` block in `front.css`, with its own forced-colours lines.

Copy: `front.companion` in `manifest.json` (`nav`, `open`, `hint`, `tip`, `list`, `lit`, `notYet`, `summary`, `summaryLit`, `dock`, `floors[]`), budgets in `FRONT_BUDGETS` as `companion.*`. `{lit}` and `{of}` are the only two new template tokens. Tests: `test_front_companion_schema`, `test_tower_is_a_module_that_knows_no_section`, `test_tower_css_moves_only_transforms_and_opacity_and_is_never_hover_only` (static), and in `TestFront`: `test_tower_floats_in_the_free_gutter_and_never_covers_anything` (twelve scroll stops at 1440 and 1920), `test_tower_never_floats_on_a_phone_or_tablet_but_the_closing_building_carries_the_state`, `test_floors_light_cumulatively_and_a_reload_remembers_them_but_a_new_tab_does_not`, `test_each_floor_lights_its_one_effect_in_its_own_colour`, `test_tower_docks_into_the_closing_building_and_both_show_the_same_windows`, `test_tower_is_still_under_reduced_motion`, `test_keyboard_reaches_the_tower_after_the_header_and_a_floor_jumps_to_its_section`, `test_crank_idle_line_leaves_the_tower_alone`, `test_tower_lifts_off_early_lands_without_a_jump_and_says_what_it_is`, `test_org_floors_light_one_beat_apart_and_the_caption_says_whose_building_it_is`, `test_tower_floor_list_clears_the_header_and_closes_on_scroll`, `test_tower_hides_for_the_footer_on_a_short_window`. `G33Tower.list[0].stats()` reports what it is doing.

### The noticeboard (`front.notices`, `#notices`)

Between the org band and the counts: seven true notes pinned as paper to the dark wall, each one a thing that went wrong or got decided, with the house rule it left behind. The record is `front.notices` (`kicker`, `title`, `line`, `ruleLabel` "House rule since {date}:", `aria`, and `items[7]`; every item has `id`, `on` (ISO), `stamp`, `since`, `title`, `body`, `rule`, `pin`). `pin` is a flagship id and picks the pin colour through `data-acc` (never a `.f-<id>` class: `.note` is already the global mono style, so the markup is `.sheet*`). The form fix is the last note and the only one that wears the wide centred layout at 1000px. Crank's numbers (3,215 submitted, 547 refused) are the manifest's `_counts.crankNudges` and `crankRefused` with their recount commands, and that note's `on` equals `front.countedOn`.

How a sheet looks is a function of its index: `front.js` draws tilt, width, lift, pin position and tape (every third sheet) from a seeded `rng(61 + i * 29)`, so a reload never reshuffles the wall. The phone scales tilt by `--k: .3` (0.6 degrees at most) so the lines stay near level at 360. Hover only straightens a sheet, and only under `(hover: hover)`; nothing is hover-only. Each sheet lands once: sheets below the fold get `.pre`, an IntersectionObserver takes it off with a 110ms stagger, then it unobserves. Under `prefers-reduced-motion` (`html.flat`) there is no `.pre` at all and the wall is final. The paper is a set of tokens in `accents.css` (`--paper`, `--paper-edge`, `--paper-fold`, `--paper-ink`, `--paper-ink-2`, `--paper-rule`, `--paper-tape`, `--paper-shade`), redefined for `[data-theme="morning"]`; ink is 11.9:1, secondary ink 6.7:1 and the rule line 5.8:1 on the night paper, and the browser test asserts 4.5:1 in both themes. Tests: `test_front_notices_schema` (7 items, unique ids, form last, pins are flagships, dates not in the future, no ticket ids or commit hashes), and in `TestFront` `test_noticeboard_is_seven_pinned_notes_that_fit_every_viewport`, `test_noticeboard_ink_is_readable_on_the_paper`, `test_notes_settle_onto_the_wall_once` and `test_noticeboard_and_scene_are_final_and_still_under_reduced_motion`.

### The closing scene (`#end`)

`.end` wraps the counts and the form and is the host of a third sky field (`endField`, seed 55, skyline, meteors, motes 3). The counts are now one oversized ochre numeral ("1 human", `--window-you`, `clamp(150px, 42vw, 300px)` in the display face) over a quiet 14px mono row of the other counts with dot separators; the phone shows only the numeral (the registry counts are in the hero already). Beside the form (above it on a phone, 280px wide; left of it from 900px) stands a small SVG building (`closingArt()`, a 12x8 window grid, a crane with a built lattice, a city block, a ground line marked `data-sky-horizon`, an awning, and a basement power room under the ground). Since the building companion, every window is a dark pane with a lit one over it (`rect.d` and `rect.w[data-f][data-c]`), and the lit ones come from the tower's state: `echo()` in `front.js` lights window (f, 2c) and (f, 2c + 1) for each lit tower cell (f, c), the awning, the power room and the seam from `snapshot().acc`, and writes the `sr`-only `#scene-sum`. A visitor who has read nothing sees only the lobby lit, and the caption is still true: the new floor's window is the dark one. Once they have lit something the caption says whose building it is (`front.companion.dock`: "You lit 8 of 8 floors. One window's still dark. It's yours."), and `lightYou()` replaces it when the sign-up goes through. The 13th floor hangs from the hook (`.lift`, which sways while the scene is on screen) and holds one dark bay window with an ochre outline (`#end-win`, fill `--window-dark`) and a caption, "One window's still dark. It's yours."

On a successful sign-up `lightYou()` lowers the floor (`.is-down`), then 860ms later lights the window (`.is-lit`: it fills with `--window-you`, the halo behind it rises to .26, the window gets `data-sky-emit`, the caption and the svg's aria-label swap to `sceneLit` and `sceneLitAria`) and, if the spark canvas exists, raises `motes` to 36 for 1.5 seconds so sparks rise out of it. A failed submit changes nothing. Under reduced motion there is no sway, no wait pulse and no sparks: the window simply lights. Manifest slots: `front.ask.sceneAria`, `sceneLitAria`, `sceneCaption`, `sceneLit`. Tests: `test_closing_scene_keeps_one_dark_window_and_the_count_is_one_numeral`, `test_signup_lights_the_window_and_a_failure_does_not`, `test_signup_just_lights_the_window_under_reduced_motion`.

### Small delights (`front.delights`)

All of them are manifest copy, none of them is hover-only, and none moves the page.

- **Console greeting** (`console.hi`, `console.line`): a styled `console.log` on load, coloured from the page's own tokens at runtime. It names `/manifest.json` on purpose, which is why `test_no_internal_bookkeeping_in_copy` skips the `console` key.
- **Away tab** (`away`): when the tab is hidden the title becomes "The crane is holding the 13th floor for you". Visible again, it is the active flagship's title (`titles.pjangler`, `gateway`, `heyma`, `flume`, `holocene-auto`, each ending "· 33GOD") or the page title before the first flagship is reached. `syncTitle()` runs on `visibilitychange` and when the active flagship changes.
- **Crank idle line** (`crank`): after 25 seconds without a scroll, pointer, key or touch, a small pill appears at the bottom corner of the screen: "Still there? Crank keeps things moving." Clicking it jumps to the next section (an instant jump under reduced motion); the page never scrolls on its own. It shows at most once per visit (sessionStorage `front.crank`), hides on a scroll of more than 12px, on Escape, or on its close button (the `i-x` icon in the sprite), and it never covers text: `place()` tests per-line text rectangles plus links, buttons and inputs, scanning bottom-left then bottom-right and climbing in 28px steps (`--lift`), and if every spot covers something it stays away. On a crowded phone screen that means it often does not appear (measured: about 35% of positions at 360x780, 60% at 412x915, nearly all on desktop). That is intended. It is also skipped when the counts section is already in the lower 60% of the screen, in a hidden tab, and at the last section.

Tests: `test_front_delights_schema`, `test_front_new_moments_are_never_hover_only_and_never_move_under_reduced_motion`, and in `TestFront` `test_console_greeting_and_tab_titles`, `test_crank_idle_line_speaks_once_never_covers_text_and_never_scrolls_by_itself` and `test_crank_idle_line_can_be_dismissed_and_jumps_at_once_under_reduced_motion`. The anchors `notices` and `end` are listed in `test_front_files_and_links`.

### The briefing form on the front page

It is the same sign-up as the tour's: `forms.js` posts `briefing` to `/_forms/briefing` (see "The briefing form" below), with the honeypot. The words under and after it (`note`, `done`, `sending`, `error`) are tested to equal the tour's `ask` copy, so the two forms promise the same thing.

### Front copy budgets (measured at 360x780)

`tests/test_overnight_site.py` has one budget per front slot (`FRONT_BUDGETS`, with the reason beside each). The ones that bind:

| Slot | Budget | Why |
|---|---|---|
| `hero.title` / `titleTurn` | 16 chars each | the h1 is 41px, one line each in 328px |
| `hero.line` | 160 chars | 4 lines; 5 pushes the tiles off the first screen |
| `hero.primary` / `hero.tour` | 22 / 18 chars | one line each |
| `stat.short` / `stat.n` | 14 / 3 chars | the 2-up fact cell is about 100px |
| `flagship.name` / `tag` | 14 / 34 chars | the tile is about 130px wide |
| `flagship.headline` / `headlineTurn` / `line` | 16 / 44 / 110 chars | 33px h2, 17px lede |
| `shelf.title` / `line` / `stamp` | 44 / 110 / 60 chars | 28px h2, 17px lede, mono 14px note |
| `shelf` card `name` / `pill` / `line` | 14 / 16 / 110 chars | 28px h3 beside a mono 14px pill; 16px text in a 296px card |
| `shelf` card `chips[]` / `offer` / `button` | 34 / 40 / 28 chars | 14px pill, 16px bold offer, a 296px button |
| `chip.text` | 34 chars | one line beside a 36px icon |
| `next.name` | 14 chars | "Next: name" beside the three markers |
| `gw.say`, `hm.part.line`, `fl.role.line` | 90 / 44 / 56 chars | the panel cells at their narrowest |
| `org.name` / `org.dept` | 14 / 24 chars | the tile is 104px wide |
| `well.title` / `ask.title` | 28 chars | two lines |
| `companion.open` / `summary` | 48 / 120 chars | the button's accessible name; the closing building's description, read aloud |
| `companion.hint` / `tip` / `dock` | 24 / 48 / 76 chars | the gutter chip (two short lines in 66px); the once-a-visit tip; the closing building's caption |
| `companion.floor` / `state` | 24 / 8 chars | a 44px floor row: the name and a mono caps "NOT YET" |

Tests: `test_front_shelf_schema` and `test_front_shelf_house_rules` (the shelf), `test_front_record_has_every_slot` (the record has every slot the page reads), `test_front_house_rules` and `test_front_has_no_night_clock` (no "stealth", no "fleet", no night-shaped words, figures dated, staged pieces labelled), `test_front_files_and_links`, and `TestFront` (browser, `OVERNIGHT_LAYOUT=1`).

## What lives where

The tour and the front page share the manifest, the tokens and the design-system bundle. Front-only files:

| Path | What it holds | Who edits it |
|---|---|---|
| `site/index.html` | The front page shell: head, the tour redirect, the icon sprite, `#front`. | Design |
| `site/front.js` | Renders the front page from `manifest.json`'s `front` record; the drawn art, the pin-if-it-fits measuring, the scroll drivers. Plain JS, no libraries. | Design |
| `site/front.css` | Front page styles and the flagship accent tokens. | Design |
| `site/tower.js` | The building companion: `window.G33Tower`, a small dependency-free module that carries the hero's building down the page, lights it with what you have read and docks it into the closing building. It knows no section id; `front.js` hands it the floors from `front.companion`. | Design |
| `site/tour.html` | The 21-section tour (the old front page): the shell, the icon sprite (a copy of `index.html`'s), and the scripts. | Design |
| `site/flow.js`, `site/flow.css` | The phone and small-tablet tour (the "flow" view): `window.OvernightFlow.create(kit)`, called by `overnight.js`, which hands it the staging it shares with the film (`windowStates`, the seating plan, the score). All styles under `.fw`. | Design |
| `site/accents.css` | The flagship and per-part accent tokens, shared by the front page and the tour's flow. Goes upstream into the design system's tokens first. | Design system first, then here |
| `site/fonts/` | The three typefaces, self-hosted and slimmed: `fonts.css` (the `@font-face` rules, same family names as the tokens), hashed `.woff2` files and the OFL text. Written by `build-fonts.py`; never hand-edited. | Tooling |
| `site/404.html` | The page nginx serves for any address that is not a file (see "Hosting"). Self-contained: its own tokens and styles, every link root-absolute. | Design |
| `site/share.jpg`, `favicon.svg`, `favicon.ico`, `apple-touch-icon.png` | The 1200x630 link-preview card and the icons the head points at. | Design |
| `build-fonts.py`, `purge-cdn.sh` | Rebuild the font files; purge Cloudflare's cache for the host. | Tooling |

| Path | What it holds | Who edits it |
|---|---|---|
| `site/manifest.json` | The scene manifest. Every word on the page, one record per beat, plus the staged transcript. | Content |
| `site/score.json` | The scroll score: where each beat sits on the scroll (one major per beat), how long each section takes to play (`body.ms`, `pace`), and the set pieces' timelines and story beats (minors). | Design |
| `site/overnight.js` | Staging: the camera, the seating plan, which window is in which state, the set pieces, and the page's own chrome (the elevator gauge, the next-section caret). No copy, no scroll geometry. | Design |
| `site/score.js` | Scroll offset markers: compiles a score, samples it, and says where the stations are, what one move between two of them looks like (`move`), where you are in the tour (`where`, `Score.watch`) and where a half-dissolved state should finish (`seam`). Page-agnostic. | Design |
| `site/dolly.js` | The scroll playhead: spring smoothing, the timed move a keypress plays (one tween drives playhead and scroll), settle glides, cuts for nav jumps. Page-agnostic. | Design |
| `step-probe.py` | Presses Down through the whole tour (`tour.html`) in a real browser and checks the rests, the timing, the stalls, the caret, the gauge and the arbitration rules. | Tooling |
| `site/overnight.css` | Page layout and set-piece styles. Tokens only, no raw colours. | Design |
| `site/ds/tokens.css` | The Overnight tokens, written out from the design system's `tokens.json`, plus the few base 33GOD values the page uses. | Design system first, then here |
| `site/ds/bundle.js`, `site/ds/bundle.css` | The design system's six components (`window.Overnight`), copied unchanged. | Design system only |
| `site/vendor/` | React 18 UMD, vendored so the page has no CDN dependency. | Nobody |

## Changing the words

Edit `site/manifest.json` and refresh. The page fetches it with `no-cache`, and nginx serves the folder from a live bind mount, so there is no build and no deploy step. Words and pages are never cached without a check (the ETag answers 304); scripts and styles are fresh for five minutes at the edge and in the browser, so after a code edit you want everyone to see at once, run `./purge-cdn.sh`.

Each beat carries design fields (`id`, `act`, `where`, `setPiece`, `covers`) and content fields (`kicker`, `title`, `body`, `tags`, `staged`, `log`, and the per-beat extras under `copy`). `where` is the place name the header shows over “n of N”. `covers` names the components the section is about, by id in `components/<id>.yaml`; a test fails on an id with no record. `staged` is true on illustration (the badge says so); a section with counted numbers says “Real figures · 21 Nov 2026”. Rewriting copy never moves a scene. Where a beat sits on the scroll is `site/score.json` (below).

### Copy budgets

Copy that does not fit its slot pushes the layout under the fixed header (this is how the page broke after the long hand edit). Each budget below was measured in a browser at 1280x720, the binding viewport (stage body is the viewport minus the 81px header). `tests/test_overnight_site.py` enforces them and its failure message names the slot, the count and the measurement.

| Slot | Budget (target) | Why |
|---|---|---|
| `premise.body` (hero lede) | 540 chars, 90 words (aim 60) | the hero column is 561px of 591 at 90 words |
| `premise.title` / `titleTurn` | 14 / 24 chars | keeps the h1 to two lines |
| `premise.kicker` / `copy.secondary` | 80 / 60 chars | one line each |
| caption `body` (every other beat, `thesis` included) | 430 chars, 75 words (aim 55) | 60px clear of the header with a 3-line title |
| `org-chart.body` (shares its column with the quote) | 380 chars, 65 words | quote + source take 120px |
| caption `body` + `aside` | 622 chars | the gateway is the tightest caption shipped |
| caption `kicker` / `title` | 64 / 62 chars | one line / three lines at most |
| `figures[].label` / `n` / `numbers.stamp` | 90 (aim 64) / 3 / 90 chars | the directory column is 187px wide |
| `departments[].line` and `staff[].line` | 80 chars (aim 64) | the cell is 204px, the nameplate 240px; CSS clamps a line to 3 lines |
| `dept` label / entry `name` | 24 / 20 chars | one line |
| `copy.quote` / `quoteSource` | 110 / 80 chars | two lines. Open and close it with curly quotes. |
| `detail` (any entry) | 280 chars (aim 220) | the popover is about 220px wide |
| `site.nav` | 5 labels, 14 chars each | a 6th wraps the header |
| `where` (every beat) | 24 chars | the header's place name |
| department card `figures[].n` / `label` | 4 / 64 chars | numeral column is 62px at 26px type; the label is two lines |
| department card `members[].line` / `role` | 80 / 24 chars | clamped to 2 lines |
| department card `events[].type` / `stamp` | 48 / 90 chars | one mono line / two lines |
| `ask.copy.watch.note` | 200 chars | the line under the 3D Factory button |

House rules the test also pins: no string, file or comment says “stealth” and nothing refers to a night file (`site/nights/` is gone); no string says "fleet" (the FLUME charter bans it; only `copy.quote` may), no leading or trailing space, no double space, no duplicate JSON key.

### The department card

`department.card` is the generic exhibit: any component or group of components gets a section by adding a manifest record and a score major, with no change to `overnight.js`. The record's `copy` holds `exhibit {seats, components, live}` (the window names that work during the section, the registry ids, and whether the figures are counted), `members` (name, role, line), `figures` (n, label, detail), `eventsTitle`, `events` (type, n) and `stamp`. Every other window in the building is dark in an exhibit section; the building leans toward the focus floor. Clock and records and the agents' desk use it today. Bespoke exhibits (the directory, org chart, bus, loop, checklist, pipeline, gateway card, glass) are the same shape one level down: data in `copy`, staging in `overnight.js`.

### The optional `detail` field

Any entry in any list in a beat's `copy` (`departments`, `staff`, `figures`, `parts`, `roles` and any list added later) may carry `detail`: the long form of its short `line` (or `label`). The short text stays on the card; `detail` opens as a popover on hover or keyboard focus (out of flow, so a card never changes size, and it opens upward from the lower half of a list), appears under the nameplate when you hover that component's window in the building, and is listed in full in the log view. Nothing renders unless the field is there, and nothing in `overnight.js` is keyed to a particular list.

### The guard

- A manifest or score that does not parse now shows a readable panel (file, message, line and column, the offending lines with a caret) instead of a blank page. A manifest that parses but has the wrong shape shows a panel too. Saving the fix publishes it.
- `cd 33god-platform && python3 -m pytest tests/test_overnight_site.py` parses every JSON file (duplicate keys fail), checks the manifest's shape, that the score's majors match the beats in order, the budgets above and the house rules. It takes under a second. `OVERNIGHT_LAYOUT=1` also drives the film at three viewports and presses through the whole tour (`TestStepping`, at `?pace=0.2`); needs playwright and chromium, about 2.5 minutes. `tests/overnight_score_check.js` (plain node, run from the same file) checks the stations, moves and elevator readout against the real score. `OVERNIGHT_SITE=<dir>` points it at a copy.
- `?view=flow`, `?view=film` and `?view=log` choose the view. The list view is the tour as a directory: one entry per section, with its real event subjects and no camera. It is no longer a default anywhere: narrow screens and reduced motion open the flow (below), the footer's "Read as list" reaches the list, and its header offers the briefing (on a phone) instead of a button that offers the tour you are on. `?pace=0.25` plays every move four times faster (see "The pace").
- `site.viewSimulation` ("View as 3D simulation") is a link in the header, next to "View as log", to `site.viewSimulationHref` (`https://manual.delo.sh/sandbox/?walk`: the Factory, a live 3D warehouse of 33GOD, in a new tab). It shows in both views. The header makes room for it by dropping the "In Development" status under 1360px wide and the five nav links under 1210px, so the link is the last thing to go. Under 600px (the phone log view) the header has no room, and the same link sits in the footer. The link points at a published `33god.waybill` of the real archive of 20 Nov 2026 (81,003 events from 41 components); to play another day, publish a new waybill and change the one href. The last section's “Open the 3D Factory” button and the hero's second link use the same href (`{site.viewSimulationHref}` in the copy).

## The phone tour (the "flow" view)

`tour.html` opens the flow on screens under 900px wide (a phone, a small tablet held upright) and under `prefers-reduced-motion`; wider screens open the film. `?view=film|flow|log` overrides. It is the same 21 sections and the same manifest, laid out the way the front page is: phone first, one column, every exhibit set inline.

- **Header:** the brand (back to the front page), five icon links (the manifest's `site.nav`, `aria-current` follows the scroll, names show from 880px), a 44px briefing button, and six part-coloured bars that fill as you read. No "Take the tour" button.
- **Each section** reads: a part-coloured icon tile and `NN · where`, the Illustration or Real-figures badge, kicker, a headline whose second sentence is set in the part's colour, a lead (the first sentence or two of `body`), a "More" disclosure for the rest and the `copy.aside`, the exhibit, the component chips, and a "Source and events" disclosure with the section's real event subjects (`b.log`). Nothing is dropped: the disclosures are native `<details>`, so every word is on the page and in the accessibility tree. A new part opens with a tinted band carrying the part statement.
- **Colour:** one accent per part (Arrival and Staff ink, Bylaws lake, Platform moss, Work violet, Voice rose, Ask ochre), and a flagship's own accent where it has one (PJangler, Gateway, HeyMa, Flume, Holocene Auto). `data-acc` on a section sets `--acc`/`--acc-soft`; the tokens are in `accents.css`.
- **Exhibits are staged by the film's own code.** `flow.js` reads `SC.minor(...)` and `windowStates(...)` at the section's own progress `q`, so the building, the gateway's pools, the checklist, the call, the transcript and the staff roll show the same beats the film does. Their sizes come from container queries (`@container piece`), so a tablet's half column and a phone's full column each get a fitted layout. Event subjects are chips that wrap after every dot (`bloodbank.evt.agent.hook.updated` never scrolls sideways).
- **Pinning is measured, never assumed.** A section whose exhibit plays through a timeline pins only if its whole stage (with every disclosure closed) fits the small-viewport height minus the header (`100svh` probe, measured in JS, re-measured on resize, rotation, fonts loading and a disclosure opening); then it holds still for 45svh of scroll and its beats advance off that. Otherwise it flows, and its beats advance off where the exhibit sits in the viewport (reveal from 85% of the screen to 45% of the way up). A 640px-tall phone pins nothing; a 915px phone pins the short stages; a tablet pins most. Static sections (numbers, org chart, the two departments, the ask) just flow.
- **Reduced motion** never pins and shows every final state (`q = 1`); the page opens the flow there on any width.
- **Floors:** nothing readable under 14px (the design system's nameplate is lifted to 14px inside `.fw`), 44px targets (nav, button, disclosures, chips), 16px type in the briefing field (no iOS zoom), safe-area insets (`viewport-fit=cover`), no sideways scroll. Words and strings: `site.flow` in the manifest (home, front, more, source, transcript, staffHint, skip).
- **Tests:** `TestFlow` in `tests/test_overnight_site.py` (`OVERNIGHT_LAYOUT=1`): the view choice by width, no sideways scroll or console errors at 360x640, 360x780, 390x844, 412x915 and 768x1024, nothing under the header on every jump, the 14px/44px floors with every disclosure open, pin-only-if-it-fits, beats advancing with scroll, every manifest word present, reduced motion, the form and the reload. `step-probe.py` and `scroll-probe.py` drive the film and still run at desktop size.

## The score: scroll offset markers

`site/score.json` cuts the page's scroll into markers, each with a `start` and an `end`. The format is documented at the top of `site/score.js`, which knows nothing about this page: any scroll-driven page can compile a score.

- **Major**: a section. One per beat here, ids in manifest order (the page refuses a score that does not match). Inside a major the stage is pinned, so every px of scroll between `start` and `end` advances that beat's exhibit. A major has an `in` (an act statement, on beats that open an act), a body (the set piece's own timeline, `q`) and an `out` (the camera travel to the next beat), each with a curve. `start`/`end` are vh from the top of the film, times `scale` (0.8, the old `PACE`). `land` is where a reader who scrubbed into the beat comes to rest, and where a nav link cuts to.
- **Minor**: a timeline inside a major's body, with optional story beats (`beats`, or `steps` for N evenly spaced ones, `"@staff"` style counts read from the copy). A minor is no stop. It is the speed profile of its section: the tween eases into each beat and holds near it (`dwell`) without resting there. Its `curve` shapes the value between two beats (`"smoothstep"`, `"elevator"`, `"cubic-bezier(...)"`, or `{ "in": 0.6, "out": 0.3 }` for how hard it pulls away and how softly it lands). Staging reads thresholds from the score (`SC.minor(...)`, `SC.beatQ(...)`), never copies them, so moving a beat in `score.json` moves what happens there.
- **Scored set pieces**: the staff roll, the loop, the transcript glass (Pilot's tickets, Wax's push-in, Voice-ID's speakers, Jev's judgments), Skillex shipping, the PJangler checklist, the gateway's switch and scout, HeyMa's call, the Flume pipeline and the car's standup. Everything else in a beat still scrubs freely off `q`.

## How the tour runs

- **Press Down.** One press of Down (also Space, Page Down, or a click on the caret) plays one section: the camera travel out of the one you are in, the act statement if the next one opens an act, and the whole of the next section's exhibit, as one continuous move. When that section's content is done it stops, the caret appears, and nothing happens until you press again. 21 sections, 21 presses, about two and a half minutes. Up, Page Up and Shift+Space go back one section, a little faster. Home and End cut. Nav links cut to a beat's landing; Down then plays the rest of that section.
- **The camera and every exhibit are read off one playhead** (`site/dolly.js`). A move drives the playhead and the scroll position together, so the scrollbar travels with the film. When you scroll instead, a critically damped spring pulls the playhead toward the scroll position, so wheel notches, trackpad flicks and the scrollbar all play as one continuous move that eases in and out. `scroll-probe.py` measures that: 60 notches give 405 moving frames of 407 (it was 60 of 636 before the spring).
- **Scrolling stays free.** Wheel, touch and the scrollbar scrub the film like a video. Stop mid-section and it stays where you stopped: no automatic glide, so no tiny stops. Stop inside a camera travel or an act statement's handover (a half-dissolved state) and the dolly finishes it the way you were going: forward to the next section's landing, or back to the station behind. That is the only automatic move, takes about half a second, and is a rest, not a station: no caret. Any wheel, touch or scrollbar input mid-move hands control straight back at the playhead.
- **A held key plays one section.** Every auto-repeat is swallowed: release and press again. The same key again mid-move fast-forwards what is left once (4x); more presses are ignored, so nothing queues the next section. The other direction mid-move turns around to the station behind. Focus in the briefing form keeps its keys, and Space on a focused button is its click.
- **The elevator** on the left edge is a thin shaft with a small car: 0% at the top floor, 100% at the ground. A floor is a station (the top, then the end of each section; the four part openings have a longer tick). The car's ground bar sits on the building's ground line. It is a `progressbar` (`aria-valuenow`, `aria-valuetext` "Section 7 of 22"), faint, and not shown in the list view or under 900px.
- **The caret** at the bottom centre is a thin, gently bobbing chevron and a real button ("Next section"). It shows only when the film is at rest on a station that has a next one: hidden while moving, while scrubbing between stations and at the very end. It stays on a tablet-width film (760 to 900px, where there is no Down key). It is hidden by opacity, not removed, so a keyboard user who pressed it keeps focus through the move and can press again. It never covers copy (`TestStepping` checks every station at 1280, 1440 and 820 wide). The bob stops under `prefers-reduced-motion`, where a press cuts to the station instead of playing the move.
- `score.js` and `dolly.js` have no dependencies and know nothing about this page. Any score-driven page gets the same: `Score.compile(spec)`, then `Dolly.create({ onFrame, move: score.move, seam: score.seam, origin })` for stepping, `Score.watch(score, cb)` for `{ progress, station, ready, moving }` (the elevator's reading and the "section done" signal), and `dolly.step(dir)` for a button. Details are at the top of each file.
- **The building** is 12 floors of 8 windows: 96 seats. 80 are first-party components in the registry count (21 Nov 2026), one is yours and one is the seat Flume fills, which leaves 14 dark. PJangler builds a 13th floor. In an exhibit section the focus windows work and the rest are dark; elsewhere the building is lit.
- **One cut**, from the building to the car, at Holocene Auto.
- **Read as list** shows the same tour as one directory entry per beat. It is reached from the header (wide screens) or the flow's footer; see "The phone tour".
- **Crank**: leave the film at rest for 20 seconds and one line appears in the strip under the ground line, beside the caret, where no copy ever sits.
- **Your place is in the URL.** Resting on a station writes the beat to the hash (`#pjangler`); a nav link or the briefing link does too, and the top clears it. A reload, or a shared `/#pjangler`, comes back there: the same station if this tab rested on it (kept in `sessionStorage`), else the beat's landing. The browser's own scroll restoration is off (`history.scrollRestoration = 'manual'`) so it does not fight that. Mid-body scrubbing is not saved: the hash is the last place you rested.

## The pace

A **station** is a resting place. There is exactly one per major, where its content is done (the end of its body, before its camera travel out), plus the very top: 22 stations, 21 moves. Nothing is derived by hand; `site/score.json` only says how long a section takes and where nothing happens. A **move** is one press: from the station you are on to the next. `score.move` samples the timeline of that stretch, smooths its speed, ramps it up from rest and down to rest (so every move starts and ends at zero speed, even one that starts mid-section), and hands the dolly one ease. The minors are the speed profile inside it: between two story beats the tween eases (`dwell`), so it slows toward a beat, lingers, and moves on, never stopping.

Every field is optional; units are milliseconds unless it says a share. A field on a major overrides the same one under `defaults`.

| Field | Meaning | Default |
|---|---|---|
| `defaults.body.ms`, major `body.ms` | How long the section's body (its exhibit) takes. Raised to fit if a stepped minor would get under `perStep` ms a step. | 5000 |
| `defaults.body.perStep` | Floor for a stepped minor: `steps x perStep` ms. Adding a staff entry never turns the roll into a blur. | 650 |
| `body.play` | `["30%", "95%"]`: the share of the body in which the exhibit really changes. Before and after it the tween rushes (`pace.rush` x), so dead air is not played. Measured per exhibit; re-check it if you re-time an `rv()` in `overnight.js`. | whole body |
| `out.ms` | The camera travel into the next section, when stepping. Eased as the travel's `timing`, else linear if its `curve` already shapes the picture (so it is not eased twice), else smoothstep. | 1400 |
| `out.settleMs` | The glide when a reader stops inside that travel (not a step). | 300 + 500 per screen |
| `in.ms`, `in.hold` | An act statement: the time from its landing to the start of the body, and how long the statement stands still to be read. The hold is time inside a move, not a stop. | 900, 1800 |
| minor `dwell` | 0 to 1: how hard the tween eases into and out of each beat (speed at a beat is `1 - dwell` of the average). 0 where the minor's own `curve` already shapes the value. | `pace.dwell` (0.5) |
| minor `timing` | A curve for the stretch between two beats, instead of `dwell`. | |
| minor `pace: false` | The minor adds no beats to the profile (the glass, a window opening). Replaces `glide: false`. | |
| `pace.back` | A move back takes this share of the forward time. | 0.55 |
| `pace.launch`, `pace.settle`, `pace.smooth` | Ramp up, ramp down, and the window that smooths the speed, in ms. | 280, 420, 200 |
| `pace.rush` | Speed through a body's dead stretches. | 5 |
| `pace.reach` | Share of the viewport height within which you count as being on a station. | 0.03 |
| `pace.min` | No move is shorter than this. | 450 |

`?pace=0.25` multiplies every time by 0.25 (the tests use 0.2; try 0.8 if the tour feels slow). Per section the defaults come to 2.6 to 16.4 seconds (the staff roll is longest, at 0.68s a person; the part statements stand for 2.7s); the whole tour is about 158 seconds. `node tests/overnight_score_check.js --json` prints the table for any edit.

## Real versus illustrated

| Element | State |
|---|---|
| Component names and their one-liners | Real, from the registry (`33god-platform/components/*.yaml`) |
| The lobby numbers (80, 13, 226, 300, 1) | Real, counted 21 Nov 2026; each carries its source in `detail` |
| Department card figures and event counts | Real, counted 21 Nov 2026 over the 7 days to that date; the card's stamp says so |
| Event subjects | Real, from the Bloodbank contract |
| Window activity in the building | Illustration. Which windows light for a section is staged. |
| Transcript words, speaker names, the translated call | Illustration, written for the page, and the badge says so |
| The Gateway card's dry pool and new pool | Illustration (the router, roles, pools and counts are real; which pool runs dry is staged) |
| The briefing form | Lights your window and stores nothing. It says so under the field. |
| “Open the 3D Factory” | The real archive of 20 Nov 2026, played in the Factory at `manual.delo.sh` |

Counting rule: a number that is not in the repo or a dated query does not go on the page. Re-count and re-date a figure when you touch it.

## Not built yet

Sound. Keyboard stepping per flagship (Down jumps a beat) is not built on the front page.

## Preview locally

```bash
cd site && python3 -m http.server 8765   # then open http://localhost:8765
```

## Hosting

A saved file is the deploy. The path from the git working tree to a visitor:

```
33god-platform/overnight/site/   (bind mount, read-only)
  -> 33god-web   nginx:alpine, conf mounted over conf.d/default.conf
  -> Traefik     router god33, headers middleware god33-noindex
  -> cloudflared the *.delo.sh tunnel
  -> Cloudflare  the delo.sh zone, with a Cache Rule for this host
  -> visitor
```

- **Origin (`~/docker/stacks/websites/33god/`).** `compose.yml` mounts `site/` at `/usr/share/nginx/html` and `nginx/default.conf` over the stock server block (a git repo rooted at `~/docker`; after editing the conf, `docker compose restart` in that folder: a single-file bind mount keeps the old inode, so `nginx -s reload` alone never sees the edit). The conf turns gzip on for text types, `server_tokens off`, serves `404.html` for any address that is not a file (`error_page 404`, `internal`), and sets `Cache-Control` by type: `html` and `json` `no-cache` (revalidated; the ETag answers 304, so live edits show on refresh), `js` and `css` `public, max-age=300, stale-while-revalidate=86400`, `/fonts/*.woff2` `public, max-age=31536000, immutable` (file names carry a content hash; `fonts.css` itself, which names them, follows the css rule), icons and images one day.
- **Traefik.** Router `god33` for `Host(33god.delo.sh)` with one headers middleware, `god33-noindex`: `X-Robots-Tag: noindex, nofollow` while 33GOD is In Development, plus HSTS (`stsSeconds` 31536000, no preload: this host is not the whole domain).
- **Cloudflare.** The delo.sh zone's Browser Cache TTL used to stamp `max-age=14400` on every js and css file and hold it at the edge, so a code edit reached visitors hours late while the manifest arrived at once. A Cache Rule scoped to `http.host eq "33god.delo.sh"` (ruleset `http_request_cache_settings`) sets browser TTL and edge TTL to "respect origin", so the headers above are what everyone gets. Html and json are not cached at the edge (`cf-cache-status: DYNAMIC`); js, css, fonts and images are, for as long as the origin says. Cloudflare compresses at the edge (br or zstd) and also injects its Web Analytics beacon and a managed `robots.txt` that this repo does not hold.
- **Purge.** `./purge-cdn.sh` (this folder) purges the cache for the host by hostname, and falls back to purging every file under `site/` by URL (`--files` does that directly, `--dry-run` shows what it would send). It reads the zone id and the account's global API key from DeLoSecrets (`op://DeLoSecrets/Cloudflare`) and writes nothing to disk. Run it after a code, style or image change you want everyone to see at once; a manifest edit never needs it.
- **Measuring.** On big-chungus `/etc/hosts` pins `33god.delo.sh` to 127.0.0.1, so a plain `curl` or browser here skips Cloudflare and sees the origin. To see what a visitor sees: `curl -sI --resolve 33god.delo.sh:443:104.21.73.142 https://33god.delo.sh/front.js`.

### Fonts

The page used to load five full variable fonts from Google (369 KB, 78% of the first load, requested only after the hero was drawn). `site/fonts/` holds slimmed copies of the same three families (Newsreader, Atkinson Hyperlegible Next, Atkinson Hyperlegible Mono; SIL OFL, text in `fonts/LICENSE.txt`), declared in `fonts/fonts.css` under the same family names the tokens use, `font-display: swap`, and not preloaded (preloading two of them made first paint slower on slow 4G in the measurement). `python3 build-fonts.py` rebuilds them from the OFL sources in github.com/google/fonts: weights pinned to what the CSS uses (Atkinson 400 to 700; Newsreader at 400 with its optical-size axis kept whole), and each face split by `unicode-range` into the glyphs the pages draw (about 126 KB for all five faces) and a "-more" file (the rest of Latin-1, punctuation) that is fetched only if a page ever needs a character from it. The trade: the tour's display weights 360 and 380 draw at 400, because keeping a weight range cost three times the bytes. None of these faces has arrows, check marks or the four-point star, so those characters (the `→` in a few lines) draw from the system's fallback, as they did with Google's files. If a CSS weight outside a face's range is added, `test_fonts_are_self_hosted_and_named_like_the_tokens` fails.

### The head

Both pages carry a share card (`og:*`, `twitter:card` `summary_large_image`, `share.jpg` at 1200x630, under 120 KB, a shot of the live hero without the header), a canonical URL, the icons, `color-scheme: dark`, and an inline `<style>html{background:#141714}</style>`: the one raw colour outside a token block, so the first paint is the page's own ground and not the browser's white (a test pins it to `--stage-ground`). The manifest is requested from an inline script in the head (`window.__m` on the front page, `window.__pre` for the manifest and score on the tour), before any script has downloaded; `front.js` and the tour's `getJSON` take that promise over once. The 404 reads "No such floor." with a crane, a floor that is not yet set down and one lit window that blinks slowly (still under reduced motion).

## The briefing form

The briefing form ("Tell me when it opens"; the header CTA "Join the briefing list") is a real sign-up. `site/forms.js` posts it to `/_forms/briefing` on the page's own origin; Traefik sends `/_forms/*` on every `*.delo.sh` host to the one `form-intake` service (`33god-platform/form-intake`, README there), which stores the address in SQLite and then publishes `bloodbank.messaging.webform.received` (the ntfy router pushes it). Read the sign-ups with `python3 33god-platform/form-intake/form_intake.py list --form briefing`. Any other page gets a form the same way: load `forms.js` and call `G33Forms.submit('<form>', {email: ...})`.
