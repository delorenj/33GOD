"""Guard for the 33GOD component tour (overnight/site, served live at 33god.delo.sh).

The page reads its words from manifest.json and its scroll geometry from score.json, with no build step,
so a hand edit goes live the moment it is saved. These tests catch the three ways an edit breaks it:

  1. a file that does not parse (an invalid "\\." escape once blanked the whole page),
  2. a file that parses but does not match (score majors vs manifest beats, missing copy the JS reads),
  3. copy that overflows its slot (budgets measured in a real browser, see BUDGETS).

Run:      cd 33god-platform && python3 -m pytest tests/test_overnight_site.py -q
Browser:  OVERNIGHT_LAYOUT=1 python3 -m pytest tests/test_overnight_site.py -q -k Layout   (needs playwright + chromium)
Point at a copy of the site (to prove the guard catches a break): OVERNIGHT_SITE=/tmp/copy-of-site
"""
from __future__ import annotations

import datetime
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

SITE = Path(os.environ.get("OVERNIGHT_SITE") or Path(__file__).resolve().parents[1] / "overnight" / "site")


# ---------------------------------------------------------------- loading, with file:line:col errors

def _no_dupes(pairs):
    seen = {}
    for k, v in pairs:
        if k in seen:
            raise ValueError(f"duplicate key {k!r} (the last one silently wins)")
        seen[k] = v
    return dict(pairs)


def load(path: Path):
    text = path.read_text(encoding="utf-8")
    try:
        return json.loads(text, object_pairs_hook=_no_dupes)
    except json.JSONDecodeError as e:
        rows = text.split("\n")
        lo, hi = max(1, e.lineno - 1), min(len(rows), e.lineno + 1)
        excerpt = []
        for n in range(lo, hi + 1):
            excerpt.append(f"{n:>5} | {rows[n - 1][:200]}")
            if n == e.lineno:
                excerpt.append(" " * (8 + max(0, e.colno - 1)) + "^")
        raise AssertionError(f"{path.name} does not parse: {e.msg} (line {e.lineno}, column {e.colno})\n" + "\n".join(excerpt)) from None
    except ValueError as e:
        raise AssertionError(f"{path.name}: {e}") from None


def manifest():
    return load(SITE / "manifest.json")


def score():
    return load(SITE / "score.json")


def beat(M, bid):
    return next(b for b in M["beats"] if b["id"] == bid)


def walk(x, path=""):
    """Every (path, value) leaf string in the manifest."""
    if isinstance(x, str):
        yield path, x
    elif isinstance(x, dict):
        for k, v in x.items():
            yield from walk(v, f"{path}.{k}" if path else k)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            yield from walk(v, f"{path}[{i}]")


# ---------------------------------------------------------------- 1. every JSON parses

def test_every_json_parses():
    files = sorted(SITE.rglob("*.json"))
    assert {f.name for f in files} >= {"manifest.json", "score.json"}
    for f in files:
        load(f)


def test_no_night_story_left():
    """The page was a night story until 21 Nov 2026. No night file, no night code and no 'stealth' claim may come back."""
    assert not (SITE / "nights").exists(), "site/nights/ is gone: the page tells no night story"
    pat = re.compile(r"stealth|nights/|night=|33god\.night|waybill night", re.I)
    for f in sorted(SITE.rglob("*")):
        if f.is_file() and f.suffix in {".html", ".js", ".css", ".json"} and "vendor" not in f.parts:
            for n, line in enumerate(f.read_text(encoding="utf-8", errors="ignore").split("\n"), 1):
                m = pat.search(line)
                assert not m, f"{f.relative_to(SITE)}:{n}: {m.group(0)!r} (the stage is 'In Development'; there is no night file)"


def test_log_subjects_are_real_bus_subjects():
    """The bus section's tape and every card show `bloodbank.evt.<domain>...`; the list view must spell them the same way."""
    for b in manifest()["beats"]:
        for l in b["log"]:
            assert l["subject"].startswith("bloodbank.evt."), f"{b['id']}: log subject {l['subject']!r} is not the real bus subject"


def test_no_internal_bookkeeping_in_copy():
    """Visitors read hover popovers and the list view: no file paths, CLI names or 'the card still says' notes."""
    pat = re.compile(r"~/|\.yaml|\.json|atlas/|schemas/|all-skills|hindsight bank|still says|\bregistry card\b", re.I)
    def walk(x, path):
        if isinstance(x, str):
            m = pat.search(x)
            assert not m, f"{path}: {m.group(0)!r} is bookkeeping, not copy: {x[:80]!r}"
        elif isinstance(x, list):
            for i, v in enumerate(x):
                walk(v, f"{path}[{i}]")
        elif isinstance(x, dict):
            for k, v in x.items():
                # front.delights.console is the greeting a developer sees in the browser console: it names /manifest.json on purpose
                if k not in ("viewSimulationHref", "href", "_readme", "_counts", "console"):
                    walk(v, f"{path}.{k}")
    walk({k: v for k, v in manifest().items() if k != "transcript"}, "manifest")


# ---------------------------------------------------------------- 2. shape: what the JS dereferences

def test_manifest_shape():
    M = manifest()
    for k in ("site", "acts", "beats", "transcript", "nameplates"):
        assert k in M, f"manifest.json: missing {k}"
    ids = [b["id"] for b in M["beats"]]
    assert len(ids) == len(set(ids)), "duplicate beat ids"
    for b in M["beats"]:
        i = b["id"]
        assert re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", i), f"{i}: id is not kebab-case"
        assert isinstance(b.get("where"), str) and b["where"], f"{i}: where (the header names the place)"
        assert b["act"] in M["acts"], f"{i}: act {b['act']!r} is not in acts"
        for k in ("kicker", "title", "body"):
            assert isinstance(b.get(k), str), f"{i}: {k} must be a string"
        assert isinstance(b.get("tags"), list), f"{i}: tags"
        assert isinstance(b.get("log"), list) and b["log"], f"{i}: log needs at least one line (the log view shows only this)"
        for l in b["log"]:
            assert isinstance(l.get("subject"), str) and isinstance(l.get("note"), str), f"{i}: log line needs subject and note"
        if "interlude" in b:
            assert b["interlude"].get("kicker") and b["interlude"].get("line"), f"{i}: interlude needs kicker and line"
    for n in M["site"]["nav"]:
        assert n["beat"] in ids, f"nav {n['label']!r} points at missing beat {n['beat']}"
    c = lambda bid: beat(M, bid)["copy"]  # noqa: E731
    for s in c("staff")["staff"]:
        assert s.get("name") and s.get("line"), f"staff entry needs name and line: {s}"
    for d in c("org-chart")["departments"]:
        assert d.get("dept") and d.get("name") and d.get("line"), f"department needs dept, name, line: {d}"
    assert c("org-chart")["you"].get("label") and c("org-chart")["you"].get("line")
    for f in c("numbers")["figures"]:
        assert f.get("n") and f.get("label"), f"figure needs n and label: {f}"
    assert c("numbers")["stamp"]
    for bid, k in (("pjangler", "checklist"), ("flume", "pipeline"), ("holocene-auto", "standup"), ("runs-on-itself", "steps")):
        assert c(bid)[k], f"{bid}.copy.{k}"
    for k in ("speakers", "judgments", "tickets", "lines"):
        assert M["transcript"][k], f"transcript.{k}"
    assert M["site"]["status"] == "In Development", "the stage is In Development"
    for b in M["beats"]:
        if b["setPiece"] == "department.card":
            cc = b["copy"]
            ex = cc["exhibit"]
            assert ex["seats"] and ex["components"], f"{b['id']}: exhibit needs seats and components"
            for m in cc["members"]:
                assert m.get("name") and m.get("role") and m.get("line"), f"{b['id']}: member needs name, role, line: {m}"
            for f in cc["figures"]:
                assert f.get("n") and f.get("label") and f.get("detail"), f"{b['id']}: figure needs n, label, detail: {f}"
            for e in cc["events"]:
                assert e.get("type") and e.get("n"), f"{b['id']}: event needs type and n: {e}"
            assert cc["stamp"] and cc["eventsTitle"]
    # Every component the tour names is in the registry (components/<id>.yaml); "registry" is the registry itself.
    reg = Path(__file__).resolve().parents[1] / "components"
    for b in M["beats"]:
        named = list(b.get("covers") or []) + list((b.get("copy", {}).get("exhibit") or {}).get("components", []))
        for cid in named:
            assert cid == "registry" or (reg / f"{cid}.yaml").exists(), f"{b['id']}: component {cid!r} has no record in components/"
    # Regression pin: the thesis beat sits between the hero and the numbers.
    assert ids.index("premise") + 1 == ids.index("thesis") == ids.index("numbers") - 1, "thesis must sit between premise and numbers"


def test_score_matches_manifest():
    M, S = manifest(), score()
    mids, sids = [b["id"] for b in M["beats"]], [m["id"] for m in S["majors"]]
    if mids != sids:
        k = next((i for i, (a, b) in enumerate(zip(mids, sids)) if a != b), min(len(mids), len(sids)))
        pytest.fail(f"score.json majors differ from manifest beats at index {k}: manifest {mids[k] if k < len(mids) else None!r}, score {sids[k] if k < len(sids) else None!r}")
    prev_end = None
    for m in S["majors"]:
        assert m["end"] > m["start"], f"{m['id']}: end <= start"
        if prev_end is not None:
            assert m["start"] == prev_end, f"{m['id']}: starts at {m['start']}, previous major ends at {prev_end}"
        prev_end = m["end"]
        b = beat(M, m["id"])
        assert ("interlude" in b) == bool((m.get("in") or {}).get("len")), f"{m['id']}: manifest interlude and score `in` must agree"
    assert "scale" in S and "defaults" in S
    counts = {
        "staff": len(beat(M, "staff")["copy"]["staff"]), "loop": len(beat(M, "runs-on-itself")["copy"]["steps"]),
        "checklist": len(beat(M, "pjangler")["copy"]["checklist"]), "pipeline": len(beat(M, "flume")["copy"]["pipeline"]),
        "standup": len(beat(M, "holocene-auto")["copy"]["standup"]), "speakers": len(M["transcript"]["speakers"]),
        "judgments": len(M["transcript"]["judgments"]), "tickets": len(M["transcript"]["tickets"]),
    }
    for m in S["majors"]:
        for mi in m.get("minors", []):
            st = mi.get("steps")
            if isinstance(st, str):
                assert st.startswith("@") and st[1:] in counts, f"{m['id']}.{mi['id']}: unknown count {st}"
                assert counts[st[1:]] > 0, f"{m['id']}.{mi['id']}: {st} resolves to 0"


# ---------------------------------------------------------------- 3. copy budgets (measured, 1280x720 is the binding viewport)

# Stage body is the viewport minus the 81px header: 639 / 779 / 999 px at 1280x720 / 1440x860 / 1920x1080.
# Each row: slot, max chars, max words (None = no limit), the measurement behind it.
BUDGETS = {
    "premise.body": (540, 90, "hero column is 561px of 591 available at 90 words, 1280x720; 120 words overflows (641 of 639)"),
    "premise.title": (14, None, "h1 clamp(46px,6.3vw,112px): 'You go home.' + turn must stay 2 lines (155px at 1280x720)"),
    "premise.titleTurn": (24, None, "a 30-char turn wraps to 3 lines (+77px)"),
    "premise.kicker": (80, None, "11px uppercase, about 90 chars a line in the 685px hero column"),
    "premise.secondary": (60, None, "link beside the CTA; longer wraps and adds 24px"),
    "caption.body": (430, 75, "460px column, 18px/28.8px; 75 words leaves 60px under the header with a 3-line title"),
    "org-chart.body": (380, 65, "quote + source share the column; 75 words leaves 40px, 90 words 11px at 1280x720"),
    "caption.body+aside": (622, None, "gateway is 621 chars (405 + 216) and sits 36px under the header at 1280x720: the accepted tightest caption"),
    "caption.kicker": (64, None, "20px italic display, one line up to 60 chars in the 461px column"),
    "caption.title": (62, None, "h2 clamp(28px,3.4vw,48px): 55 chars is 3 lines, 64+ is 4"),
    "figure.label": (90, None, "directory label column 187px at 1280, 15px/22px; 100 chars is 5 lines and 29px under the header"),
    "figure.n": (3, None, "display numeral column is 100px at 52px type; '2026' overflows into the label"),
    "numbers.stamp": (90, None, "13px/18px under the last row in a 303px column"),
    "department.line": (80, None, "cell is 204px at 1280, 13px/18px; 100 chars is 4 lines and 16px under the header, 130 pushes the YOU row under the nav"),
    "department.dept": (24, None, "11px uppercase eyebrow in a 196px cell"),
    "entry.name": (20, None, "mono 12px uppercase instrument"),
    "quote": (110, None, "blockquote is 444px wide at 1280: more than 110 chars is 3 lines"),
    "quoteSource": (80, None, "eyebrow, 2 lines at 80 chars"),
    "staff.line": (80, None, "nameplate is 240px wide; 90 chars leaves 11px above the viewport bottom at 1280x720, 120 runs off"),
    "detail": (280, None, "popover is cell width + 16px (about 220px); 280 chars is about 9 lines"),
    "nav.label": (14, None, "5 nav labels share the header with the chip and the simulation link; each label <= 14 chars"),
    "where": (24, None, "the header's place name sits left of the 'n of N' count"),
    "dept.figure.n": (4, None, "department card numeral column is 62px at 26px type; '1.4M' fits, '12.4M' does not"),
    "dept.figure.label": (64, None, "department card label is 2 lines in the 14px column beside the numeral"),
    "dept.member.line": (80, None, "member row is clamped to 2 lines at 13px/18px"),
    "dept.member.role": (24, None, "eyebrow beside the member name"),
    "dept.event.type": (48, None, "mono 11px subject in the events list, one line"),
    "dept.stamp": (90, None, "13px/18px under the card"),
    "ask.watch.note": (200, None, "the line under the 'Open the 3D Factory' button"),
}
GENERIC_SKIP = {"premise", "org-chart", "numbers", "staff", "ask"}


def _items(M):
    """(slot, where, text) for every budgeted string."""
    out = []
    p = beat(M, "premise")
    out += [("premise.body", "premise.body", p["body"]), ("premise.title", "premise.title", p["title"]),
            ("premise.titleTurn", "premise.titleTurn", p["titleTurn"]), ("premise.kicker", "premise.kicker", p["kicker"]),
            ("premise.secondary", "premise.copy.secondary", p["copy"]["secondary"])]
    for b in M["beats"]:
        i, c = b["id"], b.get("copy", {})
        if i not in GENERIC_SKIP and b["body"]:
            out.append(("caption.body", f"{i}.body", b["body"]))
        if i == "org-chart":
            out.append(("org-chart.body", f"{i}.body", b["body"]))
        if i not in GENERIC_SKIP and b["body"]:
            extra = c.get("aside", "")
            out.append(("caption.body+aside", f"{i}.body+aside", b["body"] + extra))
        if i != "premise":
            if b["kicker"]:
                out.append(("caption.kicker", f"{i}.kicker", b["kicker"]))
            out.append(("caption.title", f"{i}.title", b["title"]))
    n = beat(M, "numbers")["copy"]
    for k, f in enumerate(n["figures"]):
        out += [("figure.label", f"numbers.figures[{k}].label", f["label"]), ("figure.n", f"numbers.figures[{k}].n", f["n"])]
    out.append(("numbers.stamp", "numbers.stamp", n["stamp"]))
    oc = beat(M, "org-chart")["copy"]
    for d in oc["departments"]:
        out += [("department.line", f"{d['name']}.line", d["line"]), ("department.dept", f"{d['name']}.dept", d["dept"]),
                ("entry.name", f"{d['name']}.name", d["name"])]
    out += [("quote", "org-chart.quote", oc["quote"]), ("quoteSource", "org-chart.quoteSource", oc["quoteSource"])]
    for s in beat(M, "staff")["copy"]["staff"]:
        out += [("staff.line", f"staff {s['name']}.line", s["line"]), ("entry.name", f"staff {s['name']}.name", s["name"])]
    for b in M["beats"]:
        out.append(("where", f"{b['id']}.where", b["where"]))
        if b["setPiece"] == "department.card":
            cc = b["copy"]
            for k, f in enumerate(cc["figures"]):
                out += [("dept.figure.n", f"{b['id']}.figures[{k}].n", f["n"]), ("dept.figure.label", f"{b['id']}.figures[{k}].label", f["label"])]
            for m in cc["members"]:
                out += [("dept.member.line", f"{b['id']}.{m['name']}.line", m["line"]), ("dept.member.role", f"{b['id']}.{m['name']}.role", m["role"]),
                        ("entry.name", f"{b['id']}.{m['name']}.name", m["name"])]
            for e in cc["events"]:
                out.append(("dept.event.type", f"{b['id']}.{e['type']}", e["type"]))
            out.append(("dept.stamp", f"{b['id']}.stamp", cc["stamp"]))
    out.append(("ask.watch.note", "ask.watch.note", beat(M, "ask")["copy"]["watch"]["note"]))
    for path, text in _details(M):
        out.append(("detail", path, text))
    for k, nv in enumerate(M["site"]["nav"]):
        out.append(("nav.label", f"nav[{k}]", nv["label"]))
    return out


def _details(M):
    for b in M["beats"]:
        for k, v in b.get("copy", {}).items():
            if isinstance(v, list):
                for e in v:
                    if isinstance(e, dict) and "detail" in e:
                        yield f"{b['id']}.{k}[{e.get('name') or e.get('n')}].detail", e["detail"]


def _params():
    try:
        M = manifest()
    except AssertionError:
        return []  # test_every_json_parses carries the real failure
    return [pytest.param(s, w, t, id=w) for s, w, t in _items(M)]


@pytest.mark.parametrize("slot,where,text", _params())
def test_copy_budgets(slot, where, text):
    chars, words, why = BUDGETS[slot]
    assert len(text) <= chars, f"{where}: {len(text)} chars > {chars} (measured: {why})"
    if words:
        assert len(text.split()) <= words, f"{where}: {len(text.split())} words > {words} (measured: {why})"


def test_nav_is_five_or_fewer():
    assert len(manifest()["site"]["nav"]) <= 5, "a 6th nav label wraps the header"


def test_detail_is_a_real_long_form():
    M = manifest()
    for b in M["beats"]:
        for k, v in b.get("copy", {}).items():
            if isinstance(v, list):
                for e in v:
                    if isinstance(e, dict) and "detail" in e:
                        who = f"{b['id']}.{k}[{e.get('name') or e.get('n')}]"
                        assert isinstance(e["detail"], str) and e["detail"].strip(), f"{who}: detail must be a non-empty string"
                        assert e["detail"] != e.get("line", e.get("label")), f"{who}: detail repeats its line"
            elif isinstance(v, dict) and "detail" in v:
                pytest.fail(f"{b['id']}.{k}: detail only belongs on entries of a list")


# ---------------------------------------------------------------- house rules

def test_no_fleet():
    M = manifest()
    for path, s in walk(M):
        if path.endswith("copy.quote"):
            continue
        assert not re.search(r"\bfleets?\b", s, re.I), f"{path}: the charter rule is 'Never fleet'; say agents, staff or company"


def test_quote_marks_balanced():
    q = beat(manifest(), "org-chart")["copy"]["quote"]
    assert q.startswith("“") and q.endswith("”"), f"quote must open with “ and close with ” (the hand edit dropped the close): {q!r}"
    assert q.count("“") == q.count("”") and q.count("‘") == q.count("’"), f"unbalanced curly quotes: {q!r}"


def test_no_stray_whitespace():
    for path, s in walk(manifest()):
        if path == "_readme" or path.endswith("_readme"):
            continue
        assert s == s.strip(), f"{path}: leading or trailing whitespace"
        assert "  " not in s, f"{path}: double space"


def test_template_tokens():
    for path, s in walk(manifest()):
        if path.endswith("_readme"):
            continue
        assert s.count("{") == s.count("}"), f"{path}: unbalanced braces"
        for tok in re.findall(r"\{[^}]*\}", s):
            assert re.fullmatch(r"\{(p:[^}]+|w:[^}]+|n|total|label|date|name|lit|of|site\.(viewSimulationHref|viewFilm|viewSimulation))\}", tok), f"{path}: unknown token {tok}"


# ---------------------------------------------------------------- the front page (index.html)

FRONT_FILES = ("index.html", "front.js", "front.css", "tour.html", "sky.js", "tower.js")

# Budgets for the front record, measured at 360x780: the binding viewport now, because the phone is a first-class target.
# slot: (max chars, why). 328px is the text column at 360 (16px gutters); the measurements are in the README.
FRONT_BUDGETS = {
    "hero.kicker": (34, "mono 12px uppercase, .14em: about 9.6px a character, one line in 328px"),
    "hero.title": (16, "h1 is 41px at 360; 'A company built' (15) is 270px, 18 chars would wrap"),
    "hero.titleTurn": (16, "same line length as the title"),
    "hero.line": (160, "17px/25px, about 38 chars a line: 4 lines at 138, 5 at 190 pushes the tiles off the first screen"),
    "hero.primary": (22, "the one primary button: its label plus the chevron stays on one line"),
    "hero.tour": (18, "text link beside the button"),
    "hero.statsStamp": (28, "mono 12px, one line under the counts"),
    "stat.n": (3, "hero fact numeral: 24px display, 4 digits crowds its label"),
    "stat.short": (14, "hero fact label, 12.5px in a 2-up grid cell (about 100px)"),
    "stat.label": (36, "closing band cell is 150px wide: 3 lines at 36 chars"),
    "flagship.name": (14, "tile name, 20px display, 130px wide at 360: 'Holocene Auto' fits one line"),
    "flagship.short": (10, "the icon strip's label from 900px up"),
    "flagship.tag": (34, "tile tag, 13.5px, two lines in a 130px tile"),
    "flagship.kicker": (28, "mono 12px, .1em: one line beside the 56px badge"),
    "flagship.headline": (16, "h2 is 33px at 360"),
    "flagship.headlineTurn": (44, "italic turn: 3 lines at 41 chars"),
    "flagship.line": (110, "17px lede, 3 lines at 105 chars"),
    "chip.text": (34, "15px beside a 36px icon: one line in 280px"),
    "next.name": (14, "'Next: ' + name in mono 12px beside the three step markers: 20 chars is 312px of 328"),
    "pj.title": (28, "21px display h3 with the Illustration pill wrapping under it"),
    "pj.note": (34, "mono 11.5px uppercase under the title, one line"),
    "pj.step": (40, "15px in about 220px: two lines at 40 chars"),
    "pj.floor": (4, "the pill by the building"),
    "pj.floorNote": (32, "13px caption under the building"),
    "gw.bar": (22, "mono 13px beside the pill"),
    "gw.ask": (16, "mono 14px bold, right of the 'Asks for' label"),
    "gw.pool": (14, "pool kind, 13px"),
    "gw.state": (10, "mono 11px uppercase, right of the pool row"),
    "gw.chain": (14, "chip in the 'Subscription > Metered > Free' row"),
    "gw.chainNote": (48, "mono 12px, a line of its own: two lines at 48"),
    "gw.route": (40, "mono bold 11.5px: one line at 34, two at 40"),
    "gw.say": (90, "15px in 272px: 3 lines at 90 chars (the three decisions share one box, so the tallest sets it)"),
    "gw.stat.n": (3, "26px display numeral in a 75px cell"),
    "gw.stat.label": (16, "12px, two lines in a 75px cell"),
    "hm.part.name": (10, "mono 12px bold, .08em: 'PHONOGRAPH' is 86px of 110"),
    "hm.part.line": (44, "13px in a 110px tile: 4 lines at 44"),
    "hm.note": (52, "italic 15px: two lines"),
    "hm.call.label": (32, "mono 11.5px uppercase beside the pill: three lines at 32"),
    "hm.call.line": (56, "the phone is 300px: 15px, three lines at 56"),
    "hm.call.tag": (14, "mono 10.5px caps label over each line"),
    "fl.role.name": (16, "mono 12px bold caps"),
    "fl.role.line": (56, "13px beside the 22px icon: three lines at 56"),
    "fl.pipe": (10, "mono 12px caps in a 2-up cell: 'ONBOARDED' is 82px of 140"),
    "ha.screen.product": (16, "13px beside the mark and the signal"),
    "ha.screen.signal": (12, "13px, right of the product"),
    "ha.screen.line": (28, "28px display on the car screen: two lines"),
    "ha.screen.sub": (30, "13px beside the count"),
    "ha.standupTitle": (30, "mono 12px caps beside the pill: two lines"),
    "ha.standup": (44, "15px list row: two lines"),
    "stamp": (130, "12px under a piece, 3 lines in 296px"),
    "org.kicker": (24, "mono 12px caps"),
    "org.title": (32, "h2 is 31px at 360: two lines"),
    "org.line": (100, "17px, 3 lines"),
    "org.name": (14, "mono 11px caps in a 104px tile: 'INFRA-DOCTOR' (12) wraps at the hyphen, 16 would not fit"),
    "org.dept": (24, "12px under the name, two lines in a 104px tile"),
    "org.you": (40, "14px beside the 'You' label"),
    "well.kicker": (28, "mono 12px caps, centred"),
    "well.title": (28, "italic 36px display: one line at 22 chars, two at 28"),
    "well.stamp": (70, "mono 12px, two lines"),
    "ask.kicker": (24, "mono 12px caps"),
    "ask.title": (28, "h2 is 32px: two lines"),
    "ask.line": (60, "18px: two lines"),
    "ask.placeholder": (24, "16px in a 296px input"),
    "ask.button": (22, "full-width button"),
    "ask.note": (70, "mono 12px: two lines"),
    "ask.done": (120, "replaces the form: 15px, 4 lines"),
    "ask.sending": (12, "the button label while the post is in flight"),
    "ask.error": (60, "14px under the form: two lines"),
    "ask.watch": (36, "15px text link, one line in 328px"),
    "scene.caption": (40, "italic 22px under the closing building: two lines in 280px"),
    "scene.lit": (40, "the same line once the window is lit: two lines in 280px"),
    "scene.aria": (200, "the closing building's accessible name (read aloud, never drawn)"),
    "notice.kicker": (28, "mono 14px caps on a phone, one line in 328px"),
    "notice.title": (40, "h2 is 31px at 360: two lines at 40"),
    "notice.line": (100, "17px, 3 lines in 328px"),
    "notice.ruleLabel": (30, "{date} filled in: 14px above the house rule, one line in 292px"),
    "notice.aria": (90, "the board's accessible name (read aloud, never drawn)"),
    "notice.stamp": (24, "mono 14px caps with tracking: one line in a 292px sheet at 24"),
    "notice.since": (7, "'17 Sep': fills the house-rule label"),
    "notice.headline": (32, "sheet h3 is 25px at 360: two lines in 292px"),
    "notice.body": (190, "16px in 292px: five lines at 150, six at 190"),
    "notice.rule": (56, "italic 19px in 292px: two lines at 56"),
    "delight.hi": (12, "the first, big word of the console greeting"),
    "delight.console": (180, "13px mono in the browser console"),
    "delight.away": (50, "the tab title while you are away: browsers cut a title near 60"),
    "delight.title": (60, "the tab title for an exhibit: browsers cut a title near 60"),
    "delight.crank": (44, "mono 14px chip at the bottom of the screen: two lines in 328px with its icon and close button"),
    "delight.crankGo": (40, "the chip's spoken action (never drawn)"),
    "delight.crankX": (16, "the chip's close button name (never drawn)"),
    "shelf.kicker": (24, "mono 12px caps, one line"),
    "shelf.title": (44, "h2 is 28px at 360: two lines at 44"),
    "shelf.line": (110, "17px, 3 lines in 328px"),
    "shelf.stamp": (60, "mono 14px under the cards: two lines in 328px"),
    "shelf.noOffer": (36, "16px bold offer line: one line at 36 in 296px"),
    "shelf.name": (14, "28px display h3 beside the status pill"),
    "shelf.pill": (16, "mono 14px pill beside the name: 'Android · Beta' (14) leaves 120px for the name"),
    "shelf.line.card": (110, "16px in 296px: 4 lines at 110"),
    "shelf.chip": (34, "14px pill: wraps to a second line past 34 chars, never past the card"),
    "shelf.offer": (40, "16px bold, 296px: two lines at 40"),
    "shelf.button": (28, "16px bold in a 296px button with a chevron: one line at 28"),
    "cta.short": (10, "label on the header button from 600px up"),
    "staged": (14, "the pill on every piece"),
    "video.label": (120, "the video's accessible name (read aloud, never drawn)"),
    "video.tag": (16, "mono 14px pill over the top-left corner of the picture"),
    "video.open": (24, "14px text link under the picture, one line with two icons"),
    "video.button": (24, "the play/pause button's accessible name"),
    "companion.nav": (40, "the nav's accessible name, read aloud and never drawn"),
    "companion.open": (48, "the tower button's accessible name, read aloud and never drawn: the action, then the count"),
    "companion.hint": (24, "12px chip in the gutter above the tower: two short lines in 66px, never wider than 184px"),
    "companion.tip": (48, "the same chip, shown once on the first landing: five or six short lines in 66px, two in 184px"),
    "companion.dock": (76, "the closing building's visible caption: 15px under a 280px picture, up to three lines"),
    "companion.list": (24, "the floor list's accessible name"),
    "companion.state": (8, "mono 11px caps at the right of a floor row: 'NOT YET' is the longest"),
    "companion.floor": (24, "14px floor row beside a 10px dot: one line in 220px"),
    "companion.summary": (120, "the closing building's sr-only description: read aloud, one breath"),
}


def _front_items(M):
    F = M["front"]
    out = []

    def add(slot, where, text):
        out.append((slot, where, text))

    h = F["hero"]
    for k in ("kicker", "title", "titleTurn", "line", "primary", "statsStamp"):
        add(f"hero.{k}", f"front.hero.{k}", h[k])
    add("hero.tour", "front.hero.tour (the resolved label)", M["site"]["viewFilm"] if h["tour"] == "{site.viewFilm}" else h["tour"])
    for i, x in enumerate(F["stats"]):
        add("stat.n", f"front.stats[{i}].n", x["n"])
        add("stat.short", f"front.stats[{i}].short", x["short"])
        add("stat.label", f"front.stats[{i}].label", x["label"])
    add("cta.short", "front.ctaShort", F["ctaShort"])
    add("staged", "front.stagedLabel", F["stagedLabel"])
    for f in F["flagships"]:
        i = f["id"]
        for k, slot in (("name", "flagship.name"), ("short", "flagship.short"), ("tag", "flagship.tag"), ("kicker", "flagship.kicker"),
                        ("headline", "flagship.headline"), ("headlineTurn", "flagship.headlineTurn"), ("line", "flagship.line")):
            add(slot, f"front.{i}.{k}", f[k])
        for j, c in enumerate(f["chips"]):
            add("chip.text", f"front.{i}.chips[{j}]", c["text"])
        add("next.name", f"front.{i}.next.label", f["next"]["label"])
        p = f["piece"]
        if "stamp" in p:
            add("stamp", f"front.{i}.piece.stamp", p["stamp"])
        if i == "pjangler":
            add("pj.title", f"{i}.title", p["title"]); add("pj.note", f"{i}.note", p["note"])
            add("pj.floor", f"{i}.floor", p["floor"]); add("pj.floorNote", f"{i}.floorNote", p["floorNote"])
            for j, st in enumerate(p["steps"]):
                add("pj.step", f"{i}.steps[{j}]", st["text"])
        elif i == "gateway":
            add("gw.bar", f"{i}.bar", p["bar"]); add("gw.ask", f"{i}.ask.value", p["ask"]["value"])
            for j, k in enumerate(p["pools"]):
                add("gw.pool", f"{i}.pools[{j}]", k)
            for k, v in p["states"].items():
                add("gw.state", f"{i}.states.{k}", v)
            for j, c in enumerate(p["chain"]):
                add("gw.chain", f"{i}.chain[{j}]", c)
            add("gw.chainNote", f"{i}.chainNote", p["chainNote"])
            for j, d in enumerate(p["say"]):
                add("gw.route", f"{i}.say[{j}].route", d["route"]); add("gw.say", f"{i}.say[{j}].line", d["line"])
            for j, d in enumerate(p["stats"]):
                add("gw.stat.n", f"{i}.stats[{j}].n", d["n"]); add("gw.stat.label", f"{i}.stats[{j}].label", d["label"])
        elif i == "heyma":
            for j, d in enumerate(p["parts"]):
                add("hm.part.name", f"{i}.parts[{j}].name", d["name"]); add("hm.part.line", f"{i}.parts[{j}].line", d["line"])
            add("hm.note", f"{i}.note", p["note"])
            c = p["call"]
            add("hm.call.label", f"{i}.call.label", c["label"])
            for k in ("heard", "translated", "reply"):
                add("hm.call.line", f"{i}.call.{k}", c[k])
            for k in ("heardLabel", "translatedLabel", "replyLabel"):
                add("hm.call.tag", f"{i}.call.{k}", c[k])
        elif i == "flume":
            for j, r in enumerate(p["roles"] + [p["hire"]]):
                add("fl.role.name", f"{i}.roles[{j}].name", r["name"]); add("fl.role.line", f"{i}.roles[{j}].line", r["line"])
            for j, d in enumerate(p["pipeline"]):
                add("fl.pipe", f"{i}.pipeline[{j}]", d["text"])
        elif i == "holocene-auto":
            sc = p["screen"]
            add("ha.screen.product", f"{i}.screen.product", sc["product"]); add("ha.screen.signal", f"{i}.screen.signal", sc["signal"])
            add("ha.screen.line", f"{i}.screen.line", sc["line"]); add("ha.screen.sub", f"{i}.screen.sub", sc["sub"])
            add("ha.standupTitle", f"{i}.standupTitle", p["standupTitle"])
            for j, d in enumerate(p["standup"]):
                add("ha.standup", f"{i}.standup[{j}]", d)
        v = p.get("video")
        if v:
            add("video.label", f"{i}.video.label", v["label"]); add("video.tag", f"{i}.video.tag", v["tag"])
            add("video.open", f"{i}.video.open", v["open"])
            add("video.button", f"{i}.video.play", v["play"]); add("video.button", f"{i}.video.pause", v["pause"])
    H = F["shelfHead"]
    for k in ("kicker", "title", "line", "stamp", "noOffer"):
        add(f"shelf.{k}", f"front.shelfHead.{k}", H[k])
    add("next.name", "front.shelfHead.next.label", H["next"]["label"])
    for x in F["shelf"]:
        w = f"front.shelf[{x['id']}]"
        add("shelf.name", f"{w}.name", x["name"]); add("shelf.pill", f"{w}.pill", x["pill"])
        add("shelf.line.card", f"{w}.line", x["line"]); add("shelf.button", f"{w}.button", x["button"])
        for j, c in enumerate(x["chips"]):
            add("shelf.chip", f"{w}.chips[{j}]", c)
        if x["offer"]:
            add("shelf.offer", f"{w}.offer", x["offer"])
    o = F["org"]
    for k in ("kicker", "title", "line"):
        add(f"org.{k}", f"front.org.{k}", o[k])
    oc = beat(M, "org-chart")["copy"]
    for d in oc["departments"]:
        add("org.name", f"org band {d['name']}", d["name"]); add("org.dept", f"org band {d['name']}.dept", d["dept"])
    add("org.you", "org band you", oc["you"]["line"])
    for k in ("kicker", "title", "stamp"):
        add(f"well.{k}", f"front.well.{k}", F["well"][k])
    for k in ("kicker", "title", "line", "placeholder", "button", "note", "done", "watch", "sending", "error"):
        add(f"ask.{k}", f"front.ask.{k}", F["ask"][k])
    for k, slot in (("sceneCaption", "scene.caption"), ("sceneLit", "scene.lit"), ("sceneAria", "scene.aria"), ("sceneLitAria", "scene.aria")):
        add(slot, f"front.ask.{k}", F["ask"][k])
    nt = F["notices"]
    for k in ("kicker", "title", "line", "ruleLabel", "aria"):
        add(f"notice.{k}", f"front.notices.{k}", nt[k])
    for i, n in enumerate(nt["items"]):
        for k, slot in (("stamp", "stamp"), ("since", "since"), ("title", "headline"), ("body", "body"), ("rule", "rule")):
            add(f"notice.{slot}", f"front.notices.items[{i}].{k}", n[k])
    dl = F["delights"]
    add("delight.hi", "front.delights.console.hi", dl["console"]["hi"])
    add("delight.console", "front.delights.console.line", dl["console"]["line"])
    add("delight.away", "front.delights.away", dl["away"])
    for k, v in dl["titles"].items():
        add("delight.title", f"front.delights.titles.{k}", v)
    add("delight.crank", "front.delights.crank.line", dl["crank"]["line"])
    add("delight.crankGo", "front.delights.crank.go", dl["crank"]["go"])
    add("delight.crankX", "front.delights.crank.dismiss", dl["crank"]["dismiss"])
    co = F["companion"]
    add("companion.nav", "front.companion.nav", co["nav"])
    add("companion.open", "front.companion.open (with the worst numbers)", co["open"].replace("{lit}", "12").replace("{of}", "12"))
    add("companion.hint", "front.companion.hint (with the worst numbers)", co["hint"].replace("{lit}", "12").replace("{of}", "12"))
    add("companion.tip", "front.companion.tip", co["tip"])
    add("companion.dock", "front.companion.dock (with the worst numbers)", co["dock"].replace("{lit}", "12").replace("{of}", "12"))
    add("companion.list", "front.companion.list", co["list"])
    add("companion.state", "front.companion.lit", co["lit"])
    add("companion.state", "front.companion.notYet", co["notYet"])
    add("companion.summary", "front.companion.summary (with the worst numbers)", co["summary"].replace("{lit}", "12").replace("{of}", "12"))
    add("companion.summary", "front.companion.summaryLit (with the worst numbers)", co["summaryLit"].replace("{lit}", "12").replace("{of}", "12"))
    for i, fl in enumerate(co["floors"]):
        add("companion.floor", f"front.companion.floors[{i}].label", fl["label"])
    return out


def _front_params():
    try:
        M = manifest()
        return [pytest.param(sl, w, t, id=w) for sl, w, t in _front_items(M)]
    except (AssertionError, KeyError):
        return []  # test_front_record_has_every_slot carries the real failure


@pytest.mark.parametrize("slot,where,text", _front_params())
def test_front_copy_budgets(slot, where, text):
    chars, why = FRONT_BUDGETS[slot]
    assert len(text) <= chars, f"{where}: {len(text)} chars > {chars} (measured at 360x780: {why})"


def test_front_record_has_every_slot():
    F = manifest().get("front")
    assert isinstance(F, dict), "manifest.json: missing the top-level `front` record (the front page's words)"
    for k in ("title", "aria", "stagedLabel", "ctaShort", "next", "videoJump", "hero", "stats", "flagships", "shelfHead", "shelf", "org", "notices", "well", "ask", "delights", "companion", "footer"):
        assert k in F, f"front.{k} is missing"
    for k in ("flagships", "progress", "skip", "home", "counts", "org", "more"):
        assert F["aria"].get(k), f"front.aria.{k}"
    for k in ("kicker", "title", "titleTurn", "line", "primary", "tour", "tourNote", "statsStamp"):
        assert F["hero"].get(k), f"front.hero.{k}"
    assert "{name}" in F["next"]
    assert 4 <= len(F["stats"]) <= 5 and any(x.get("hero") for x in F["stats"]), "the hero row shows the registry counts"
    for x in F["stats"]:
        for k in ("icon", "n", "short", "label"):
            assert x.get(k), f"front.stats: {x}: missing {k}"
    assert [f["id"] for f in F["flagships"]] == ["pjangler", "gateway", "heyma", "flume", "holocene-auto"], "five flagships, in this order"
    ids = [f["id"] for f in F["flagships"]]
    for n, f in enumerate(F["flagships"]):
        for k in ("num", "name", "short", "icon", "tag", "kicker", "headline", "headlineTurn", "line", "chips", "next", "piece"):
            assert f.get(k), f"front.{f['id']}.{k}"
        assert f["num"] == f"F-0{n + 1}"
        assert len(f["chips"]) == 3 and all(c.get("icon") and c.get("text") for c in f["chips"]), f"{f['id']}: three chips, each with icon and text"
        assert f["next"].get("label") and f["next"].get("to")
    pj, gw, hm, fl, ha = (f["piece"] for f in F["flagships"])
    assert len(pj["steps"]) == 6 and pj["title"] and pj["note"] and pj["floor"] and pj["floorNote"] and pj["aria"]
    assert len(gw["pools"]) == 5 and len(gw["say"]) == 3 and len(gw["stats"]) == 4 and gw["states"] and gw["chain"] and gw["stamp"] and gw["aria"]
    for k in ("drawing", "spent", "waiting", "backstop", "scouting", "grown"):
        assert gw["states"].get(k), f"gateway.states.{k}"
    assert len(hm["parts"]) == 4 and hm["note"] and hm["stamp"]
    for k in ("label", "heardLabel", "heard", "translatedLabel", "translated", "replyLabel", "reply"):
        assert hm["call"].get(k), f"heyma.call.{k}"
    assert len(fl["roles"]) == 3 and fl["hire"] and len(fl["pipeline"]) == 4 and fl["stamp"]
    assert ha["screen"] and len(ha["standup"]) == 4 and ha["standupTitle"] and ha["stamp"] and ha["aria"]
    oc = beat(manifest(), "org-chart")["copy"]
    for d in oc["departments"]:
        assert F["org"]["icons"].get(d["name"]), f"front.org.icons has no icon for {d['name']} (the org band shows every department)"
    for k in ("kicker", "title", "stamp"):
        assert F["well"].get(k)
    for k in ("kicker", "title", "line", "label", "placeholder", "button", "note", "done", "watch", "watchHref", "sending", "error", "sceneAria", "sceneLitAria", "sceneCaption", "sceneLit"):
        assert F["ask"].get(k), f"front.ask.{k}"
    for k in ("kicker", "title", "line", "ruleLabel", "aria", "items"):
        assert F["notices"].get(k), f"front.notices.{k}"
    for k in ("console", "away", "titles", "crank"):
        assert F["delights"].get(k), f"front.delights.{k}"
    # the front form is the tour's sign-up (forms.js -> form-intake), so what it promises is what the tour promises
    tour_ask = beat(manifest(), "ask")["copy"]
    for k, tk in (("note", "previewNote"), ("done", "done"), ("sending", "sending"), ("error", "error"), ("label", "label"), ("placeholder", "placeholder"), ("button", "button")):
        assert F["ask"][k] == tour_ask[tk], f"front.ask.{k} drifted from the tour's ask.{tk}"
    assert F["footer"].get("tour") and F["footer"].get("simulation")
    del ids


def test_front_notices_schema():
    """The noticeboard: seven true notes, each dated by the day it is about, each pinned under a flagship's colour, the form note last
    (it hands off to the form). No ticket ids and no commit hashes: a visitor cannot open either."""
    F = manifest()["front"]
    N = F["notices"]
    items = N["items"]
    assert len(items) == 7, "the noticeboard has seven notes"
    ids = [n["id"] for n in items]
    assert len(set(ids)) == len(ids), "duplicate note ids"
    assert ids[-1] == "form", "the form note is last: it hands off to the sign-up form"
    assert "House rule since" in N["ruleLabel"] and "{date}" in N["ruleLabel"], "front.notices.ruleLabel fills the day the rule began"
    flags = {f["id"] for f in F["flagships"]}
    today = datetime.date.today()
    for n in items:
        for k in ("id", "on", "stamp", "since", "title", "body", "rule", "pin"):
            assert n.get(k), f"front.notices.{n.get('id')}.{k}"
        assert n["pin"] in flags, f"{n['id']}: pin {n['pin']!r} is not a flagship id (the pin takes that flagship's colour)"
        d = datetime.date.fromisoformat(n["on"])
        assert d <= today, f"{n['id']}: on {n['on']} is in the future"
        assert f"{d.day} {d.strftime('%b')} {d.year}" in n["stamp"], f"{n['id']}: stamp {n['stamp']!r} must name its own day, {d.day} {d.strftime('%b')} {d.year}"
        since = datetime.datetime.strptime(f"{n['since']} {d.year}", "%d %b %Y").date()
        assert since <= d, f"{n['id']}: the house rule began {n['since']}, after the note's own day {n['on']}"
        for k in ("title", "body", "rule"):
            s = n[k]
            assert not re.search(r"\b[A-Z]{2,}-\d+\b", s), f"{n['id']}.{k}: a ticket id ({s[:60]!r}) means nothing to a visitor"
            assert not re.search(r"\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b", s), f"{n['id']}.{k}: a commit hash ({s[:60]!r}) means nothing to a visitor"
    # the Crank note's numbers are the recounted ones in front._counts, and say so with the day
    c = F["_counts"]
    crank = next(n for n in items if n["id"] == "crank")
    for key in ("crankNudges", "crankRefused"):
        want = f"{int(str(c[key]['value']).replace(',', '')):,}"
        assert want in crank["body"], f"notices.crank.body must say {want} (front._counts.{key}); recount it and move the note with it"
    assert crank["on"] == datetime.datetime.strptime(F["countedOn"], "%d %b %Y").date().isoformat(), "the Crank note is dated the day its figures were counted (front.countedOn)"


def test_front_delights_schema():
    """The small delights are all copy: a console greeting, a tab title for each exhibit, a title for the away tab, Crank's idle line."""
    F = manifest()["front"]
    D = F["delights"]
    assert D["console"]["hi"] and "manifest.json" in D["console"]["line"], "the console greeting points at the manifest"
    assert D["away"] and D["away"] != F["title"], "front.delights.away is its own title"
    for f in F["flagships"]:
        t = D["titles"].get(f["id"])
        assert t, f"front.delights.titles.{f['id']}"
        assert f["name"] in t and t.endswith("33GOD"), f"front.delights.titles.{f['id']}: {t!r} names the exhibit and ends with the site"
    assert set(D["titles"]) == {f["id"] for f in F["flagships"]}, "one title per flagship, no strays"
    for k in ("line", "go", "dismiss"):
        assert D["crank"].get(k), f"front.delights.crank.{k}"
    assert 15 <= D["crank"]["afterSeconds"] <= 60, "Crank speaks after a long quiet stretch: 15 to 60 seconds"


def front_words(F):
    """Every string the front page can draw: the front record without its `_readme` notes and its `_counts` recipe,
    which are bookkeeping and never drawn."""
    for p, s in walk(F):
        if p.endswith("_readme") or p == "_counts" or p.startswith("_counts."):
            continue
        yield p, s


DATE_RE = re.compile(r"\b\d{1,2} [A-Z][a-z]{2} 20\d\d\b")

# The front page has its own count date, front.countedOn: it is the day its figures were last counted, and the stamps below
# say it. The tour keeps its own (site.countedOn). A figure that cannot be recounted with the same measure keeps its old
# value and its old date in its own stamp: list that stamp here as {path in front: (its date, why it was not recounted)}.
FRONT_STALE_STAMPS: dict[str, tuple[str, str]] = {}

FRONT_STAMPS = ["hero.statsStamp", "well.kicker", "well.stamp"] + [f"flagships[{i}].piece.stamp" for i in range(1, 5)]


def test_front_house_rules():
    """The front page keeps the tour's honesty rules."""
    M = manifest()
    F = M["front"]
    text = dict(front_words(F))
    assert F["hero"]["kicker"].endswith("In Development"), "the stage is In Development"
    h = F["hero"]
    assert F["title"] == f"33GOD · {h['title']} {h['titleTurn']}".rstrip("."), "front.title says what the h1 says"
    for p, s in text.items():
        assert not re.search(r"stealth|\bfleets?\b", s, re.I), f"front.{p}: no 'stealth', no 'fleet'"
    # every figure on the page is dated front.countedOn (the day the front page was last counted), and staged pieces say so
    day = F["countedOn"]
    assert DATE_RE.fullmatch(day), f"front.countedOn is a date like '18 Dec 2026': {day!r}"
    assert datetime.datetime.strptime(day, "%d %b %Y").date() <= datetime.date.today(), "front.countedOn is in the future"
    for p in FRONT_STAMPS:
        want = FRONT_STALE_STAMPS.get(p, (day, ""))[0]
        assert want in text[p], f"front.{p}: {text[p]!r} must say it was counted {want}: recount the figure (front._counts has the command) and move the date with it"
    for p, s in text.items():
        if p.startswith("shelf"):
            continue  # an offer's date is the store catalog's, and test_front_shelf_agrees_with_the_store_catalog_on_disk holds it
        for d in DATE_RE.findall(s):
            if re.fullmatch(r"notices\.items\[\d+\]\.stamp", p):
                continue  # a note's stamp is the day the thing it tells happened, not a counted figure: test_front_notices_schema holds it to the note's own date
            want = FRONT_STALE_STAMPS.get(p, (day, ""))[0]
            assert d == want, f"front.{p}: dated {d}, but the front page was counted {want}: recount it, or list the stamp in FRONT_STALE_STAMPS with the reason"
    counts = F["_counts"]
    for k, v in counts.items():
        if k != "_readme":
            assert v.get("command") and v.get("value") and v.get("was"), f"front._counts.{k}: a figure needs its command, its value and what it was"
    assert "illustration" in F["flagships"][1]["piece"]["stamp"].lower()
    for f in F["flagships"][2:]:
        if f["piece"].get("video") and f["id"] == "holocene-auto":
            # the footage replaces the drawn screen: the panel is not staged any more, and must not say it is
            assert "illustration" not in f["piece"]["stamp"].lower(), f"{f['id']}: real footage is not an illustration"
            assert "video" in f["piece"]["stamp"].lower(), f"{f['id']}: the stamp says the video is the real thing"
        else:
            assert "illustration" in f["piece"]["stamp"].lower(), f"{f['id']}: the staged piece says so"
    assert F["stagedLabel"] == M["site"]["stagedLabel"]
    assert "forms.js" in (SITE / "index.html").read_text(encoding="utf-8"), "the front sign-up posts through forms.js"
    assert "G33Forms.submit('briefing'" in (SITE / "front.js").read_text(encoding="utf-8")


def test_front_stamps_match_the_figures_they_stand_under():
    """The stamp's number and the card's number are one count: the recipe in front._counts says what it is, and the page agrees."""
    F = manifest()["front"]
    counts = {k: v["value"] for k, v in F["_counts"].items() if k != "_readme"}
    by_label = {s["short"]: s["n"] for s in F["stats"]}
    assert by_label["components"] == counts["components"] and by_label["domains"] == counts["domains"]
    assert by_label["event schemas"] == counts["eventSchemas"] and by_label["connections"] == counts["connections"]
    gw = {s["label"]: s["n"] for s in F["flagships"][1]["piece"]["stats"]}
    assert gw["routes"] == counts["gatewayRoutes"] and gw["free models"] == counts["gatewayFreeModels"] and gw["free pools"] == counts["gatewayFreePools"]
    assert gw["rungs, 3 roles"] == counts["gatewayRungs"] and counts["gatewayRoles"] == "3"
    assert f"{counts['waxTranscriptions']} transcriptions" in F["flagships"][2]["piece"]["stamp"]
    assert f"{counts['rosterAgents']} agents" in F["flagships"][3]["piece"]["stamp"] and f"{counts['rosterProjectManagers']} of them project managers" in F["flagships"][3]["piece"]["stamp"]
    assert f"{counts['voiceMemosReplied']} voice memos" in F["flagships"][4]["piece"]["stamp"]
    assert f"{round(float(counts['gatewayFreeHeadroom']) * 100)}% of each daily cap" in F["flagships"][1]["piece"]["chainNote"]


def test_tour_figures_are_dated_site_counted_on():
    """The tour's figures keep the date they were counted (site.countedOn); the front page has its own (front.countedOn)."""
    M = manifest()
    day = M["site"]["countedOn"]
    assert DATE_RE.fullmatch(day), f"site.countedOn is a date like '21 Nov 2026': {day!r}"
    stamped = [b for b in M["beats"] if b.get("copy", {}).get("stamp")]
    assert {"numbers", "clock-records", "agents-desk", "gateway"} <= {b["id"] for b in stamped}
    for b in stamped:
        assert day in b["copy"]["stamp"], f"{b['id']}: the stamp says {b['copy']['stamp']!r}, not site.countedOn ({day})"


# What a brochure reaches for. One person made this page and says so plainly. Em dashes are spelled \u2014 so this file has none.
VOICE_BANNED = re.compile(r"\u2014|\b(seamless\w*|leverag\w*|powerful|unlock\w*|robust\w*|cutting-edge|revolutionary)\b", re.I)


def test_front_voice_has_no_brochure_words():
    """No em dashes and none of seamless, leverage, powerful, unlock, robust, cutting-edge, revolutionary on the front page,
    so the words cannot drift back to a brochure. It covers the front record and the site strings the front page draws."""
    M = manifest()
    site = {k: M["site"][k] for k in ("cta", "viewFilm", "viewSimulation", "footer")}
    words = list(front_words(M["front"])) + [(f"site.{p}", s) for p, s in walk(site)]
    assert len(words) > 150, "the voice guard reached the front record"
    for p, s in words:
        m = VOICE_BANNED.search(s)
        assert not m, f"{p}: {m.group(0)!r} is brochure voice (no em dashes, no seamless/leverage/powerful/unlock/robust/cutting-edge/revolutionary): {s[:90]!r}"


def test_front_has_no_night_clock():
    """No night-shaped copy on the front page (the tour's rule): no clock times, no 'tonight', no moon."""
    F = manifest()["front"]
    for p, s in front_words(F):
        assert not re.search(r"\btonight\b|\bmoon\b|\bnightly\b|\bovernight\b|\bevery night\b|\b\d{1,2}:\d{2}\b", s, re.I), f"front.{p}: {s!r} is night-shaped"


def test_front_files_and_links():
    for f in FRONT_FILES:
        assert (SITE / f).exists(), f"site/{f} is missing"
    idx = (SITE / "index.html").read_text(encoding="utf-8")
    assert 'name="robots" content="noindex, nofollow"' in idx
    assert f"<title>{manifest()['front']['title']}</title>" in idx, "index.html's static <title> (what a link preview reads before the script runs) is front.title"
    for src in re.findall(r'<script[^>]+src="([^"]+)"', idx):
        assert not src.startswith("http"), f"index.html loads an external script: {src}"
    assert 'href="front.css"' in idx and 'src="front.js"' in idx
    tour = (SITE / "tour.html").read_text(encoding="utf-8")
    for src in ("score.js", "dolly.js", "overnight.js", "ds/bundle.js"):
        assert f'src="{src}"' in tour, f"tour.html lost {src}"
    # a front anchor must never be a tour beat id, or an old tour link could not be told from it
    M = manifest()
    beat_ids = {b["id"] for b in M["beats"]}
    anchors = {"top", "flagships", "shelf", "org-band", "notices", "end", "counts", "briefing"} | {f"f-{f['id']}" for f in M["front"]["flagships"]}
    assert not (anchors & beat_ids), f"front anchors collide with tour beats: {anchors & beat_ids}"
    for f in M["front"]["flagships"]:
        assert f["next"]["to"] in anchors, f"{f['id']}: next points at {f['next']['to']!r}, not a front anchor"
    assert M["front"]["shelfHead"]["next"]["to"] in anchors
    css = (SITE / "front.css").read_text(encoding="utf-8")
    # raw colours live only in the token blocks at the top of front.css
    body = css.split("/* ---------- base ---------- */", 1)[1]
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b|rgba?\(", body), "front.css: a raw colour outside the token blocks"
    js = (SITE / "front.js").read_text(encoding="utf-8")
    assert not re.search(r"#[0-9a-fA-F]{6}\b", js), "front.js: a raw colour (use tokens)"


def test_front_new_moments_are_never_hover_only_and_never_move_under_reduced_motion():
    """The noticeboard, the closing scene and Crank's chip: a :hover rule on them may only nudge a transform (the content is always
    there), and every animation of theirs sits behind the reduced-motion switch (html.flat, and the media query)."""
    css = (SITE / "front.css").read_text(encoding="utf-8")
    js = (SITE / "front.js").read_text(encoding="utf-8")
    for sel, decl in re.findall(r"([^{}]*:hover[^{}]*)\{([^{}]*)\}", css):
        if re.search(r"\.(sheet|crank|scene|board|wall)\b", sel):
            props = {d.split(":")[0].strip() for d in decl.split(";") if ":" in d}
            assert props <= {"transform", "color"}, f"front.css: {sel.strip()!r} reveals something on hover ({props}); a hover may only nudge or recolour, never show content"
    assert "html.flat *, html.flat *::before, html.flat *::after { animation: none !important; transition: none !important;" in css, "front.css: reduced motion kills every animation and transition"
    # a note below the fold settles in only where there is motion to show; reduced motion (flat) never gets the .pre state
    m = re.search(r"function settleNotes\(\) \{(.*?)\n  \}\n", js, re.S)
    assert m and re.search(r"if \(flat \|\|", m.group(1)), "front.js settleNotes() must return early under reduced motion"
    # Crank's chip never scrolls by itself: go() is called only from its click handler
    m = re.search(r"function crank\(\) \{(.*?)\n  \}\n", js, re.S)
    assert m, "front.js crank()"
    assert len(re.findall(r"\bgo\(", m.group(1))) == 1 and "addEventListener('click', function () { var to = chip._to; hide(); if (to) go(to, flat); })" in m.group(1), "Crank's line scrolls only when it is pressed"
    assert "sessionStorage.getItem('front.crank')" in m.group(1), "Crank's line is once a visit"



def _head(name):
    html = (SITE / name).read_text(encoding="utf-8")
    head = html.split("</head>", 1)[0]

    def meta(attr, key):
        m = re.search(rf'<meta {attr}="{re.escape(key)}" content="([^"]*)"', head)
        return m.group(1) if m else None

    return html, head, meta


def test_head_delivery_front_and_tour():
    """Delivery (the head of both pages): a share card that agrees with the page, icons that exist as files, a first paint in
    the page's own ground, no third-party font request, and the manifest asked for before any script has run."""
    M = manifest()
    for name, url in (("index.html", "https://33god.delo.sh/"), ("tour.html", "https://33god.delo.sh/tour.html")):
        html, head, meta = _head(name)
        title = re.search(r"<title>(.*?)</title>", head).group(1)
        assert meta("property", "og:title") == title and meta("property", "og:url") == url and f'<link rel="canonical" href="{url}">' in head, name
        assert meta("property", "og:description") == meta("name", "description") and meta("name", "description"), f"{name}: the card says what the page says"
        assert len(meta("name", "description")) <= 160, f"{name}: description over 160"
        assert meta("name", "twitter:card") == "summary_large_image" and meta("property", "og:type") == "website" and meta("property", "og:site_name") == "33GOD"
        assert meta("property", "og:image") == "https://33god.delo.sh/share.jpg" and meta("property", "og:image:alt"), name
        assert (meta("property", "og:image:width"), meta("property", "og:image:height")) == ("1200", "630")
        assert meta("name", "color-scheme") == "dark" and meta("name", "robots") == "noindex, nofollow"
        # the first paint is the page's own ground, not the browser's white: the one raw colour outside a token block, and it is the token's value
        ground = re.search(r"--stage-ground:\s*(#[0-9a-fA-F]{6})", (SITE / "ds" / "tokens.css").read_text(encoding="utf-8")).group(1)
        assert f"<style>html{{background:{ground}}}</style>" in head, f"{name}: the inline first-paint ground must equal --stage-ground ({ground})"
        assert meta("name", "theme-color") == ground
        # fonts come from our own origin, once: no Google CSS, no preconnect, no data-URI icon
        assert not re.search(r"googleapis|gstatic|rel=\"preconnect\"|href=\"data:", head), f"{name}: a third-party font request or data-URI icon is back"
        assert head.count('href="fonts/fonts.css"') == 1
        for href in ("/favicon.svg", "/favicon.ico", "/apple-touch-icon.png"):
            assert f'href="{href}"' in head and (SITE / href.lstrip("/")).is_file(), f"{name}: {href}"
    # the early fetch: front takes the promise over exactly once, the tour's getJSON does the same for both of its files
    idx = (SITE / "index.html").read_text(encoding="utf-8")
    assert "window.__m = fetch('manifest.json', { cache: 'no-cache' })" in idx.split("</head>")[0]
    assert re.search(r"\(window\.__m \|\| fetch\('manifest\.json', \{ cache: 'no-cache' \}\)\)\.then\(", (SITE / "front.js").read_text(encoding="utf-8"))
    tour = (SITE / "tour.html").read_text(encoding="utf-8")
    assert "'manifest.json': fetch(" in tour and "'score.json': fetch(" in tour
    assert "window.__pre[src]" in (SITE / "overnight.js").read_text(encoding="utf-8")
    # the front page's title is the manifest's (front.js sets document.title from it on load): the tab never flips
    assert re.search(r"<title>(.*?)</title>", idx).group(1) == M["front"]["title"]
    # the share card is a real 1200x630 image that is light enough for a link preview
    share = SITE / "share.jpg"
    assert share.is_file() and share.stat().st_size < 120_000, "share.jpg: missing or over 120 KB"
    from struct import unpack
    data = share.read_bytes()
    i = 2
    while i < len(data):
        marker, length = data[i + 1], unpack(">H", data[i + 2:i + 4])[0]
        if marker in (0xC0, 0xC1, 0xC2):
            h, w = unpack(">HH", data[i + 5:i + 9])
            break
        i += 2 + length
    assert (w, h) == (1200, 630), f"share.jpg is {w}x{h}"
    assert (SITE / "apple-touch-icon.png").read_bytes()[:8] == b"\x89PNG\r\n\x1a\n" and (SITE / "favicon.ico").read_bytes()[:4] == b"\x00\x00\x01\x00"


def test_fonts_are_self_hosted_and_named_like_the_tokens():
    """fonts/fonts.css declares the three families the tokens name, each file it points at exists, every face swaps, and the
    page only ever asks for the weights the faces hold (a weight outside a face's range would be faux-bolded)."""
    css = (SITE / "fonts" / "fonts.css").read_text(encoding="utf-8")
    tokens = (SITE / "ds" / "tokens.css").read_text(encoding="utf-8")
    families = set(re.findall(r'font-family:\s*"([^"]+)"', css))
    named = set(re.findall(r'--font-(?:display|sans|mono):\s*"([^"]+)"', tokens))
    assert families == named == {"Newsreader", "Atkinson Hyperlegible Next", "Atkinson Hyperlegible Mono"}, (families, named)
    faces = re.findall(r"@font-face\s*\{[^}]*\}", css)
    assert len(faces) >= 5
    for f in faces:
        assert "font-display: swap" in f and "format(\"woff2\")" in f and "unicode-range:" in f
        src = re.search(r"url\(([^)]+\.woff2)\)", f).group(1)
        assert re.search(r"\.[0-9a-f]{8}\.woff2$", src), f"{src}: font files carry a content hash (they are served immutable)"
        assert (SITE / "fonts" / src).is_file(), f"fonts/{src} is missing"
    assert (SITE / "fonts" / "LICENSE.txt").is_file(), "the OFL text travels with the fonts"
    # a CSS weight no face covers would be synthesised: Newsreader holds 300-500, Atkinson Next and Mono 400-700
    for p in ("front.css", "overnight.css", "flow.css", "ds/bundle.css"):
        for m in re.finditer(r"font:\s*(?:italic\s+)?(\d{3})\s[^;]*var\(--font-display\)", (SITE / p).read_text(encoding="utf-8")):
            assert 300 <= int(m.group(1)) <= 500, f"{p}: Newsreader at {m.group(1)} is outside the face's 300-500"
        for m in re.finditer(r"font:\s*(?:italic\s+)?(\d{3})\s[^;]*var\(--font-(?:sans|mono)\)", (SITE / p).read_text(encoding="utf-8")):
            assert 400 <= int(m.group(1)) <= 700, f"{p}: a sans or mono weight of {m.group(1)} is outside the face's 400-700"


def test_404_page_is_self_contained_and_honest():
    """nginx serves site/404.html for any address that is not a file, at any depth: it needs nothing relative, carries its own
    tokens, holds still under reduced motion and is noindex."""
    html = (SITE / "404.html").read_text(encoding="utf-8")
    assert html.startswith("<!doctype html>") and 'name="robots" content="noindex, nofollow"' in html and 'name="viewport"' in html
    assert "<h1>No such floor.</h1>" in html and "Back to the lobby" in html and "Take the tour" in html
    assert 'href="/"' in html and 'href="/tour.html"' in html
    for a in re.findall(r'(?:href|src)="([^"#]+)"', html):
        assert a.startswith("/") or a.startswith("http"), f"404.html: {a!r} is relative, and would break at /a/b/c"
    assert not re.search(r"stealth|\bfleets?\b|\btonight\b|\bmoon\b|\bnightly\b|\bovernight\b", html, re.I)
    css = html.split("<style>", 1)[1].split("</style>", 1)[0]
    body = css.split("*, *::before", 1)[1]
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b|rgba?\(", body), "404.html: a raw colour outside the :root token block"
    assert "prefers-reduced-motion: reduce" in css and "animation: none" in css, "the lit window holds still under reduced motion"
    assert (SITE / "fonts" / "fonts.css").is_file()


def test_noscript_says_who_and_where_to_read():
    """With scripts off the page is not a dead end: the headline, who 33GOD is, a link to the raw manifest and one to the tour.
    This is the one place copy lives in index.html (and tour.html), so it is checked here."""
    for name in ("index.html", "tour.html"):
        ns = (SITE / name).read_text(encoding="utf-8").split("<noscript>", 1)[1].split("</noscript>", 1)[0]
        assert "<h1>A company built out of agents.</h1>" in ns, name
        assert "33GOD is a company staffed by AI agents and run by one human." in ns and 'href="manifest.json"' in ns, name
        assert not re.search(r"stealth|\bfleets?\b", ns, re.I)
    assert 'href="tour.html"' in (SITE / "index.html").read_text(encoding="utf-8").split("<noscript>", 1)[1]


VIDEO_HOST = "https://v.delo.sh/"


def test_front_videos_are_real_and_on_the_video_host():
    """piece.video: a real demo video on a flagship. Only v.delo.sh (the one video host) is ever linked, the mp4, poster and
    share page belong to one published video (same token), and the crop stays inside the frame. Holocene Auto has one."""
    F = manifest()["front"]
    seen = 0
    for f in F["flagships"]:
        v = f["piece"].get("video")
        if not v:
            continue
        seen += 1
        w = f"front.{f['id']}.piece.video"
        for k in ("page", "src", "poster", "size", "label", "tag", "open", "play", "pause"):
            assert v.get(k), f"{w}.{k} is missing"
        for k in ("page", "src", "poster"):
            assert v[k].startswith(VIDEO_HOST), f"{w}.{k}: {v[k]!r} is not on {VIDEO_HOST}"
        token = v["page"][len(VIDEO_HOST):].split("/")[0]
        assert re.fullmatch(r"[0-9a-f]{16}", token), f"{w}.page: no share token in {v['page']!r}"
        name = v["page"].rstrip("/").rsplit("/", 1)[1]
        assert v["src"].startswith(f"{VIDEO_HOST}{token}/{name}-") and v["src"].endswith(".mp4"), f"{w}.src is not this video's mp4"
        assert v["poster"].startswith(f"{VIDEO_HOST}{token}/{name}-") and v["poster"].endswith(".jpg"), f"{w}.poster is not this video's poster"
        W, H = v["size"]
        assert W > 0 and H > 0
        if "crop" in v:
            x, y, cw, ch = v["crop"]
            assert cw > 0 and ch > 0 and x >= 0 and y >= 0 and x + cw <= W and y + ch <= H, f"{w}.crop {v['crop']} is outside the {W}x{H} frame"
    assert seen >= 1 and F["flagships"][4]["piece"].get("video"), "Holocene Auto shows its real footage"
    js = (SITE / "front.js").read_text(encoding="utf-8")
    assert "var VIDEO_HOST = '" + VIDEO_HOST + "'" in js, "front.js draws videos only from the video host"


@pytest.mark.skipif(os.environ.get("OVERNIGHT_LIVE_LINKS") != "1", reason="set OVERNIGHT_LIVE_LINKS=1 (fetches https://v.delo.sh)")
def test_front_videos_are_live():
    import urllib.request
    for f in manifest()["front"]["flagships"]:
        v = f["piece"].get("video")
        if not v:
            continue
        page = urllib.request.urlopen(v["page"], timeout=20).read().decode("utf-8", "replace")
        assert v["src"] in page and v["poster"] in page, f"{f['id']}: the share page no longer plays this mp4/poster (republished?)"
        req = urllib.request.Request(v["src"], headers={"Range": "bytes=0-1"})
        with urllib.request.urlopen(req, timeout=20) as r:
            assert r.status == 206 and r.headers.get("Content-Type") == "video/mp4", f"{f['id']}: {v['src']} does not serve ranged mp4"


def test_front_sky_is_live_and_tokens_only():
    """The night sky is sky.js, not static dots: front.js draws no stars of its own, sky.js loads before front.js, and
    sky.js has no raw colour (every colour is a token read from the host, so a themed host re-colours it)."""
    idx = (SITE / "index.html").read_text(encoding="utf-8")
    assert idx.index('src="sky.js"') < idx.index('src="front.js"'), "sky.js must load before front.js mounts it"
    front = (SITE / "front.js").read_text(encoding="utf-8")
    assert "function stars(" not in front, "front.js still draws static stars"
    assert "window.G33Sky" in front and "S.mount(" in front and "data-sky-horizon" in front and "data-sky-emit" in front
    sky = (SITE / "sky.js").read_text(encoding="utf-8")
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", sky), "sky.js: a raw hex colour (use tokens)"
    assert not re.search(r"\[\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\]", sky), "sky.js: a raw [r, g, b] colour (use tokens)"
    assert "prefers-reduced-motion" in sky and "IntersectionObserver" in sky and "document.hidden" in sky


COMPANION_KINDS = {"crane", "power", "wave", "shop", "spark", "dawn", "fill", "lift"}


def _css_tokens():
    out = set()
    for f in SITE.rglob("*.css"):
        out |= set(re.findall(r"(--[a-z0-9-]+)\s*:", f.read_text(encoding="utf-8")))
    return out


def test_front_companion_schema():
    """The building companion's floors are data. Each is a front section, one authored effect, and one of the page's own colour tokens;
    the flagship floors read exactly as the header does. Nothing about the sections lives in tower.js."""
    M = manifest()
    F = M["front"]
    C = F["companion"]
    for k in ("nav", "open", "hint", "tip", "list", "lit", "notYet", "summary", "summaryLit", "dock", "floors"):
        assert C.get(k), f"front.companion.{k}"
    for k in ("open", "hint", "summary", "summaryLit", "dock"):
        assert "{lit}" in C[k] and "{of}" in C[k], f"front.companion.{k} says how many floors are lit: {{lit}} of {{of}}"
    assert C["open"].lower().startswith("open"), "the button's name is the action (it opens the floor list), then the count"
    for k in ("nav", "open", "hint", "tip", "list", "lit", "notYet", "summary", "summaryLit", "dock"):
        assert "\u2014" not in C[k] and "\u2013" not in C[k], f"front.companion.{k}: no dashes"
        assert not re.search(r"\b(night|fleet|stealth|midnight|overnight)\b", C[k], re.I), f"front.companion.{k}: a banned word"
    anchors = {"top", "flagships", "shelf", "org-band", "notices", "end", "counts", "briefing"} | {f"f-{f['id']}" for f in F["flagships"]}
    toks = _css_tokens()
    floors = C["floors"]
    assert 6 <= len(floors) <= 12, "a small tower: six to twelve floors"
    assert len({f["id"] for f in floors}) == len(floors), "one row per floor"
    assert [f["kind"] for f in floors if f["kind"] in COMPANION_KINDS] == [f["kind"] for f in floors] and len({f["kind"] for f in floors}) == len(floors), \
        f"each floor has its own effect, one of {sorted(COMPANION_KINDS)}"
    flagship = {f["id"]: f for f in F["flagships"]}
    last = -1
    for f in floors:
        assert set(f) == {"id", "to", "kind", "accent", "label"}, f"front.companion.floors[{f['id']}]: unexpected or missing keys {sorted(f)}"
        assert f["to"] in anchors, f"{f['id']}: points at {f['to']!r}, not a front anchor"
        assert f["accent"] in toks, f"{f['id']}: {f['accent']} is not a token (accents.css, ds/tokens.css)"
        if f["id"] in flagship:
            assert f["to"] == f"f-{f['id']}" and f["label"] == flagship[f["id"]]["name"], f"{f['id']}: a flagship floor is the flagship's own anchor and name"
            i = list(flagship).index(f["id"])
            assert i > last, "the flagship floors keep the page's order"
            last = i
    assert {f["id"] for f in floors} >= set(flagship), "every flagship has a floor"


def test_tower_is_a_module_that_knows_no_section():
    """tower.js is G33Tower, the way sky.js is G33Sky: it loads between sky.js and front.js, it draws in tokens, every storage call is in a try,
    and it knows none of this page's ids or words (front.js hands it the floors)."""
    idx = (SITE / "index.html").read_text(encoding="utf-8")
    assert idx.index('src="sky.js"') < idx.index('src="tower.js"') < idx.index('src="front.js"'), "script order: sky.js, tower.js, front.js"
    tw = (SITE / "tower.js").read_text(encoding="utf-8")
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b", tw), "tower.js: a raw hex colour (use tokens)"
    assert not re.search(r"\b(rgba?|hsla?|oklch|oklab)\(", tw), "tower.js: a colour function (use tokens; its number triples are floor coordinates, so sky.js's [r, g, b] scan does not apply)"
    assert "prefers-reduced-motion" in tw and "IntersectionObserver" in tw and "document.hidden" in tw
    assert "window.G33Tower" in tw and "innerHTML" not in tw, "tower.js builds DOM nodes: it never parses markup"
    for m in re.finditer(r"sessionStorage\.(getItem|setItem)", tw):
        assert "try {" in tw[max(0, m.start() - 60):m.start()], f"tower.js: a storage call outside a try near offset {m.start()}"
    M = manifest()
    ids = {"hero-bldg", "end-bldg", "briefing", "org-band", "scene", "notices", "shelf", "hdr"} | {f"f-{f['id']}" for f in M["front"]["flagships"]}
    for sid in sorted(ids):
        assert not re.search(r"""(['"])""" + re.escape(sid) + r"""\1|#""" + re.escape(sid) + r"\b", tw), f"tower.js names the page's own id {sid!r}: pass it in through create()"
    front = (SITE / "front.js").read_text(encoding="utf-8")
    assert "window.G33Tower" in front and "F.companion" in front and "tower.measure(" in front, "front.js hands tower.js the floors"
    assert "sessionStorage.getItem('front.tower')" not in front, "the tower owns its own memory"


def test_tower_css_moves_only_transforms_and_opacity_and_is_never_hover_only():
    """The companion's keyframes change transform and opacity only (the compositor never lays out), its colours are tokens, and a :hover
    on it only recolours or nudges: what a hover shows is also shown on :focus-visible."""
    css = (SITE / "front.css").read_text(encoding="utf-8")
    block = css.split("/* ---------- the building companion", 1)[1].split("/* ---------- forced colours ---------- */", 1)[0]
    kfs = re.findall(r"@keyframes (tw-[a-z]+) \{(.*)\}", block)
    assert len(kfs) >= 6, "the companion's effects are keyframes"
    for name, body in kfs:
        props = {d.split(":")[0].strip() for d in re.findall(r"[{;]\s*([a-z-]+\s*:[^;}]*)", body)}
        assert props <= {"opacity", "transform"}, f"{name} animates {props}: transform and opacity only"
    assert not re.search(r"#[0-9a-fA-F]{3,8}\b|rgba?\(", block), "the companion's CSS has a raw colour"
    for sel, decl in re.findall(r"([^{}]*:hover[^{}]*)\{([^{}]*)\}", block):
        assert re.search(r"(:focus-visible|:focus-within)", sel) or {d.split(":")[0].strip() for d in decl.split(";") if ":" in d} <= {"opacity", "transform", "color", "background", "border-color", "stroke"}, \
            f"front.css: {sel.strip()!r} shows something on hover alone"
    acc = (SITE / "accents.css").read_text(encoding="utf-8")
    for name in ("--tower-sky", "--tower-ring", "--tower-star", "--tower-earth", "--tower-road"):
        # the tower is a child of body, outside every [data-theme] band: a morning value could never apply, so there is none
        assert len(re.findall(re.escape(name) + r"\s*:", acc)) == 1, f"{name}: one value, theme-fixed (the plate is the same window of sky on every section)"
    assert "--tower-sky" not in acc.split('[data-theme="morning"] {', 1)[1].split("}", 1)[0], "a morning --tower-* value would be dead: the tower is outside the band"
    assert "tw-ping" in block and "will-change" in block, "every effect rings once; a flight is promoted to its own layer"
    assert "--tw-aux" not in block and "--tw-aux" not in (SITE / "tower.js").read_text(encoding="utf-8"), "no custom property is rewritten per flight frame"

# ---------------------------------------------------------------- the shelf (front.shelf[]): products that ship on their own in the store

STORE = "https://store.automaticai.io"
SHELF_STATUSES = ("on-sale", "preview")
SHELF_OPT_OUT = {}  # catalog id -> why the front page leaves it off; empty while every store product is on the shelf
STORE_REPO = Path(os.environ.get("STORE_REPO") or Path.home() / "code" / "storefront")


def _shelf():
    F = manifest()["front"]
    return F["shelfHead"], F["shelf"]


def test_front_shelf_schema():
    """One generic card per entry: the same schema, the same budgets, and nothing but a store page to link to."""
    H, shelf = _shelf()
    for k in ("after", "kicker", "title", "line", "asOf", "noOffer", "newTab", "stamp", "next"):
        assert H.get(k), f"front.shelfHead.{k}"
    assert "{date}" in H["asOf"], "the offer line is dated per card"
    assert shelf, "front.shelf is a list of at least one product"
    ids = [x["id"] for x in shelf]
    assert len(set(ids)) == len(ids), "one card per product"
    for x in shelf:
        w = f"front.shelf[{x['id']}]"
        # a date belongs to an offer: a card with nothing for sale has no "as of" line (it would read like a sale listing)
        want = {"id", "name", "status", "pill", "line", "chips", "offer", "href", "button"} | ({"asOf"} if x["offer"] else set())
        assert set(x) == want, f"{w}: unexpected or missing keys {sorted(x)}"
        assert x["status"] in SHELF_STATUSES, f"{w}.status must be one of {SHELF_STATUSES}"
        assert 1 <= len(x["chips"]) <= 3, f"{w}: up to three chips"
        assert all(c and isinstance(c, str) for c in x["chips"])
        # https only, on the store's own host: never a payment link, an APK, a bucket or another site
        assert x["href"].startswith(STORE + "/"), f"{w}.href must be a page on {STORE}"
        assert re.fullmatch(re.escape(STORE) + r"/[a-z0-9-]+/", x["href"]), f"{w}.href must be the product's own page, one path segment, no query: {x['href']}"
        assert not re.search(r"stripe|\.apk|s3\.delo\.sh", x["href"], re.I), f"{w}.href must not be a payment or download link"
        assert x["href"] == f"{STORE}/{x['id']}/", f"{w}: the page is /{x['id']}/"
        if x["status"] == "on-sale":
            assert x["offer"] and "$" in x["offer"], f"{w}: an on-sale product shows its price"
        else:
            assert x["offer"] is None, f"{w}: a product that is not on sale shows no price"
        assert not re.search(r"\bbuy\b|\bpurchase\b|\border\b", x["button"], re.I), f"{w}.button: the button opens a page, it does not buy"
        if x["offer"]:
            assert re.fullmatch(r"\d{1,2} [A-Z][a-z]{2} 20\d\d", x["asOf"]), f"{w}.asOf is a date like '23 Nov 2026'"
    # buyable first, not-on-sale last
    flags = [x["status"] == "on-sale" for x in shelf]
    assert flags == sorted(flags, reverse=True), "on-sale products come first, the rest last"
    # the shelf sits after the flagship it names, and that flagship's Next link lands on it, so the chain is not skipped
    F = manifest()["front"]
    after = [f for f in F["flagships"] if f["id"] == H["after"]]
    assert after, f"shelfHead.after names a flagship: {H['after']!r}"
    assert after[0]["next"]["to"] == "shelf", "the flagship before the shelf links Next to it"
    nxt = [f for f in F["flagships"] if f"f-{f['id']}" == H["next"]["to"]]
    assert nxt and F["flagships"].index(nxt[0]) == F["flagships"].index(after[0]) + 1, "the shelf's Next goes to the flagship after it"
    assert H["next"]["label"] == nxt[0]["name"]


def test_front_shelf_house_rules():
    H, shelf = _shelf()
    seen = 0
    for p, s in walk(manifest()["front"]):
        if p.startswith("shelf"):
            seen += 1
            assert not re.search(r"clone anyone|consent|verif|battery|emergency|google play|iphone|\bios\b|voxy\b|stripe|\.apk", s, re.I), f"front.{p}: a claim the store page does not make: {s!r}"
    assert seen > 10, "the claims check reached the shelf's strings"
    hm = [x for x in shelf if x["id"] == "heyma"]
    if hm:
        assert hm[0]["status"] == "preview", "HeyMa is a preview until the store says otherwise"


def _local_catalog():
    path = STORE_REPO / "site" / "products.json"
    return load(path) if path.exists() else None


@pytest.mark.skipif(_local_catalog() is None, reason=f"no store checkout at {STORE_REPO} (set STORE_REPO)")
def test_front_shelf_agrees_with_the_store_catalog_on_disk():
    """The same drift guard the network check runs, against the store repo's products.json, so it runs everywhere the repo is cloned."""
    _, shelf = _shelf()
    _compare_with_catalog(shelf, _local_catalog())


def _compare_with_catalog(shelf, catalog):
    by_id = {p["id"]: p for p in catalog["products"]}
    for x in shelf:
        p = by_id.get(x["id"])
        assert p, f"shelf[{x['id']}]: the store catalog has no such product"
        assert x["href"] == p["url"], f"shelf[{x['id']}].href {x['href']} != catalog url {p['url']}"
        assert x["name"] == p["name"], f"shelf[{x['id']}].name != catalog name"
        assert x["status"] == p["status"], f"shelf[{x['id']}].status {x['status']} != catalog status {p['status']}"
        assert x["pill"] == p["statusLabel"], f"shelf[{x['id']}].pill {x['pill']!r} != catalog statusLabel {p['statusLabel']!r}"
        assert x["offer"] == (p["offer"]["text"] if p["offer"] else None), f"shelf[{x['id']}].offer {x['offer']!r} != catalog offer {p['offer']!r}"
        assert x["line"] == p["tagline"], f"shelf[{x['id']}].line drifted from the catalog tagline"
        if x["offer"]:
            when = datetime.date.fromisoformat(catalog["updated"])
            assert x["asOf"] == f"{when.day} {when.strftime('%b %Y')}", f"shelf[{x['id']}].asOf {x['asOf']!r} != the catalog's updated date {catalog['updated']}: re-read the offer, then update both"
        # a claim the store page makes only for normal messages must not lose that word on the way to a card
        for text in [*x["chips"], x["line"], p["card"], p["tagline"]]:
            if re.search(r"\bcalls?\b", text, re.I):
                assert re.search(r"\bnormal\b", text, re.I), f"shelf[{x['id']}]: {text!r} says calls hold messages without 'normal' (the alarm channel plays over calls)"
    # a product the store lists must be on the shelf, unless it is named here on purpose
    missing = [i for i in by_id if i not in {x["id"] for x in shelf} and i not in SHELF_OPT_OUT]
    assert not missing, f"the store lists {missing} but front.shelf has no entry for it (add one, or list it in SHELF_OPT_OUT with a reason)"


LIVE_LINKS = os.environ.get("OVERNIGHT_LIVE_LINKS") == "1"


def _fetch(url):
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "33god-overnight-shelf-check"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.status, r.read().decode("utf-8", "replace")


@pytest.mark.skipif(not LIVE_LINKS, reason="set OVERNIGHT_LIVE_LINKS=1 (fetches https://store.automaticai.io)")
def test_front_shelf_matches_the_live_store():
    """Never trust a status code: /heyma/ once answered 200 with the store's home page. Each shelf link's own <title> must name the
    product, and the live catalog must agree on status, pill and price."""
    _, shelf = _shelf()
    status, body = _fetch(f"{STORE}/products.json")
    assert status == 200
    catalog = json.loads(body)
    _compare_with_catalog(shelf, catalog)
    by_id = {p["id"]: p for p in catalog["products"]}
    for x in shelf:
        status, html = _fetch(x["href"])
        assert status == 200, f"{x['href']}: HTTP {status}"
        m = re.search(r"<title>(.*?)</title>", html, re.S | re.I)
        title = re.sub(r"\s+", " ", m.group(1)).strip() if m else ""
        assert x["name"] in title, f"{x['href']}: <title> is {title!r}, which does not name {x['name']} (a soft 404 shows the store home page)"
        assert title == by_id[x["id"]]["title"], f"{x['href']}: <title> {title!r} != catalog title {by_id[x['id']]['title']!r}"
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))
        assert by_id[x["id"]]["platform"] in text, f"{x['href']}: the page never says the catalog platform {by_id[x['id']]['platform']!r}"
        if x["offer"]:
            price = re.search(r"\$\d+(?:\.\d\d)?", x["offer"]).group(0)
            assert price in html, f"{x['href']}: the page does not show the price {price} the shelf advertises"
        else:
            assert not re.search(r"\$\d", html), f"{x['href']}: the shelf says nothing is for sale but the page shows a price"


# ---------------------------------------------------------------- the pace: one press of Down is one section

PACE_KEYS = {"back", "launch", "settle", "smooth", "rush", "reach", "min", "dwell"}


def _share(v):
    return float(v[:-1]) / 100 if isinstance(v, str) and v.endswith("%") else v


def test_score_pace_shape():
    S = score()
    assert set(S.get("pace", {})) <= PACE_KEYS, f"unknown pace key(s) {set(S['pace']) - PACE_KEYS}"
    for k, v in S.get("pace", {}).items():
        assert isinstance(v, (int, float)) and v >= 0, f"pace.{k} must be a number of at least 0"
    assert S["pace"]["rush"] >= 1 and 0 <= S["pace"]["dwell"] <= 1
    d = S["defaults"]
    for k, fields in (("body", {"ms", "perStep", "play"}), ("out", {"len", "curve", "ms", "timing"}), ("in", {"ms", "hold"})):
        assert set(d.get(k, {})) <= fields, f"defaults.{k}: unknown field(s) {set(d.get(k, {})) - fields}"
    for m in S["majors"]:
        b = m.get("body")
        assert b and isinstance(b.get("ms"), (int, float)) and b["ms"] > 0, f"{m['id']}: every section needs body.ms (its pace is design)"
        play = b.get("play")
        assert play and len(play) == 2, f"{m['id']}: body.play must be [from, to]"
        a, z = _share(play[0]), _share(play[1])
        assert 0 <= a < z <= 1, f"{m['id']}: body.play {play} must run forward inside the body"
        assert set(b) <= {"ms", "play", "perStep"}, f"{m['id']}.body: unknown field(s)"
        for key in ("out", "in"):
            for f, v in (m.get(key) or {}).items():
                if f in ("ms", "hold", "settleMs"):
                    assert isinstance(v, (int, float)) and v >= 0, f"{m['id']}.{key}.{f} must be milliseconds"
        for mi in m.get("minors", []):
            assert "glide" not in mi, f"{m['id']}/{mi['id']}: `glide: false` is now `pace: false`"
            if "dwell" in mi:
                assert 0 <= mi["dwell"] <= 1, f"{m['id']}/{mi['id']}: dwell must be between 0 and 1"
            assert mi.get("pace", True) in (True, False)


def test_site_simulation_link():
    s = manifest()["site"]
    assert s["viewSimulationHref"].startswith("https://"), "the 3D simulation is a real link"
    assert 0 < len(s["viewSimulation"]) <= 24, "a longer label wraps the header"
    for k in ("next", "gauge", "gaugeText"):
        assert isinstance(s.get(k), str) and s[k].strip(), f"site.{k} must be a non-empty string"
    assert len(s["next"]) <= 40 and len(s["gauge"]) <= 60
    assert "{n}" in s["gaugeText"] and "{total}" in s["gaugeText"]
    assert len(s["scrollHint"]) <= 80, "the hero hint is one line under the buttons"


NODE = shutil.which("node")


@pytest.mark.skipif(not NODE, reason="node is not installed")
def test_score_stations_node():
    r = subprocess.run([NODE, str(Path(__file__).with_name("overnight_score_check.js"))], capture_output=True, text=True, env={**os.environ, "OVERNIGHT_SITE": str(SITE)})
    assert r.returncode == 0, r.stderr or r.stdout


# ---------------------------------------------------------------- optional: a real browser

LAYOUT = os.environ.get("OVERNIGHT_LAYOUT") == "1"


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _rgb(css: str) -> list[float]:
    """'rgb(236, 227, 205)' or 'rgba(...)' as [r, g, b]."""
    return [float(x) for x in re.findall(r"[\d.]+", css)[:3]]


def _contrast(a: list[float], b: list[float]) -> float:
    """WCAG contrast ratio of two [r, g, b] colours."""
    def lum(c):
        v = [x / 255 for x in c]
        v = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


class _Browser:
    VIEWPORTS = [(1280, 720), (1440, 860), (1920, 1080)]

    @pytest.fixture(scope="class")
    def server(self):
        port = _free_port()
        proc = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "-d", str(SITE)],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.8)
        yield f"http://127.0.0.1:{port}/"
        proc.terminate()

    @pytest.fixture(scope="class")
    def pw(self):
        sync = pytest.importorskip("playwright.sync_api")
        with sync.sync_playwright() as p:
            try:
                b = p.chromium.launch(args=["--disable-smooth-scrolling"])
            except Exception as e:  # chromium not installed
                pytest.skip(f"chromium will not launch: {e}")
            yield b
            b.close()


@pytest.mark.skipif(not LAYOUT, reason="set OVERNIGHT_LAYOUT=1 (needs playwright + chromium; about 2.5 minutes)")
class TestLayout(_Browser):

    def test_film_fits(self, server, pw):
        M, S = manifest(), score()
        problems = []
        for w, h in self.VIEWPORTS:
            pg = pw.new_page(viewport={"width": w, "height": h})
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            pg.goto(server + "tour.html?view=film")
            pg.wait_for_selector(".hud")
            for m in S["majors"]:
                for f in (0.1, 0.5, 0.9):
                    y = (m["start"] + (m["end"] - m["start"]) * f) * S["scale"] * h / 100
                    pg.evaluate(f"window.scrollTo(0,{y})")
                    pg.wait_for_timeout(700)
                    r = pg.evaluate("""() => {
                      const R = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return {top: r.top, bottom: r.bottom, left: r.left, right: r.right}; };
                      return { hud: R('.hud'), cap: R('.cap'), next: R('.next'), fail: !!document.querySelector('.fail'),
                               dir: R('.directory'), you: R('.org__you'), grid: R('.org__grid'), dept: R('.scard--dept') };
                    }""")
                    tag = f"{m['id']}@{f} {w}x{h}"
                    if r["fail"]:
                        problems.append(f"{tag}: the failure panel is showing")
                        continue
                    hb = r["hud"]["bottom"]
                    if r["hud"]["bottom"] - r["hud"]["top"] > 82:
                        problems.append(f"{tag}: header wrapped to {r['hud']['bottom'] - r['hud']['top']:.0f}px")
                    if r["cap"] and m["id"] not in ("ask",):
                        gap = 16 if m["id"] == "org-chart" else 24
                        if r["cap"]["top"] < hb + gap or r["cap"]["bottom"] > h - gap:
                            problems.append(f"{tag}: caption {r['cap']['top']:.0f}-{r['cap']['bottom']:.0f} outside {hb + gap:.0f}-{h - gap}")
                    c, n = r["cap"], r["next"]
                    if c and n and not (n["right"] <= c["left"] or n["left"] >= c["right"] or n["bottom"] <= c["top"] or n["top"] >= c["bottom"]):
                        problems.append(f"{tag}: the next-section caret {n} covers the caption {c}")
                    if m["id"] == "numbers" and r["dir"] and (r["dir"]["top"] < hb + 16 or r["dir"]["bottom"] > h - 16):
                        problems.append(f"{tag}: directory {r['dir']['top']:.0f}-{r['dir']['bottom']:.0f}")
                    if m["id"] in ("clock-records", "agents-desk") and f < 0.9 and (not r["dept"] or r["dept"]["top"] < hb + 8 or r["dept"]["bottom"] > h - 16):
                        problems.append(f"{tag}: department card {r['dept']}")
                    if m["id"] == "org-chart" and r["you"] and r["grid"] and (r["you"]["top"] < hb + 16 or r["grid"]["bottom"] > h - 16):
                        problems.append(f"{tag}: org chart {r['you']['top']:.0f}-{r['grid']['bottom']:.0f}")
            if errs:
                problems.append(f"{w}x{h}: console errors {errs[:3]}")
            pg.close()
        assert not problems, "\n".join(problems)

    def test_detail_popovers_stay_on_screen(self, server, pw):
        S = score()
        problems = []
        for w, h in self.VIEWPORTS:
            pg = pw.new_page(viewport={"width": w, "height": h})
            pg.goto(server + "tour.html?view=film")
            pg.wait_for_selector(".hud")
            for bid in ("numbers", "org-chart", "clock-records", "agents-desk"):
                m = next(x for x in S["majors"] if x["id"] == bid)
                pg.evaluate(f"window.scrollTo(0,{(m['start'] + (m['end'] - m['start']) * 0.6) * S['scale'] * h / 100})")
                pg.wait_for_timeout(900)
                hb = pg.evaluate("document.querySelector('.hud').getBoundingClientRect().bottom")
                for k in range(pg.locator(".has-detail").count()):
                    el = pg.locator(".has-detail").nth(k)
                    el.focus()
                    r = el.locator(".detail").bounding_box()
                    if not r or r["y"] < hb or r["y"] + r["height"] > h:
                        problems.append(f"{bid}[{k}] {w}x{h}: popover {r}")
            pg.close()
        assert not problems, "\n".join(problems)

    def test_log_view_lists_details(self, server, pw):
        M = manifest()
        pg = pw.new_page(viewport={"width": 390, "height": 844})
        pg.goto(server + "tour.html?view=log")
        pg.wait_for_selector(".logview")
        want = len({b["id"] for b in M["beats"] for v in b.get("copy", {}).values()
                    if isinstance(v, list) and any(isinstance(e, dict) and "detail" in e for e in v)})
        assert pg.locator("dl.logview__detail").count() >= want
        pg.close()


# ---------------------------------------------------------------- the front page in a real browser

FRONT_VIEWPORTS = [(360, 780), (412, 915), (820, 1180), (1024, 768), (1280, 720), (1440, 900), (1920, 1080)]


# Everything on the page the building companion must leave alone, measured against its rect: any visible text, any control, any picture.
_TOWER_HITS = """() => {
  const tw = G33Tower.list[0], me = tw.rect(), st = tw.stats();
  if (!me) return { state: st.state, size: st.size, me: null, hits: [] };
  const root = document.getElementById('tower');
  const hit = b => b.width > 1 && b.height > 1 && b.left < me.right && b.right > me.left && b.top < me.bottom && b.bottom > me.top;
  const vis = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const hits = [], rg = document.createRange(), walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    if (!/\\S/.test(n.nodeValue)) continue;
    const el = n.parentElement;
    if (!el || root.contains(el) || el.closest('script,style,noscript,.sr')) continue;
    if (!vis(el)) continue;
    rg.selectNodeContents(n);
    for (const b of rg.getClientRects()) if (hit(b)) { hits.push('text: ' + n.nodeValue.trim().slice(0, 32)); break; }
  }
  for (const el of document.querySelectorAll('a, button, input, textarea, select, form, video, img, svg')) {
    if (root.contains(el) || el.closest('.sr, .ex__sky') || !vis(el)) continue;  // the skyline along a section's foot is backdrop the tower stands in front of
    const b = el.getBoundingClientRect();
    if (hit(b)) hits.push(el.tagName.toLowerCase() + '.' + String(el.getAttribute('class') || el.id).slice(0, 24));
  }
  return { state: st.state, size: st.size, me: [me.left, me.top, me.right, me.bottom].map(Math.round), hits };
}"""

# A frame loop that remembers whether the tower was ever in flight.
_FLIGHT_WATCH = """() => { window.__flew = false; (function loop() { const t = G33Tower.list[0]; if (t && t.stats().flying) window.__flew = true; requestAnimationFrame(loop); })(); }"""


@pytest.mark.skipif(not LAYOUT, reason="set OVERNIGHT_LAYOUT=1 (needs playwright + chromium)")
class TestFront(_Browser):
    """Phone first: nothing under the fixed header, no sideways scroll, a pinned exhibit only if its whole stage fits."""

    def _open(self, pw, server, w, h, **kw):
        pg = pw.new_page(viewport={"width": w, "height": h}, **kw)
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        pg.goto(server)
        pg.wait_for_selector("html.ready")
        pg.errs = errs
        return pg

    def test_no_sideways_scroll_nothing_under_header(self, server, pw):
        problems = []
        for w, h in FRONT_VIEWPORTS:
            pg = self._open(pw, server, w, h)
            total = pg.evaluate("document.documentElement.scrollHeight")
            y = 0
            while y < total:
                pg.evaluate(f"window.scrollTo(0,{y})")
                pg.wait_for_timeout(120)
                r = pg.evaluate("""() => {
                  const hb = document.querySelector('.hdr').getBoundingClientRect().bottom;
                  const bad = [];
                  for (const e of document.querySelectorAll('h1,h2,h3,.btn,.cta,.chip,.fig,.fact')) {
                    if (getComputedStyle(e).display === 'none') continue;  // hidden on purpose (the phone drops counts the hero already has)
                    const b = e.getBoundingClientRect();
                    if (!b.width || b.right > innerWidth + 0.5 || b.left < -0.5) bad.push(e.className + ' x ' + Math.round(b.left) + '-' + Math.round(b.right));
                  }
                  return { sx: document.documentElement.scrollWidth - innerWidth, hb, bad };
                }""")
                if r["sx"] > 0:
                    problems.append(f"{w}x{h}@{y}: scrolls sideways by {r['sx']}px")
                if r["bad"]:
                    problems.append(f"{w}x{h}@{y}: off the sides {r['bad'][:3]}")
                y += int(h * 0.8)
            if pg.errs:
                problems.append(f"{w}x{h}: console errors {pg.errs[:3]}")
            pg.close()
        assert not problems, "\n".join(problems)

    def test_header_fits_on_a_phone(self, server, pw):
        for w, h in ((360, 780), (412, 915)):
            pg = self._open(pw, server, w, h)
            r = pg.evaluate("""() => { const q = s => document.querySelector(s).getBoundingClientRect();
              return { hdr: q('.hdr'), cta: q('.cta'), brand: q('.brand'), nav: q('.hdr nav') }; }""")
            assert r["hdr"]["height"] <= 60, f"{w}: header is {r['hdr']['height']}px tall"
            assert r["cta"]["right"] <= w and r["nav"]["right"] <= r["cta"]["left"] + 1, f"{w}: the CTA covers the nav {r}"
            assert r["cta"]["width"] <= 48, f"{w}: the phone CTA is compact, not full size ({r['cta']['width']}px)"
            small = pg.evaluate("""() => [...document.querySelectorAll('.hdr .nav a, .hdr .cta, .hdr .brand')].map(e => { const b = e.getBoundingClientRect(); return [e.className || e.id || e.tagName, Math.round(b.width), Math.round(b.height)]; }).filter(x => x[1] < 44 || x[2] < 44)""")
            assert not small, f"{w}: header tap targets under 44px: {small}"
            pg.close()

    def test_one_primary_button_on_the_first_phone_screen(self, server, pw):
        pg = self._open(pw, server, 360, 780)
        n = pg.evaluate("""() => [...document.querySelectorAll('.btn')].filter(b => { const r = b.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 && getComputedStyle(b).display !== 'none'; }).length""")
        assert n == 1, f"{n} buttons on the first screen"
        pg.close()

    def test_hero_index_is_two_columns_on_a_phone(self, server, pw):
        pg = self._open(pw, server, 360, 780)
        xs = pg.evaluate("""() => [...document.querySelectorAll('.hero__idx .tiles > *')].map(e => Math.round(e.getBoundingClientRect().left))""")
        assert len(xs) == 5 and len(set(xs)) <= 2, f"flagship tiles are not a 2-column grid: lefts {xs}"
        pg.close()

    def test_pins_only_when_the_whole_stage_fits(self, server, pw):
        problems = []
        for w, h in FRONT_VIEWPORTS:
            pg = self._open(pw, server, w, h)
            pg.wait_for_timeout(400)
            info = pg.evaluate("""() => { const hdr = document.querySelector('.hdr').getBoundingClientRect().height;
              return [...document.querySelectorAll('.ex')].map(ex => ({ id: ex.id, pinned: ex.classList.contains('is-pinned'),
                need: ex.querySelector('.ex__stage').firstElementChild.getBoundingClientRect().height, avail: innerHeight - hdr })); }""")
            for e in info:
                if e["pinned"] and e["need"] > e["avail"] + 1:
                    problems.append(f"{w}x{h}: {e['id']} is pinned but needs {e['need']:.0f}px of {e['avail']:.0f}")
            if w <= 412 and any(e["pinned"] for e in info):
                problems.append(f"{w}x{h}: an exhibit pinned on a phone")
            pg.close()
        assert not problems, "\n".join(problems)

    def test_beats_advance_with_scroll(self, server, pw):
        for w, h in ((360, 780), (1280, 720)):
            pg = self._open(pw, server, w, h)
            seen = set()
            ex = pg.locator("#f-gateway")
            top = pg.evaluate("document.querySelector('#f-gateway').getBoundingClientRect().top + scrollY")
            hh = pg.evaluate("document.querySelector('#f-gateway').offsetHeight")
            for f in (0.05, 0.35, 0.7, 0.95):
                pg.evaluate(f"window.scrollTo(0,{top + hh * f - h * 0.4})")
                pg.wait_for_timeout(250)
                seen.add(ex.get_attribute("data-step"))
            assert len(seen) >= 2, f"{w}x{h}: gateway never changes step ({seen})"
            pg.close()

    def test_old_tour_links_go_to_the_tour(self, server, pw):
        M = manifest()
        for q, want in (("?view=film", "tour.html?view=film"), ("?pace=0.2", "tour.html?pace=0.2"), ("#flume", "tour.html#flume"), ("#ask", "tour.html#ask")):
            pg = pw.new_page(viewport={"width": 390, "height": 844})
            pg.goto(server + q)
            pg.wait_for_url(re.compile(re.escape(want) + "$"), timeout=8000)
            pg.close()
        pg = pw.new_page(viewport={"width": 390, "height": 844})
        pg.goto(server + "#f-gateway")
        pg.wait_for_selector("html.ready")
        assert pg.url.endswith("/#f-gateway") and "tour.html" not in pg.url
        pg.close()
        assert M["beats"], "tour beats exist"

    def test_reduced_motion_shows_final_states_and_never_pins(self, server, pw):
        pg = self._open(pw, server, 1440, 900, reduced_motion="reduce")
        assert pg.evaluate("document.documentElement.classList.contains('flat')")
        assert pg.evaluate("document.querySelectorAll('.ex.is-pinned').length") == 0
        steps = pg.evaluate("[...document.querySelectorAll('.ex')].map(e => [e.dataset.step, e.dataset.steps])")
        assert all(int(a) == int(b) - 1 for a, b in steps), f"reduced motion shows the final step: {steps}"
        pg.close()

    def test_night_sky_is_live_where_it_is_seen(self, server, pw):
        """sky.js: the hero sky, one per skyline strip and the PJangler crane mount; a field on screen animates and draws,
        a field far off screen is paused, and nothing reaches past the page's right edge."""
        for w, h in ((390, 844), (1440, 900)):
            pg = self._open(pw, server, w, h)
            pg.wait_for_timeout(400)
            st = pg.evaluate("G33Sky.stats()")
            hosts = [x["host"] for x in st]
            assert hosts.count("ex__sky") == len(pg.query_selector_all(".ex__sky")) >= 4, f"{w}: a strip has no sky: {hosts}"
            assert "hero__art" in hosts and "pj__sky" in hosts, f"{w}: {hosts}"
            hero = st[hosts.index("hero__art")]
            assert hero["live"] and hero["stars"] > 40 and hero["emitters"] >= 6 and hero["skyline"] == 2, f"{w}: hero sky {hero}"
            f0 = hero["frames"]; pg.wait_for_timeout(600)
            assert pg.evaluate("G33Sky.stats()")[hosts.index("hero__art")]["frames"] > f0 + 5, f"{w}: the hero sky is not animating"
            lit = pg.evaluate("""() => { const c = document.querySelector('.hero__art > canvas.g33-sky'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
              let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n; }""")
            assert lit > 150, f"{w}: the hero sky drew {lit} pixels"
            right = pg.evaluate("Math.max(...[...document.querySelectorAll('canvas.g33-sky')].map(c => c.getBoundingClientRect().right))")
            assert right <= pg.evaluate("document.documentElement.clientWidth") + 0.5, f"{w}: a sky reaches past the page ({right})"
            pg.evaluate("document.querySelector('#f-heyma .ex__sky').scrollIntoView({block: 'center'})")
            pg.wait_for_timeout(500)
            st = pg.evaluate("G33Sky.stats()")
            assert not st[hosts.index("hero__art")]["live"], f"{w}: the hero sky still animates off screen"
            assert any(x["live"] for x in st if x["host"] == "ex__sky"), f"{w}: no strip sky animates on screen"
            assert not pg.errs, pg.errs
            pg.close()

    def test_night_sky_is_still_under_reduced_motion(self, server, pw):
        pg = self._open(pw, server, 1440, 900, reduced_motion="reduce")
        pg.wait_for_timeout(300)
        a = pg.evaluate("G33Sky.stats()")
        pg.wait_for_timeout(800)
        b = pg.evaluate("G33Sky.stats()")
        assert a and all(x["flat"] for x in a), a
        assert [x["frames"] for x in a] == [x["frames"] for x in b], f"reduced motion animates the sky: {a} -> {b}"
        assert all(x["motes"] == 0 for x in b), "reduced motion releases sparks"
        lit = pg.evaluate("""() => { const c = document.querySelector('.hero__art > canvas.g33-sky'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n; }""")
        assert lit > 150, f"reduced motion still shows a sky (one still frame): {lit} pixels"
        pg.close()

    def test_ask_form_posts_the_briefing_signup(self, server, pw):
        A = manifest()["front"]["ask"]
        for status, body in ((200, '{"ok": true, "id": "x"}'), (500, '{"ok": false, "error": "' + A["error"] + '"}')):
            pg = self._open(pw, server, 390, 844)
            sent = []

            def answer(route, request, st=status, bd=body):
                sent.append(request.post_data)
                route.fulfill(status=st, content_type="application/json", body=bd)
            pg.route("**/_forms/briefing", answer)
            pg.evaluate("document.querySelector('#briefing').scrollIntoView()")
            pg.fill("#briefing input[type=email]", "someone@example.com")
            pg.click("#briefing button[type=submit]")
            pg.wait_for_timeout(500)
            assert sent and "someone@example.com" in sent[0], "the address goes to /_forms/briefing"
            text = pg.inner_text("#briefing")
            if status == 200:
                assert A["done"] in text and pg.locator("#ask-form").count() == 0
            else:
                assert A["error"] in text and pg.locator("#ask-form button").is_enabled(), "a failed post says so and lets you retry"
            pg.close()


    # ---- the noticeboard, the closing scene and the small delights

    @staticmethod
    def _stub_briefing(pg, status=201):
        body = '{"ok": true, "id": "x"}' if status < 300 else '{"ok": false, "error": "no"}'
        pg.route("**/_forms/briefing", lambda route, request: route.fulfill(status=status, content_type="application/json", body=body))

    @staticmethod
    def _wall_settled(pg):
        """Scroll the whole board past once: every sheet lands as it comes into view, and stays landed."""
        pg.evaluate("document.getElementById('notices').scrollIntoView()")
        pg.wait_for_timeout(250)  # a frame must be drawn with the sheets in view, or they never see themselves arrive
        for _ in range(14):
            pg.evaluate("window.scrollBy(0, innerHeight * 0.5)")
            pg.wait_for_timeout(250)
            if pg.evaluate("document.getElementById('notices').getBoundingClientRect().bottom < 0"):
                break
        pg.wait_for_timeout(1800)
        pg.evaluate("document.getElementById('notices').scrollIntoView()")
        pg.wait_for_timeout(200)

    def test_noticeboard_is_seven_pinned_notes_that_fit_every_viewport(self, server, pw):
        N = manifest()["front"]["notices"]
        problems = []
        for w, h in FRONT_VIEWPORTS:
            pg = self._open(pw, server, w, h)
            self._wall_settled(pg)
            r = pg.evaluate("""() => { const notes = [...document.querySelectorAll('#notices .sheet')];
              const px = (n, s) => parseFloat(getComputedStyle(n.querySelector(s)).fontSize);
              return { sx: document.documentElement.scrollWidth - innerWidth,
                titles: notes.map(n => n.querySelector('h3').textContent),
                acc: notes.map(n => n.dataset.acc),
                pins: notes.map(n => !!n.querySelector('.sheet__pin')),
                rects: notes.map(n => { const b = n.getBoundingClientRect(); return [b.left, b.right, b.top, b.bottom]; }),
                tilt: notes.map(n => { const m = new DOMMatrix(getComputedStyle(n).transform); return Math.atan2(m.b, m.a) * 180 / Math.PI; }),
                pre: notes.filter(n => n.classList.contains('pre')).length,
                op: notes.map(n => +getComputedStyle(n).opacity),
                px: notes.map(n => [px(n, '.sheet__date'), px(n, 'h3'), px(n, '.sheet__body'), px(n, '.sheet__rule'), px(n, '.sheet__rule span')]) }; }""")
            tag = f"{w}x{h}"
            if r["titles"] != [n["title"] for n in N["items"]]:
                problems.append(f"{tag}: the notes are not the manifest's seven, in order: {r['titles']}")
            if r["acc"] != [n["pin"] for n in N["items"]] or not all(r["pins"]):
                problems.append(f"{tag}: every note needs a pin in its flagship's colour")
            if r["sx"] > 0:
                problems.append(f"{tag}: the wall scrolls sideways by {r['sx']}px")
            for i, (l, rt, _t, _b) in enumerate(r["rects"]):
                if l < -0.5 or rt > w + 0.5:
                    problems.append(f"{tag}: note {i} leaves the screen ({l:.0f}..{rt:.0f})")
            if r["pre"] or any(o < 0.99 for o in r["op"]):
                problems.append(f"{tag}: notes that have been scrolled past are still off the wall (pre {r['pre']}, opacity {r['op']})")
            if w <= 430:
                if max(abs(t) for t in r["tilt"]) > 0.61:
                    problems.append(f"{tag}: a phone note leans {max(abs(t) for t in r['tilt']):.2f}deg (limit 0.6)")
                if min(min(row) for row in r["px"]) < 14:
                    problems.append(f"{tag}: note text under 14px: {r['px']}")
                for a, b in zip(r["rects"], r["rects"][1:]):
                    if b[2] < a[3] - 6:
                        problems.append(f"{tag}: the phone wall is one column, but a note starts at {b[2]:.0f} above the last one's end {a[3]:.0f}")
            else:
                if max(abs(t) for t in r["tilt"]) > 2.05 or max(abs(t) for t in r["tilt"]) < 0.5:
                    problems.append(f"{tag}: tilts should read as hand-pinned, between 0.5 and 2deg: {r['tilt']}")
            if w >= 1000:
                tops = [x[2] for x in r["rects"]]
                if not (max(tops[:3]) - min(tops[:3]) < 120 and tops[6] > max(tops[:6]) and r["rects"][6][1] - r["rects"][6][0] > r["rects"][0][1] - r["rects"][0][0]):
                    problems.append(f"{tag}: wide wall should be three across, then the form note alone and wider: {tops}")
            pg.close()
        assert not problems, "\n".join(problems)

    def test_noticeboard_ink_is_readable_on_the_paper(self, server, pw):
        for theme in ("night", "morning"):
            pg = self._open(pw, server, 360, 780)
            if theme == "morning":
                pg.evaluate("document.querySelector('#notices').setAttribute('data-theme', 'morning')")
            self._wall_settled(pg)
            rows = pg.evaluate("""() => { const n = document.querySelector('#notices .sheet');
              const bg = getComputedStyle(n).backgroundColor;
              return ['.sheet__date', 'h3', '.sheet__body', '.sheet__rule', '.sheet__rule span'].map(s => [s, getComputedStyle(n.querySelector(s)).color, bg]); }""")
            for sel, fg, bg in rows:
                c = _contrast(_rgb(fg), _rgb(bg))
                assert c >= 4.5, f"{theme}: {sel} is {c:.2f}:1 on the paper (needs 4.5)"
            pg.close()

    def test_notes_settle_onto_the_wall_once(self, server, pw):
        pg = self._open(pw, server, 390, 844)
        assert pg.evaluate("document.querySelectorAll('#notices .sheet.pre').length") == 7, "notes below the fold wait off the wall until they come into view"
        pg.evaluate("document.querySelector('#notices .sheet:last-child').scrollIntoView({block: 'center'})")
        pg.wait_for_timeout(1900)
        assert pg.evaluate("(() => { const n = document.querySelector('#notices .sheet:last-child'); return !n.classList.contains('pre') && +getComputedStyle(n).opacity > 0.99; })()"), "the note in view has settled"
        pg.evaluate("window.scrollTo(0, 0)")
        pg.wait_for_timeout(300)
        pg.evaluate("document.querySelector('#notices .sheet:last-child').scrollIntoView({block: 'center'})")
        pg.wait_for_timeout(300)
        assert pg.evaluate("document.querySelector('#notices .sheet:last-child').classList.contains('pre')") is False, "a note settles once, never again"
        pg.close()

    def test_noticeboard_and_scene_are_final_and_still_under_reduced_motion(self, server, pw):
        pg = self._open(pw, server, 390, 844, reduced_motion="reduce")
        r = pg.evaluate("""() => ({ flat: document.documentElement.classList.contains('flat'),
          pre: document.querySelectorAll('.sheet.pre').length,
          op: [...document.querySelectorAll('.sheet')].map(n => +getComputedStyle(n).opacity),
          td: [...document.querySelectorAll('.sheet')].map(n => getComputedStyle(n).transitionDuration) })""")
        assert r["flat"] and r["pre"] == 0 and all(o == 1 for o in r["op"]), f"reduced motion shows every note in its final place: {r}"
        assert all(t in ("0s", "0s, 0s") for t in r["td"]), f"nothing on a note transitions under reduced motion: {r['td']}"
        pg.evaluate("document.getElementById('scene').scrollIntoView()")
        pg.wait_for_timeout(500)
        a = pg.evaluate("""() => ({ you: getComputedStyle(document.getElementById('end-win')).animationName,
          sway: getComputedStyle(document.querySelector('#scene .sway')).animationName,
          lift: getComputedStyle(document.querySelector('#scene .lift')).transitionDuration })""")
        assert a["you"] == "none" and a["sway"] == "none" and a["lift"] in ("0s",), f"the closing scene is still under reduced motion: {a}"
        pg.close()

    def test_closing_scene_keeps_one_dark_window_and_the_count_is_one_numeral(self, server, pw):
        F = manifest()["front"]
        A = F["ask"]
        for w, h in ((360, 780), (412, 915), (820, 1180), (1440, 900)):
            pg = self._open(pw, server, w, h)
            pg.evaluate("document.getElementById('briefing').scrollIntoView()")
            pg.wait_for_timeout(300)
            r = pg.evaluate("""() => { const probe = c => { const d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; };
              const dark = probe('var(--window-dark)'), you = probe('var(--window-you)');
              const panes = [...document.querySelectorAll('#end-bldg rect.d')];
              const win = document.getElementById('end-win'), sc = document.getElementById('scene').getBoundingClientRect(), form = document.querySelector('#briefing .ask__in').getBoundingClientRect();
              const n = document.querySelector('.fig--you .fig__n'), ncs = getComputedStyle(n);
              const others = [...document.querySelectorAll('.fig:not(.fig--you)')].map(f => { const b = f.getBoundingClientRect(); return [getComputedStyle(f).display, Math.round(b.top), parseFloat(getComputedStyle(f.querySelector('.fig__n')).fontSize)]; });
              return { panes: panes.length, endDark: getComputedStyle(win).fill === dark, outlined: getComputedStyle(win).stroke === you,
                cap: document.getElementById('scene-cap').textContent, aria: document.getElementById('end-bldg').getAttribute('aria-label'),
                role: document.getElementById('end-bldg').getAttribute('role'), sc: [sc.left, sc.right, sc.top, sc.bottom], form: [form.left, form.right, form.top, form.bottom],
                numeral: { size: parseFloat(ncs.fontSize), color: ncs.color, text: n.textContent }, you, others, sx: document.documentElement.scrollWidth - innerWidth }; }""")
            tag = f"{w}x{h}"
            assert r["panes"] >= 96 and r["endDark"] and r["outlined"], f"{tag}: ninety-six panes under the lit ones, and the new floor's window dark and outlined in ochre: {r['panes']} panes, dark {r['endDark']}"
            assert r["cap"] == A["sceneCaption"] and r["aria"] == A["sceneAria"] and r["role"] == "img", f"{tag}: the scene says what the manifest says"
            assert r["numeral"]["text"] == "1" and r["numeral"]["size"] >= 150 and r["numeral"]["color"] == r["you"], f"{tag}: '1 human' is one oversized ochre numeral: {r['numeral']}"
            assert r["sx"] <= 0, f"{tag}: scrolls sideways by {r['sx']}px"
            if w < 760:
                assert all(o[0] == "none" for o in r["others"]), f"{tag}: the phone's closing band says only '1 human': {r['others']}"
                assert r["sc"][3] <= r["form"][2] + 2, f"{tag}: on a phone the building is above the form {r['sc']} {r['form']}"
            else:
                assert all(o[0] != "none" for o in r["others"]) and len({o[1] for o in r["others"]}) == 1 and all(o[2] < 20 for o in r["others"]), f"{tag}: the other counts are one quiet row under the numeral: {r['others']}"
            if w >= 900:
                assert r["sc"][1] <= r["form"][0] + 2, f"{tag}: on a wide screen the building stands beside the form {r['sc']} {r['form']}"
            pg.close()

    def test_signup_lights_the_window_and_a_failure_does_not(self, server, pw):
        A = manifest()["front"]["ask"]
        for w, h in ((360, 780), (1440, 900)):
            for status in (201, 500):
                pg = self._open(pw, server, w, h)
                self._stub_briefing(pg, status)
                pg.evaluate("document.getElementById('briefing').scrollIntoView()")
                pg.fill("#briefing input[type=email]", "someone@example.com")
                pg.click("#briefing button[type=submit]")
                if status == 201:
                    pg.wait_for_selector("#scene.is-lit", timeout=4000)
                    r = pg.evaluate("""() => { const d = document.createElement('div'); d.style.color = 'var(--window-you)'; document.body.appendChild(d); const you = getComputedStyle(d).color; d.remove();
                      const st = (window.G33Sky ? G33Sky.stats() : []).filter(s => s.host === 'end')[0];
                      return { fill: getComputedStyle(document.getElementById('end-win')).fill, you, form: !!document.getElementById('ask-form'),
                        cap: document.getElementById('scene-cap').textContent, aria: document.getElementById('end-bldg').getAttribute('aria-label'),
                        emit: st ? st.emitters : -1, down: document.getElementById('scene').classList.contains('is-down') }; }""")
                    assert r["fill"] == r["you"] and r["down"] and not r["form"], f"{w}: the window lights in your colour and the form is replaced: {r}"
                    assert r["cap"] == A["sceneLit"] and r["aria"] == A["sceneLitAria"], f"{w}: the scene says it is lit: {r}"
                    assert r["emit"] >= 1, f"{w}: the lit window is a spark emitter in the ending's sky (stats: {r['emit']})"
                    assert A["done"] in pg.inner_text("#briefing")
                else:
                    pg.wait_for_timeout(1500)
                    r = pg.evaluate("({ lit: document.getElementById('scene').classList.contains('is-lit'), down: document.getElementById('scene').classList.contains('is-down'), form: !!document.getElementById('ask-form'), on: !document.querySelector('#ask-form button').disabled })")
                    assert not r["lit"] and not r["down"] and r["form"] and r["on"], f"{w}: a failed post leaves the window dark and the form ready: {r}"
                    assert A["error"] in pg.inner_text("#briefing") or "no" in pg.inner_text("#briefing")
                pg.close()

    def test_signup_just_lights_the_window_under_reduced_motion(self, server, pw):
        pg = self._open(pw, server, 390, 844, reduced_motion="reduce")
        self._stub_briefing(pg)
        pg.evaluate("document.getElementById('briefing').scrollIntoView()")
        pg.fill("#briefing input[type=email]", "someone@example.com")
        pg.click("#briefing button[type=submit]")
        pg.wait_for_selector("#scene.is-lit", timeout=500)
        assert pg.evaluate("document.querySelectorAll('canvas.g33-sky--sparks').length") == 0, "no sparks under reduced motion"
        pg.close()

    # ---- the building companion (tower.js) ----

    def _read_all(self, pg, step=0.4):
        """Read the page the way a person does: down in steps, a beat in each, then let the last of the lights play. Returns the tower's
        state at every step."""
        total = pg.evaluate("document.documentElement.scrollHeight - innerHeight")
        h = pg.evaluate("innerHeight")
        states, y = [], 0
        while y < total:
            pg.evaluate(f"window.scrollTo(0, {y})")
            pg.wait_for_timeout(90)
            states.append(pg.evaluate("G33Tower.list[0].stats().state"))
            y += int(h * step)
        pg.evaluate(f"window.scrollTo(0, {total})")
        pg.wait_for_function("(() => { const s = G33Tower.list[0].stats(); return s.queued === 0 && !s.flying; })()", timeout=9000)
        pg.wait_for_timeout(300)
        states.append(pg.evaluate("G33Tower.list[0].stats().state"))
        return states

    def test_tower_floats_in_the_free_gutter_and_never_covers_anything(self, server, pw):
        """At twelve scroll stops on a wide screen the little tower is there once the hero has gone, it never touches a word, a control, a
        picture or the form, and the ending hands it over to the closing building."""
        problems = []
        for w, h, size in ((1440, 900, 56), (1920, 1080, 112)):
            pg = self._open(pw, server, w, h)
            total = pg.evaluate("document.documentElement.scrollHeight - innerHeight")
            seen = []
            for i in range(12):
                pg.evaluate(f"window.scrollTo(0, {round(total * i / 11)})")
                pg.wait_for_timeout(1000)
                r = pg.evaluate(_TOWER_HITS)
                seen.append(r["state"])
                if r["hits"]:
                    problems.append(f"{w}x{h} stop {i}: the tower {r['me']} covers {r['hits'][:4]}")
                if r["me"]:
                    assert r["size"] == size, f"{w}x{h}: the tower is {size}px wide here, not {r['size']}"
                    edge = {56: 10, 84: 16, 112: 24}[size]
                    assert r["me"][0] >= edge - 1 and r["me"][2] <= w and r["me"][3] <= h - 16 + 1, f"{w}x{h} stop {i}: the tower is on screen with its margin ({edge}px at the left, 16px below) {r['me']}"
            assert seen[0] == "hero" and seen[1] == "corner", f"{w}x{h}: the tower is the hero's own building at the top and a corner companion once the hero has gone: {seen}"
            assert seen[-1] == "dock", f"{w}x{h}: at the very end it has docked into the closing building: {seen}"
            assert "corner" in seen[1:-1], f"{w}x{h}: it rides along through the middle of the page: {seen}"
            assert not pg.errs, f"{w}x{h}: console errors {pg.errs[:3]}"
            pg.close()
        assert not problems, "\n".join(problems)

    def test_tower_never_floats_on_a_phone_or_tablet_but_the_closing_building_carries_the_state(self, server, pw):
        C = manifest()["front"]["companion"]
        for w, h in ((360, 780), (412, 915), (820, 1180), (1024, 768)):
            pg = self._open(pw, server, w, h)
            states = self._read_all(pg)
            r = pg.evaluate("""() => { const tw = G33Tower.list[0], st = tw.stats(), root = document.getElementById('tower');
              const lit = [...document.querySelectorAll('#end-bldg rect.w[data-f]')].filter(r => +getComputedStyle(r).opacity > .5).length;
              return { st, shown: getComputedStyle(root).visibility, rect: tw.rect(), lit, sum: document.getElementById('scene-sum').textContent,
                focusable: [...root.querySelectorAll('button, a')].filter(e => e.checkVisibility({ checkVisibilityCSS: true })).length }; }""")
            tag = f"{w}x{h}"
            assert not ({"corner", "fly"} & set(states)), f"{tag}: the tower never floats here: {states}"
            assert r["shown"] == "hidden" and r["rect"] is None and r["focusable"] == 0, f"{tag}: nothing of it is on screen or in the tab order: {r}"
            assert r["st"]["lit"] == r["st"]["of"] == len(C["floors"]), f"{tag}: it still keeps count: {r['st']}"
            assert r["lit"] >= 60, f"{tag}: the closing building carries every floor you read ({r['lit']} lit windows)"
            assert r["sum"] == C["summary"].replace("{lit}", str(r["st"]["lit"])).replace("{of}", str(r["st"]["of"])), f"{tag}: and says so aloud: {r['sum']!r}"
            assert not pg.errs, f"{tag}: console errors {pg.errs[:3]}"
            pg.close()

    def test_floors_light_cumulatively_and_a_reload_remembers_them_but_a_new_tab_does_not(self, server, pw):
        C = manifest()["front"]["companion"]
        ctx = pw.new_context(viewport={"width": 1440, "height": 900})  # one browser, two tabs: sessionStorage is the tab's own
        pg = ctx.new_page()
        pg.goto(server)
        pg.wait_for_selector("html.ready")
        assert pg.evaluate("G33Tower.list[0].stats().lit") == 0, "a fresh visit starts with only the lobby lit"
        seq, y = [], 0
        total = pg.evaluate("document.documentElement.scrollHeight - innerHeight")
        while y < total:
            pg.evaluate(f"window.scrollTo(0, {y})")
            pg.wait_for_timeout(120)
            seq.append(pg.evaluate("G33Tower.list[0].stats().lit"))
            y += 360
        pg.wait_for_function("G33Tower.list[0].stats().queued === 0", timeout=9000)
        seq.append(pg.evaluate("G33Tower.list[0].stats().lit"))
        assert seq == sorted(seq) and seq[0] <= 1 and seq[-1] == len(C["floors"]), f"floors light as you read and never go dark: {seq}"
        assert len({v for v in seq}) >= 5, f"they light one section at a time, not all at once: {seq}"
        kept = json.loads(pg.evaluate("sessionStorage.getItem('front.tower')"))
        assert set(kept["r"]) | set(kept["u"]) >= {f["id"] for f in C["floors"]}, f"the tab remembers what was read: {kept}"
        pg.reload()
        pg.wait_for_selector("html.ready")
        r = pg.evaluate("(() => { const s = G33Tower.list[0].stats(); return [s.lit, s.queued, document.querySelectorAll('#tower .tw-l.is-on').length]; })()")
        assert r[0] == len(C["floors"]) and r[1] == 0 and r[2] > 40, f"a reload brings the lit floors straight back, nothing replays: {r}"
        pg2 = ctx.new_page()
        pg2.goto(server)
        pg2.wait_for_selector("html.ready")
        assert pg2.evaluate("G33Tower.list[0].stats().lit") == 0, "a new tab starts fresh: the memory is the tab's, not the browser's"
        ctx.close()

    def test_each_floor_lights_its_one_effect_in_its_own_colour(self, server, pw):
        """One authored effect a section, each in the colour of its floor, and the one dark window of the thirteenth floor stays dark."""
        C = manifest()["front"]["companion"]
        pg = self._open(pw, server, 1440, 900)
        self._read_all(pg)
        r = pg.evaluate("""() => { const tw = G33Tower.list[0], s = tw.snapshot(), root = document.getElementById('tower'), probe = c => { const d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; };
          const by = {}; for (const c of Object.values(s.cells)) (by[c.t] = by[c.t] || []).push([c.f, c.c]);
          return { by: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.length])), landed: s.landed, power: s.power, awning: s.awning, you: s.you, reached: s.reached, acc: s.acc,
            cls: [...root.classList], youFill: getComputedStyle(root.querySelector('.tw-you')).fill, dark: probe('var(--window-dark)'), wave: s.cells ? Object.values(s.cells).filter(c => c.t === '--acc-heyma').map(c => c.f) : [] }; }""")
        acc = r["acc"]
        for f in C["floors"]:
            if f["kind"] in acc:  # the crane's seam, the power room and the shop awning are drawn outside the window grid, in the floor's colour
                assert acc[f["kind"]] == f["accent"], f"{f['id']}: its {f['kind']} lights in {f['accent']}: {acc}"
            else:
                assert r["by"].get(f["accent"], 0) >= 1, f"{f['id']}: lit windows in {f['accent']}: {r['by']}"
        assert r["landed"] and r["power"] and r["awning"], f"the crane set the floor down, the power room is on, the shop has its awning: {r}"
        assert len(set(r["wave"])) == 1, f"HeyMa's waveform is one row of windows: rows {r['wave']}"
        assert not r["you"] and r["youFill"] == r["dark"], "the visitor's window is still dark until they sign up"
        pg.close()

    def test_tower_docks_into_the_closing_building_and_both_show_the_same_windows(self, server, pw):
        C = manifest()["front"]["companion"]
        for w, h in ((1440, 900), (1920, 1080)):
            pg = self._open(pw, server, w, h)
            pg.evaluate(_FLIGHT_WATCH)
            self._read_all(pg)
            pg.wait_for_function("G33Tower.list[0].stats().state === 'dock'", timeout=4000)
            pg.wait_for_timeout(900)
            r = pg.evaluate("""() => { const tw = G33Tower.list[0], s = tw.snapshot(), root = document.getElementById('tower');
              const want = new Set(); for (const c of Object.values(s.cells)) { want.add(c.f + ',' + 2 * c.c); want.add(c.f + ',' + (2 * c.c + 1)); }
              const got = new Set([...document.querySelectorAll('#end-bldg rect.w[data-f]')].filter(r => +getComputedStyle(r).opacity > .5).map(r => r.dataset.f + ',' + r.dataset.c));
              return { flew: window.__flew, cells: Object.keys(s.cells).length, on: document.querySelectorAll('#tower .tw-l.is-on').length, lit: s.lit, of: s.of,
                missing: [...want].filter(k => !got.has(k)), extra: [...got].filter(k => !want.has(k)), shown: getComputedStyle(root).visibility, rect: tw.rect(), state: tw.stats().state,
                you: getComputedStyle(document.getElementById('end-win')).fill }; }""")
            tag = f"{w}x{h}"
            assert r["flew"], f"{tag}: it flew (lift-off and docking are real flights)"
            assert r["state"] == "dock" and r["shown"] == "hidden" and r["rect"] is None, f"{tag}: docked means the companion is gone: {r}"
            assert r["lit"] == r["of"] == len(C["floors"]) and r["on"] == r["cells"] > 40, f"{tag}: the companion's own windows match its state: {r}"
            assert not r["missing"] and not r["extra"], f"{tag}: the closing building shows the same lit state, two panes to a window: missing {r['missing'][:5]}, extra {r['extra'][:5]}"
            # up again: it undocks and is the companion again
            pg.evaluate("document.getElementById('notices').scrollIntoView()")
            pg.wait_for_function("G33Tower.list[0].stats().state === 'corner'", timeout=4000)
            pg.wait_for_timeout(900)
            assert pg.evaluate("document.getElementById('tower').getBoundingClientRect().width") > 40, f"{tag}: scrolling up undocks it"
            # the visitor's window lights in both
            self._stub_briefing(pg)
            pg.evaluate("document.getElementById('briefing').scrollIntoView()")
            pg.fill("#briefing input[type=email]", "someone@example.com")
            pg.click("#briefing button[type=submit]")
            pg.wait_for_selector("#scene.is-lit", timeout=4000)
            r = pg.evaluate("""() => { const d = document.createElement('div'); d.style.color = 'var(--window-you)'; document.body.appendChild(d); const you = getComputedStyle(d).color; d.remove();
              return { you, end: getComputedStyle(document.getElementById('end-win')).fill, tw: G33Tower.list[0].snapshot().you, cls: document.getElementById('tower').classList.contains('is-you'),
                sum: document.getElementById('scene-sum').textContent }; }""")
            assert r["end"] == r["you"] and r["tw"] and r["cls"], f"{tag}: lightYou() lights your window in the closing building and in the tower: {r}"
            assert r["sum"] == C["summaryLit"].replace("{lit}", "8").replace("{of}", "8"), f"{tag}: and the description follows: {r['sum']!r}"
            assert not pg.errs, f"{tag}: console errors {pg.errs[:3]}"
            pg.close()

    def test_tower_is_still_under_reduced_motion(self, server, pw):
        """No flight, no running animation, every state simply there: it appears, lights, docks and undocks without moving."""
        C = manifest()["front"]["companion"]
        pg = self._open(pw, server, 1440, 900, reduced_motion="reduce")
        pg.evaluate(_FLIGHT_WATCH)
        pg.evaluate("window.scrollTo(0, 2800)")
        pg.wait_for_timeout(150)
        assert pg.evaluate("G33Tower.list[0].stats().state") == "corner", "past the hero it is simply there, within a frame or two"
        states = self._read_all(pg)
        r = pg.evaluate("""() => { const root = document.getElementById('tower'), tw = G33Tower.list[0];
          const run = [...root.getAnimations({ subtree: true }), ...document.getElementById('end-bldg').getAnimations({ subtree: true })].filter(a => a.playState === 'running');
          return { flew: window.__flew, running: run.map(a => a.animationName || a.constructor.name), st: tw.stats(), td: getComputedStyle(root.querySelector('.tw-l')).transitionDuration,
            landed: root.classList.contains('is-landed'), dawn: root.classList.contains('is-dawn'), flat: document.documentElement.classList.contains('flat'),
            lit: document.querySelectorAll('#end-bldg rect.w[data-f]').length && [...document.querySelectorAll('#end-bldg rect.w[data-f]')].filter(r => +getComputedStyle(r).opacity > .5).length }; }""")
        assert r["flat"] and not r["flew"] and "fly" not in states, f"no flight under reduced motion: {states}"
        assert r["running"] == [] and r["td"] == "0s", f"nothing of the tower's is moving: {r}"
        assert r["st"]["lit"] == len(C["floors"]) and r["st"]["queued"] == 0 and r["st"]["state"] == "dock" and r["landed"] and not r["dawn"], f"every state is just shown: {r}"
        assert r["lit"] >= 60, f"the closing building carries them: {r['lit']}"
        pg.evaluate("document.getElementById('notices').scrollIntoView()")
        pg.wait_for_timeout(200)
        assert pg.evaluate("G33Tower.list[0].stats().state") == "corner", "and it undocks without a flight"
        assert not pg.errs, f"console errors {pg.errs[:3]}"
        pg.close()

    def test_keyboard_reaches_the_tower_after_the_header_and_a_floor_jumps_to_its_section(self, server, pw):
        C = manifest()["front"]["companion"]
        pg = self._open(pw, server, 1440, 900)
        pg.evaluate("window.scrollTo(0, 3000)")
        pg.wait_for_function("G33Tower.list[0].stats().state === 'corner' && !G33Tower.list[0].stats().flying", timeout=4000)
        pg.wait_for_timeout(400)
        r = pg.evaluate("""() => { const nav = document.getElementById('tower'), hdr = document.querySelector('.hdr'), last = [...hdr.querySelectorAll('a, button')].pop(),
          btn = nav.querySelector('.tw-btn'), b = btn.getBoundingClientRect();
          return { tag: nav.tagName, name: nav.getAttribute('aria-label'), after: !!(last.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING), btn: [b.width, b.height],
            expanded: btn.getAttribute('aria-expanded'), label: btn.getAttribute('aria-label') }; }""")
        assert r["tag"] == "NAV" and r["name"] == C["nav"], f"it is a nav with a name: {r}"
        assert r["after"], "it comes after the header's controls in the tab order"
        assert r["btn"][0] >= 44 and r["btn"][1] >= 44 and r["expanded"] == "false", f"a 44px target: {r}"
        # Tab from the last header control lands on it, and the label is shown, not just hovered
        assert r["label"] == C["open"].replace("{lit}", str(pg.evaluate("G33Tower.list[0].stats().lit"))).replace("{of}", str(len(C["floors"]))), f"the button is named for what it does, then the count: {r['label']!r}"
        pg.wait_for_function("!document.getElementById('tower').classList.contains('is-tip')", timeout=6000)  # the first-landing tip has had its say
        pg.focus(".hdr .cta")
        pg.keyboard.press("Tab")
        assert pg.evaluate("document.activeElement.classList.contains('tw-btn')"), "Tab from the header lands on the tower"
        pg.wait_for_timeout(400)  # the chip fades in
        hint = pg.evaluate("""() => { const h = document.querySelector('#tower .tw-hint'), cs = getComputedStyle(h);
          const probe = c => { const d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; };
          const lum = c => { const m = c.match(/[\\d.]+/g).map(Number).slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * m[0] + .7152 * m[1] + .0722 * m[2]; };
          const fg = probe('var(--tower-label-ink)'), bg = probe('var(--tower-label-bg)'), a = lum(fg), b = lum(bg);
          return { op: cs.opacity, vis: cs.visibility, text: h.textContent, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) }; }""")
        assert hint["op"] == "1" and hint["vis"] == "visible", f"focus shows the label: {hint}"
        assert hint["text"] == C["hint"].replace("{lit}", str(pg.evaluate("G33Tower.list[0].stats().lit"))).replace("{of}", str(len(C["floors"]))) and hint["ratio"] >= 4.5, f"and it reads: {hint}"
        # arrows open the list and move between floors
        pg.keyboard.press("ArrowDown")
        rows = pg.evaluate("""() => [...document.querySelectorAll('#tower .tw-row')].map(a => ({ id: a.dataset.floor, st: a.querySelector('.tw-st').textContent, h: a.getBoundingClientRect().height, name: a.querySelector('.tw-name').textContent, vis: a.checkVisibility() }))""")
        assert [x["id"] for x in rows] == [f["id"] for f in C["floors"]] and all(x["vis"] and x["h"] >= 44 for x in rows), f"every floor is a 44px row: {rows}"
        assert {x["st"] for x in rows} <= {C["lit"], C["notYet"]} and C["notYet"] in {x["st"] for x in rows}, f"unvisited floors say {C['notYet']!r}: {rows}"
        assert pg.evaluate("document.activeElement.dataset.floor") == C["floors"][0]["id"]
        pg.keyboard.press("ArrowDown")
        assert pg.evaluate("document.activeElement.dataset.floor") == C["floors"][1]["id"], "the arrows move between floors"
        pg.keyboard.press("ArrowUp")
        assert pg.evaluate("document.activeElement.dataset.floor") == C["floors"][0]["id"]
        pg.keyboard.press("Escape")
        assert pg.evaluate("document.activeElement.classList.contains('tw-btn') && document.querySelector('#tower .tw-list').hidden"), "Escape closes the list and gives the focus back"
        # Enter on a floor jumps to its section
        want = next(f for f in C["floors"] if f["id"] == "heyma")
        pg.keyboard.press("ArrowDown")
        for _ in range([f["id"] for f in C["floors"]].index("heyma")):
            pg.keyboard.press("ArrowDown")
        assert pg.evaluate("document.activeElement.dataset.floor") == "heyma"
        pg.keyboard.press("Enter")
        pg.wait_for_function(f"(() => {{ const t = document.getElementById({json.dumps(want['to'])}).getBoundingClientRect().top; return t > -40 && t < innerHeight * .4; }})()", timeout=5000)
        assert pg.evaluate("document.querySelector('#tower .tw-list').hidden"), "the list closes behind you"
        assert not pg.errs, f"console errors {pg.errs[:3]}"
        pg.close()

    def test_tower_lifts_off_early_lands_without_a_jump_and_says_what_it_is(self, server, pw):
        """The lift-off starts while the hero's building is still mostly in view (under 55%, not 12%), lands exactly where it rests (no pop, no
        layout shift from the tower), stands one gutter from the column, and tells a first-time visitor once what it is for, inside the gutter."""
        C = manifest()["front"]["companion"]
        pg = self._open(pw, server, 1440, 900)
        pg.evaluate("""() => { window.__ls = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__ls.push((e.sources || []).map(s => s.node && s.node.className)))).observe({ type: 'layout-shift', buffered: true });
          window.__rects = []; (function loop() { const r = document.getElementById('tower').getBoundingClientRect(); window.__rects.push([G33Tower.list[0].stats().state, r.left, r.top, r.width]); requestAnimationFrame(loop); })(); }""")
        pg.mouse.move(700, 500)
        for _ in range(90):
            if pg.evaluate("G33Tower.list[0].stats().flying"):
                break
            pg.mouse.wheel(0, 30)
            pg.wait_for_timeout(16)
        vis = pg.evaluate("""() => { const r = document.getElementById('hero-bldg').getBoundingClientRect(), h = document.querySelector('.hdr').offsetHeight;
          return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, h)) / r.height; }""")
        assert pg.evaluate("G33Tower.list[0].stats().flying") and vis >= 0.35, f"it lifts off while the hero's building is still mostly there ({vis:.2f} in view), not behind the header"
        pg.wait_for_function("G33Tower.list[0].stats().state === 'corner'", timeout=4000)
        pg.wait_for_timeout(300)
        rs = pg.evaluate("window.__rects")
        i = max(k for k, r in enumerate(rs) if r[0] == "fly")
        last, rest = rs[i], rs[i + 2]
        assert abs(last[1] - rest[1]) < 1.5 and abs(last[2] - rest[2]) < 1.5 and abs(last[3] - rest[3]) < 1.5, f"the last frame of the flight is where it rests: {last} then {rest}"
        assert rest[1] == 10 and rest[3] == 56, f"56px wide, 10px from the edge at 1440: {rest}"
        assert not any("tw" in (c or "").split() for shifts in pg.evaluate("window.__ls") for c in shifts), "landing shifts no layout"
        # the tip: said once, inside the gutter, on no word
        chip = pg.evaluate("""() => { const root = document.getElementById('tower'), h = root.querySelector('.tw-hint'), b = h.getBoundingClientRect(), rg = document.createRange(), over = [];
          const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n; (n = w.nextNode());) { const el = n.parentElement; if (!/\\S/.test(n.nodeValue) || root.contains(el) || el.closest('script,style,.sr') || !el.checkVisibility()) continue;
            rg.selectNodeContents(n); for (const q of rg.getClientRects()) if (q.width && q.height && q.left < b.right && q.right > b.left && q.top < b.bottom && q.bottom > b.top) over.push(n.nodeValue.trim().slice(0, 24)); }
          return { text: h.textContent, tip: root.classList.contains('is-tip'), op: getComputedStyle(h).opacity, box: [b.left, b.top, b.right, b.bottom].map(Math.round), over }; }""")
        assert chip["tip"] and chip["text"] == C["tip"] and chip["op"] == "1", f"the first landing says what it is: {chip}"
        assert chip["box"][0] >= 0 and not chip["over"], f"and says it in the gutter, on no word: {chip}"
        pg.wait_for_function("!document.getElementById('tower').classList.contains('is-tip')", timeout=6000)
        assert pg.evaluate("document.querySelector('#tower .tw-hint').textContent") != C["tip"], "the tip goes away"
        pg.reload()
        pg.wait_for_selector("html.ready")
        pg.evaluate("window.scrollTo(0, 3000)")
        pg.wait_for_function("G33Tower.list[0].stats().state === 'corner'", timeout=4000)
        pg.wait_for_timeout(400)
        assert not pg.evaluate("document.getElementById('tower').classList.contains('is-tip')"), "once a visit"
        assert not pg.errs, f"console errors {pg.errs[:3]}"
        pg.close()
        pg = self._open(pw, server, 1440, 900, reduced_motion="reduce")
        pg.evaluate("window.scrollTo(0, 3000)")
        pg.wait_for_timeout(500)
        assert not pg.evaluate("document.getElementById('tower').classList.contains('is-tip')"), "no tip under reduced motion"
        pg.close()
        # a wide screen: the tower stands by the column, not at the far edge
        pg = self._open(pw, server, 1920, 1080)
        pg.evaluate("window.scrollTo(0, 3000)")
        pg.wait_for_function("G33Tower.list[0].stats().state === 'corner'", timeout=4000)
        pg.wait_for_timeout(400)
        r = pg.evaluate("""() => { const t = G33Tower.list[0].rect(); let col = Infinity;
          for (const el of document.querySelectorAll('.hero__in, .ex__in, .shelf__in, .orgband__in, .board__in, .well')) col = Math.min(col, el.getBoundingClientRect().left + (parseFloat(getComputedStyle(el).paddingLeft) || 0));
          return { right: t.right, left: t.left, col, size: G33Tower.list[0].stats().size }; }""")
        assert r["size"] == 112 and 12 <= r["col"] - r["right"] <= 40, f"at 1920 it is 112px wide and a gutter from the column, not stranded at the edge: {r}"
        pg.close()

    def test_org_floors_light_one_beat_apart_and_the_caption_says_whose_building_it_is(self, server, pw):
        C = manifest()["front"]["companion"]
        A = manifest()["front"]["ask"]
        pg = self._open(pw, server, 1440, 900)
        assert pg.evaluate("document.getElementById('scene-cap').textContent") == A["sceneCaption"], "read nothing: the caption is the old one, and true"
        pg.evaluate("window.scrollTo(0, 1500)")
        pg.wait_for_function("G33Tower.list[0].stats().state === 'corner' && !G33Tower.list[0].stats().flying", timeout=4000)
        pg.wait_for_timeout(2500)
        pg.evaluate("""() => { window.__on = []; const t0 = performance.now(), els = [...document.querySelectorAll('#tower .tw-l[data-kind="fill"]')], seen = new Set();
          (function loop() { els.forEach((e, i) => { if (!seen.has(i) && +getComputedStyle(e).opacity > 0.3) { seen.add(i); window.__on.push(Math.round(performance.now() - t0)); } }); requestAnimationFrame(loop); })(); }""")
        pg.evaluate("window.scrollTo(0, document.getElementById('org-band').getBoundingClientRect().top + scrollY - 60)")
        pg.wait_for_timeout(2600)
        on = pg.evaluate("window.__on")
        ticks = {round(t / 60) for t in on}
        assert len(on) >= 20 and len(ticks) >= 10 and on[-1] - on[0] >= 700, f"the department floors light one beat apart, not in a burst: {len(on)} windows, {len(ticks)} beats, {on[-1] - on[0]}ms"
        fills = pg.evaluate("""() => [...new Set([...document.querySelectorAll('#tower .tw-l[data-kind="fill"]')].map(e => e.style.getPropertyValue('--lit')))]""")
        assert fills == ["var(--window-lit)"], f"the org band is neutral lit, never an accent: {fills}"
        self._read_all(pg)
        pg.wait_for_function("G33Tower.list[0].stats().state === 'dock'", timeout=4000)
        cap = pg.evaluate("document.getElementById('scene-cap').textContent")
        assert cap == C["dock"].replace("{lit}", str(len(C["floors"]))).replace("{of}", str(len(C["floors"]))), f"after a read the caption says whose building it is: {cap!r}"
        assert not pg.errs, f"console errors {pg.errs[:3]}"
        pg.close()
        # a phone has no tower at all and the closing building still says it
        pg = self._open(pw, server, 390, 844)
        self._read_all(pg)
        cap = pg.evaluate("document.getElementById('scene-cap').textContent")
        assert cap == C["dock"].replace("{lit}", str(len(C["floors"]))).replace("{of}", str(len(C["floors"]))), f"phone: {cap!r}"
        pg.close()

    def test_tower_floor_list_clears_the_header_and_closes_on_scroll(self, server, pw):
        for w, h in ((1600, 600), (1920, 560), (1536, 640), (1920, 800)):
            pg = self._open(pw, server, w, h)
            pg.evaluate("window.scrollTo(0, 3000)")
            pg.wait_for_function("G33Tower.list[0].stats().state === 'corner' && !G33Tower.list[0].stats().flying", timeout=4000)
            pg.wait_for_timeout(500)
            pg.click("#tower .tw-btn")
            pg.wait_for_timeout(250)
            r = pg.evaluate("""() => { const l = document.querySelector('#tower .tw-list').getBoundingClientRect(), hdr = document.querySelector('.hdr').getBoundingClientRect().bottom;
              const first = document.querySelector('#tower .tw-row').getBoundingClientRect(), hit = document.elementFromPoint(first.left + 20, first.top + 10);
              return { top: l.top, hdr, first: !!(hit && hit.closest('.tw-row')), size: G33Tower.list[0].stats().size }; }""")
            assert r["top"] >= r["hdr"] - 1 and r["first"], f"{w}x{h}: the whole list is below the header and its first row is clickable: {r}"
            pg.evaluate("window.scrollBy(0, 40)")
            pg.wait_for_timeout(200)
            assert pg.evaluate("document.querySelector('#tower .tw-list').hidden"), f"{w}x{h}: a menu does not follow you down the page"
            assert not pg.errs, f"{w}x{h}: console errors {pg.errs[:3]}"
            pg.close()

    def test_tower_hides_for_the_footer_on_a_short_window(self, server, pw):
        for w, h in ((1440, 420), (1920, 400)):
            pg = self._open(pw, server, w, h)
            pg.evaluate("window.scrollTo(0, 3000)")
            pg.wait_for_function("G33Tower.list[0].stats().state === 'corner'", timeout=4000)
            pg.keyboard.press("End")
            pg.wait_for_function("G33Tower.list[0].stats().state === 'dock' && !G33Tower.list[0].stats().flying", timeout=4000)
            assert pg.evaluate("G33Tower.list[0].rect()") is None, f"{w}x{h}: at the very end nothing of it sits on the footer"
            pg.close()

    def test_crank_idle_line_leaves_the_tower_alone(self, server, pw):
        """Crank's idle chip treats the tower's rect as occupied: wherever it lands, it never overlaps the tower."""
        D = manifest()["front"]["delights"]["crank"]
        spoke = 0
        for y in (2800, 4200, 5600):
            pg = pw.new_page(viewport={"width": 1440, "height": 900})
            pg.clock.install()
            pg.goto(server)
            pg.wait_for_selector("html.ready")
            pg.evaluate(f"window.scrollTo(0, {y})")
            pg.clock.run_for(1500)
            pg.clock.fast_forward((D["afterSeconds"] + 2) * 1000)
            pg.clock.run_for(600)
            if pg.locator(".crank").is_visible():
                spoke += 1
                r = pg.evaluate("""() => { const c = document.querySelector('.crank').getBoundingClientRect(), t = G33Tower.list[0].rect();
                  return { state: G33Tower.list[0].stats().state, tower: t && [t.left, t.top, t.right, t.bottom], crank: [c.left, c.top, c.right, c.bottom] }; }""")
                assert r["state"] == "corner" and r["tower"], f"y={y}: the tower is out beside the page: {r}"
                a, b = r["tower"], r["crank"]
                assert a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1], f"y={y}: Crank's line sits on the tower: {r}"
            pg.close()
        assert spoke >= 1, "Crank spoke at one of the stops, so the check ran"


    def test_console_greeting_and_tab_titles(self, server, pw):
        F = manifest()["front"]
        D = F["delights"]
        pg = pw.new_page(viewport={"width": 1440, "height": 900})
        logs = []
        pg.on("console", lambda m: logs.append(m.text))
        pg.goto(server)
        pg.wait_for_selector("html.ready")
        assert any(D["console"]["hi"] in t and D["console"]["line"] in t for t in logs), f"the console greeting is missing: {logs[:3]}"
        assert pg.title() == F["title"]
        for f in F["flagships"][:3]:
            pg.evaluate(f"document.getElementById('f-{f['id']}').scrollIntoView()")
            pg.wait_for_function(f"document.title === {json.dumps(D['titles'][f['id']])}", timeout=4000)
        pg.evaluate("window.scrollTo(0, 0)")
        pg.wait_for_function(f"document.title === {json.dumps(F['title'])}", timeout=4000)
        # the tab is hidden: the crane holds your floor; back again: the title comes back (the one for where you are)
        pg.evaluate("() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }")
        assert pg.title() == D["away"]
        pg.evaluate("() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }")
        assert pg.title() == F["title"]
        pg.close()

    def _idle_page(self, pw, server, w, h, **kw):
        """A page on a fake clock, parked at the first scroll position where Crank's line finds a free corner and has spoken."""
        D = manifest()["front"]["delights"]["crank"]
        for y in (0, 700, 1400, 2800, 4200, 5600, 7000):
            pg = pw.new_page(viewport={"width": w, "height": h}, **kw)
            pg.clock.install()
            pg.goto(server)
            pg.wait_for_selector("html.ready")
            pg.evaluate(f"window.scrollTo(0, {y})")
            pg.clock.run_for(300)
            pg.clock.fast_forward((D["afterSeconds"] - 5) * 1000)
            pg.clock.run_for(300)
            assert pg.locator(".crank").is_hidden(), "Crank waits out the full quiet stretch"
            pg.clock.fast_forward(6000)
            pg.clock.run_for(300)
            if pg.locator(".crank").is_visible():
                return pg, y
            pg.close()
        pytest.fail("Crank's line found no free corner at any of seven scroll positions")

    def test_crank_idle_line_speaks_once_never_covers_text_and_never_scrolls_by_itself(self, server, pw):
        D = manifest()["front"]["delights"]["crank"]
        for w, h in ((412, 915), (1440, 900)):
            pg, y = self._idle_page(pw, server, w, h)
            r = pg.evaluate("""() => { const c = document.querySelector('.crank'), b = c.getBoundingClientRect(), tw = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT), rg = document.createRange(); let over = 0, tn;
              while ((tn = tw.nextNode())) { if (!/\\S/.test(tn.nodeValue)) continue; rg.selectNodeContents(tn); for (const q of rg.getClientRects()) if (q.width && q.height && q.bottom > b.top && q.top < b.bottom && q.right > b.left && q.left < b.right) over++; }
              return { text: c.textContent, on: c.classList.contains('is-on'), box: [b.left, b.top, b.right, b.bottom], over, y: scrollY, vw: innerWidth, vh: innerHeight, once: sessionStorage.getItem('front.crank') }; }""")
            assert D["line"] in r["text"] and r["on"], f"{w}: the line is up: {r}"
            assert r["over"] == 0, f"{w}: Crank's line covers {r['over']} lines of text"
            assert r["box"][0] >= 0 and r["box"][2] <= w and r["box"][3] <= h and r["box"][1] >= 0, f"{w}: the line is on screen {r['box']}"
            assert r["y"] == y, f"{w}: it scrolled the page by itself ({y} to {r['y']})"
            assert r["once"] == "1", f"{w}: once a visit is remembered"
            y0 = r["y"]
            pg.click(".crank__go")
            pg.wait_for_function(f"scrollY > {y0} + 80", timeout=4000)
            pg.clock.run_for(600)
            assert pg.locator(".crank").is_hidden(), f"{w}: pressing it scrolls on and puts it away"
            pg.clock.fast_forward(180000)
            pg.clock.run_for(300)
            assert pg.locator(".crank").is_hidden(), f"{w}: it speaks once a visit, never again"
            pg.close()

    def test_crank_idle_line_can_be_dismissed_and_jumps_at_once_under_reduced_motion(self, server, pw):
        pg, y = self._idle_page(pw, server, 1440, 900)
        pg.click(".crank__x")
        pg.clock.run_for(600)
        assert pg.locator(".crank").is_hidden() and pg.evaluate("scrollY") == y, "dismissing it puts it away and moves nothing"
        pg.close()
        pg, y = self._idle_page(pw, server, 1440, 900, reduced_motion="reduce")
        assert pg.evaluate("scrollY") == y
        pg.click(".crank__go")
        assert pg.evaluate("scrollY") > y + 80, "under reduced motion the jump is instant, not a glide"
        pg.close()


    def test_demo_poster_waits_until_the_frame_is_near(self, server, pw):
        """The poster is a request of its own, and the frame sits several screens down: at first paint the video has no poster
        yet (it is parked in data-poster), and scrolling to within a screen of it sets the real one."""
        v = manifest()["front"]["flagships"][4]["piece"]["video"]
        pg = self._open(pw, server, 360, 780)
        r = pg.evaluate("() => { const e = document.querySelector('.demo video'); return { attr: e.getAttribute('poster'), parked: e.dataset.poster || '' }; }")
        assert r["attr"] is None and r["parked"] == v["poster"], f"the poster is requested at first paint: {r}"
        pg.evaluate("document.querySelector('.demo').scrollIntoView({block: 'center'})")
        pg.wait_for_timeout(400)
        r = pg.evaluate("() => { const e = document.querySelector('.demo video'); return { poster: e.poster, parked: e.dataset.poster || '' }; }")
        assert r["poster"] == v["poster"] and not r["parked"], f"the poster never arrived near the frame: {r}"
        pg.close()

    # ---- the shelf

    def test_demo_video_is_cropped_and_fits(self, server, pw):
        """Holocene Auto's real footage replaces the drawn screen: the frame shows only the cropped picture, never pokes out
        of its panel, the button and the sound link are 44px targets, and nothing starts by itself under reduced motion."""
        v = manifest()["front"]["flagships"][4]["piece"]["video"]
        x, y, cw, ch = v["crop"]
        for w, h in ((360, 780), (412, 915), (1280, 720), (1440, 900)):
            pg = self._open(pw, server, w, h)
            pg.evaluate("document.querySelector('#f-holocene-auto .demo').scrollIntoView({block: 'center'})")
            pg.wait_for_timeout(300)
            r = pg.evaluate("""() => { const ex = document.querySelector('#f-holocene-auto'), q = s => ex.querySelector(s), b = e => e.getBoundingClientRect();
              const fr = b(q('.demo__frame')), vd = b(q('.demo__frame video')), pn = b(q('.panel')), bt = b(q('.demo__play')), op = b(q('.demo__open'));
              return { fr: [fr.left, fr.top, fr.width, fr.height], vd: [vd.left, vd.top, vd.width, vd.height], pn: [pn.left, pn.right],
                bt: [bt.width, bt.height], op: [op.width, op.height], car: !!q('.car'), pill: !!q('.standup .pill'),
                src: q('video source').src, poster: q('video').poster, href: q('.demo__open').href, target: q('.demo__open').target }; }""")
            assert not r["car"] and not r["pill"], f"{w}x{h}: the drawn screen or its staged pill is still there"
            assert r["src"] == v["src"] and r["poster"] == v["poster"] and r["href"] == v["page"] and r["target"] == "_blank"
            fx, fy, fw, fh = r["fr"]
            assert abs(fw / fh - cw / ch) < 0.02, f"{w}x{h}: frame is {fw:.0f}x{fh:.0f}, not the crop's {cw}:{ch}"
            assert fx >= r["pn"][0] - 0.5 and fx + fw <= r["pn"][1] + 0.5, f"{w}x{h}: the frame pokes out of its panel"
            vx, vy, vw, vh = r["vd"]
            s = fw / cw
            assert abs((fx - vx) - x * s) < 1.5 and abs((fy - vy) - y * s) < 1.5 and abs(vw - v["size"][0] * s) < 2, f"{w}x{h}: crop is off {r}"
            assert min(r["bt"]) >= 44 and r["op"][1] >= 44, f"{w}x{h}: video targets under 44px {r['bt']} {r['op']}"
            assert not pg.errs, f"{w}x{h}: console errors {pg.errs[:3]}"
            pg.close()
        pg = self._open(pw, server, 1440, 900, reduced_motion="reduce")
        pg.evaluate("document.querySelector('#f-holocene-auto .demo').scrollIntoView({block: 'center'})")
        pg.wait_for_timeout(500)
        assert pg.evaluate("document.querySelector('#f-holocene-auto video').paused"), "reduced motion: the video started by itself"
        pg.close()

    def test_demo_jump_on_short_viewports(self, server, pw):
        """A section deep link keeps the heading and a visible route to its real footage; clicking it lands the
        video below the fixed header with a usable player. The same route is rendered for any video-bearing flagship."""
        F = manifest()["front"]
        for w, h in ((800, 513), (360, 780), (390, 844)):
            pg = pw.new_page(viewport={"width": w, "height": h})
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(server + "#f-holocene-auto")
            pg.wait_for_selector("html.ready")
            pg.wait_for_timeout(500)
            before = pg.evaluate("""() => { const ex = document.querySelector('#f-holocene-auto'), h = document.querySelector('.hdr').getBoundingClientRect(),
              j = ex.querySelector('.ex__video-jump'), r = j.getBoundingClientRect(), f = ex.querySelector('.demo__frame').getBoundingClientRect();
              return { link: j.textContent.trim(), href: j.getAttribute('href'), height: r.height, top: r.top,
                bottom: r.bottom, header: h.bottom, videoTop: f.top, videoBottom: f.bottom }; }""")
            assert before["href"] == "#video-f-holocene-auto" and F["videoJump"] in before["link"]
            assert before["height"] >= 44 and before["top"] >= before["header"] - 1 and before["bottom"] <= h + 1, (w, h, before)
            if w == 800:
                assert before["videoTop"] >= h, f"{w}x{h}: expected the original short-screen below-fold case: {before}"
            pg.click("#f-holocene-auto .ex__video-jump")
            pg.wait_for_timeout(1300)
            r = pg.evaluate("""() => { const ex = document.querySelector('#f-holocene-auto'), d = ex.querySelector('.demo'),
              f = d.querySelector('.demo__frame').getBoundingClientRect(), b = d.querySelector('button').getBoundingClientRect();
              return { hash: location.hash, header: document.querySelector('.hdr').getBoundingClientRect().bottom,
                top: f.top, bottom: f.bottom, button: { x: b.left + b.width / 2, y: b.top + b.height / 2 },
                pinned: ex.classList.contains('is-pinned'), sound: d.querySelector('.demo__open').href }; }""")
            assert r["hash"] == "#video-f-holocene-auto" and r["top"] >= r["header"] - 1 and r["bottom"] <= h + 1, (w, h, r)
            assert r["header"] <= r["button"]["y"] < h and 0 <= r["button"]["x"] < w, (w, h, r)
            assert r["sound"] == F["flagships"][4]["piece"]["video"]["page"]
            # The half-visible observer may have auto-started it already. Exercise both controls from the real state.
            if pg.evaluate("document.querySelector('#f-holocene-auto video').paused"):
                pg.click("#f-holocene-auto .demo__play")
            pg.wait_for_timeout(1200)
            media = pg.evaluate("""() => { const v = document.querySelector('#f-holocene-auto video');
              return { paused: v.paused, time: v.currentTime, ready: v.readyState, network: v.networkState,
                error: v.error && { code: v.error.code, message: v.error.message }, source: v.currentSrc }; }""")
            assert not media["paused"], f"{w}x{h}: video failed to play: {media}"
            start = media["time"]
            pg.wait_for_timeout(650)
            end = pg.evaluate("document.querySelector('#f-holocene-auto video').currentTime")
            assert end > start, f"{w}x{h}: video did not advance: {start} -> {end}"
            pg.click("#f-holocene-auto .demo__play")
            assert pg.evaluate("document.querySelector('#f-holocene-auto video').paused"), f"{w}x{h}: pause button failed"
            pg.click("#f-holocene-auto .demo__play")
            pg.wait_for_function("!document.querySelector('#f-holocene-auto video').paused")
            assert pg.evaluate("document.querySelector('#f-holocene-auto video').currentTime") >= end, f"{w}x{h}: resume restarted the clip"
            pg.evaluate("window.scrollTo(0, 0)")
            pg.wait_for_function("document.querySelector('#f-holocene-auto video').paused")
            assert not errs, errs
            pg.close()

        pg = self._open(pw, server, 390, 844)
        for f in F["flagships"]:
            selector = f"#f-{f['id']} .ex__video-jump"
            assert pg.locator(selector).count() == int(bool(f["piece"].get("video"))), selector
        pg.close()

        for w, h, kw in ((360, 780, {}), (360, 780, {"reduced_motion": "reduce"}), (1440, 900, {})):
            pg = pw.new_page(viewport={"width": w, "height": h}, **kw)
            pg.goto(server + "#video-f-holocene-auto")
            pg.wait_for_selector("html.ready")
            pg.wait_for_timeout(500)
            r = pg.evaluate("""() => { const f = document.querySelector('#video-f-holocene-auto .demo__frame').getBoundingClientRect();
              return { top: f.top, bottom: f.bottom, header: document.querySelector('.hdr').getBoundingClientRect().bottom,
                paused: document.querySelector('#video-f-holocene-auto video').paused }; }""")
            assert r["top"] >= r["header"] - 1 and r["bottom"] <= h + 1, ((w, h), kw, r)
            if kw:
                assert r["paused"], "reduced motion started the demo on a video deep link"
            pg.close()

    def test_deep_link_to_a_flagship_lands_on_it(self, server, pw):
        """#f-holocene-auto lands on the exhibit, at every width: late fonts re-pin the exhibits above it, which used to
        leave a 1440x900 reader 3,000px short of it, on the shelf."""
        for w, h in ((390, 844), (1440, 900), (1920, 1080)):
            pg = pw.new_page(viewport={"width": w, "height": h})
            pg.goto(server + "#f-holocene-auto")
            pg.wait_for_selector("html.ready")
            pg.wait_for_timeout(1500)
            top = pg.evaluate("document.querySelector('#f-holocene-auto').getBoundingClientRect().top - document.querySelector('.hdr').getBoundingClientRect().bottom")
            assert -2 <= top <= 2, f"{w}x{h}: #f-holocene-auto landed {top:.0f}px from the header"
            pg.close()

    def test_shelf_follows_heyma_and_the_next_chain_reaches_it(self, server, pw):
        pg = self._open(pw, server, 390, 844)
        order = pg.evaluate("""() => [...document.querySelectorAll('main > section')].map(s => s.id)""")
        i = order.index("f-heyma")
        assert order[i + 1] == "shelf" and order[i + 2] == "f-flume", f"the shelf sits right after HeyMa, before Flume: {order}"
        assert pg.evaluate("document.querySelector('#shelf').matches('.ex, [data-flag]')") is False, "the shelf is not an exhibit: no pinning, no steps"
        assert pg.evaluate("document.querySelectorAll('#shelf .ex__num, #shelf .tile__n').length") == 0, "no F-number on the shelf"
        assert pg.evaluate("document.querySelector('#f-heyma .next').getAttribute('href')") == "#shelf"
        assert pg.evaluate("document.querySelector('#shelf .next').getAttribute('href')") == "#f-flume"
        # following the chain lands the shelf's heading below the header, then Flume's
        for start, target in (("#f-heyma .next", "#shelf"), ("#shelf .next", "#f-flume")):
            pg.evaluate(f"document.querySelector('{start}').scrollIntoView({{block: 'center'}})")
            pg.wait_for_timeout(200)
            pg.click(start)
            pg.wait_for_timeout(1200)
            r = pg.evaluate(f"({{ top: document.querySelector('{target}').getBoundingClientRect().top, hdr: document.querySelector('.hdr').getBoundingClientRect().bottom }})")
            assert -2 <= r["top"] - r["hdr"] <= 6, f"{target}: lands at {r['top']:.0f}px under a {r['hdr']:.0f}px header"
        pg.close()

    def test_shelf_cards_links_and_floors(self, server, pw):
        S = manifest()["front"]["shelf"]
        problems = []
        for w, h in FRONT_VIEWPORTS:
            pg = self._open(pw, server, w, h)
            pg.wait_for_timeout(300)
            r = pg.evaluate("""() => {
              const out = { cards: [], small: [], sx: document.documentElement.scrollWidth - innerWidth, hdr: document.querySelector('.hdr').getBoundingClientRect().bottom };
              for (const c of document.querySelectorAll('#shelf .shelf__card')) {
                const a = c.querySelector('a'), b = c.getBoundingClientRect(), ab = a.getBoundingClientRect();
                out.cards.push({ id: c.dataset.shelf, href: a.href, target: a.target, rel: a.rel, btnH: ab.height, left: b.left, right: b.right, btnRight: ab.right,
                  overflow: c.scrollWidth - c.clientWidth, offer: c.querySelector('.shelf__offer').innerText, pill: c.querySelector('.spill').innerText, primary: a.classList.contains('btn--quiet') ? 'quiet' : 'primary' });
              }
              const tw = document.createTreeWalker(document.querySelector('#shelf'), NodeFilter.SHOW_TEXT); let n;
              while ((n = tw.nextNode())) {
                const el = n.parentElement; if (!n.textContent.trim() || el.closest('.sr')) continue;
                const f = parseFloat(getComputedStyle(el).fontSize); if (f < 14) out.small.push(f + 'px ' + el.className + ' ' + n.textContent.trim().slice(0, 20));
              }
              return out;
            }""")
            if r["sx"] > 0:
                problems.append(f"{w}x{h}: scrolls sideways by {r['sx']}px")
            if [c["id"] for c in r["cards"]] != [x["id"] for x in S]:
                problems.append(f"{w}x{h}: cards {[c['id'] for c in r['cards']]} != manifest order")
            for c, x in zip(r["cards"], S):
                if c["href"] != x["href"] or c["target"] != "_blank" or "noopener" not in c["rel"]:
                    problems.append(f"{w}x{h}: {c['id']} link {c['href']} target={c['target']} rel={c['rel']}")
                if c["btnH"] < 44 or c["overflow"] > 0 or c["left"] < -0.5 or c["right"] > w + 0.5 or c["btnRight"] > c["right"] + 0.5:
                    problems.append(f"{w}x{h}: {c['id']} box {c}")
                if x["offer"] and (x["offer"] not in c["offer"] or x["asOf"] not in c["offer"]):
                    problems.append(f"{w}x{h}: {c['id']} offer line {c['offer']!r} is not the dated offer")
                if not x["offer"] and re.search(r"\d{4}|Offer as of", c["offer"]):
                    problems.append(f"{w}x{h}: {c['id']} has nothing for sale but its offer line is dated: {c['offer']!r}")
                if c["pill"] != x["pill"]:
                    problems.append(f"{w}x{h}: {c['id']} pill {c['pill']!r}")
                if (x["status"] == "on-sale") != (c["primary"] == "primary"):
                    problems.append(f"{w}x{h}: {c['id']}: only a product on sale gets the primary button")
            if w < 760 and r["small"]:
                problems.append(f"{w}x{h}: text under the 14px floor in the shelf: {r['small'][:3]}")
            pg.close()
        assert not problems, "\n".join(problems)

    def test_shelf_two_columns_from_a_tablet_one_on_a_phone(self, server, pw):
        for w, h, cols in ((360, 780, 1), (412, 915, 1), (768, 1024, 2), (1024, 768, 2), (1440, 900, 2)):
            pg = self._open(pw, server, w, h)
            xs = pg.evaluate("""() => [...document.querySelectorAll('#shelf .shelf__card')].map(c => Math.round(c.getBoundingClientRect().left))""")
            assert len(set(xs)) == cols, f"{w}x{h}: shelf cards at lefts {xs}, wanted {cols} column(s)"
            pg.close()

    def test_shelf_puts_buyable_first_whatever_the_data_order(self, server, pw):
        M = manifest()
        M["front"]["shelf"] = list(reversed(M["front"]["shelf"]))
        pg = pw.new_page(viewport={"width": 390, "height": 844})
        pg.route("**/manifest.json", lambda route, request: route.fulfill(status=200, content_type="application/json", body=json.dumps(M)))
        pg.goto(server)
        pg.wait_for_selector("html.ready")
        ids = pg.evaluate("[...document.querySelectorAll('#shelf .shelf__card')].map(c => c.dataset.shelf)")
        assert ids[0] == "earshot" and ids[-1] == "heyma", f"on-sale first, not-on-sale last: {ids}"
        pg.close()

    def test_shelf_drops_an_entry_that_is_not_a_store_page(self, server, pw):
        M = manifest()
        dropped = M["front"]["shelf"][0]["id"]
        kept = sorted(e["id"] for e in M["front"]["shelf"][1:])
        M["front"]["shelf"][0]["href"] = "https://buy.stripe.com/example"
        pg = pw.new_page(viewport={"width": 390, "height": 844})
        pg.route("**/manifest.json", lambda route, request: route.fulfill(status=200, content_type="application/json", body=json.dumps(M)))
        pg.goto(server)
        pg.wait_for_selector("html.ready")
        ids = pg.evaluate("[...document.querySelectorAll('#shelf .shelf__card')].map(c => c.dataset.shelf)")
        assert dropped not in ids and sorted(ids) == kept, f"a card whose href is not on the store is never drawn: {ids}"
        pg.close()


    def test_a_video_on_any_flagship_sits_under_its_piece_and_only_from_the_video_host(self, server, pw):
        """piece.video is one level up from Holocene Auto: on any other flagship it stacks under the set piece (never
        beside it), and a video that is not on v.delo.sh is never drawn."""
        M = manifest()
        v = dict(M["front"]["flagships"][4]["piece"]["video"])
        M["front"]["flagships"][1]["piece"]["video"] = v
        M["front"]["flagships"][3]["piece"]["video"] = dict(v, src="https://example.com/x.mp4")
        for w, h in ((390, 844), (1440, 900)):
            pg = pw.new_page(viewport={"width": w, "height": h})
            pg.route("**/manifest.json", lambda route, request: route.fulfill(status=200, content_type="application/json", body=json.dumps(M)))
            pg.goto(server)
            pg.wait_for_selector("html.ready")
            r = pg.evaluate("""() => { const b = s => document.querySelector(s).getBoundingClientRect();
              const pn = b('#f-gateway .ex__piece > .panel'), dm = b('#f-gateway .ex__piece > .demo');
              return { below: dm.top >= pn.bottom - 0.5, panelW: pn.width, pieceW: b('#f-gateway .ex__piece').width,
                       jump: document.querySelector('#f-gateway .ex__video-jump')?.getAttribute('href'),
                       target: document.querySelector('#f-gateway .demo')?.id,
                       flume: !!document.querySelector('#f-flume .demo'),
                       flumeJump: !!document.querySelector('#f-flume .ex__video-jump') }; }""")
            assert r["below"], f"{w}x{h}: the gateway's video is not under its piece {r}"
            assert r["panelW"] >= r["pieceW"] - 1, f"{w}x{h}: the video squeezed the gateway's panel {r}"
            assert r["jump"] == "#video-f-gateway" and r["target"] == "video-f-gateway", f"{w}x{h}: generic flagship video has no jump {r}"
            assert not r["flume"] and not r["flumeJump"], f"{w}x{h}: a video off the video host was drawn or linked"
            pg.close()

# ---------------------------------------------------------------- the phone and small-tablet tour (the flow view)

FLOW_PHONES = [(360, 640), (360, 780), (390, 844), (412, 915)]
FLOW_TEXT_JS = """() => {
  const small = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    const el = n.parentElement; if (!n.textContent.trim() || !el || el.closest('script,style,noscript')) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden') continue;
    const f = parseFloat(cs.fontSize); if (f < 14) small.push(f + 'px ' + el.className + ' "' + n.textContent.trim().slice(0, 24) + '"');
  }
  return small;
}"""


@pytest.mark.skipif(not LAYOUT, reason="set OVERNIGHT_LAYOUT=1 (needs playwright + chromium)")
class TestFlow(_Browser):
    """The tour on a phone (360-430px) and a small tablet: one column, each exhibit inline, a 14px floor, 44px targets, no sideways
    scroll, nothing under the header; an exhibit pins only if its whole stage fits, and its beats advance off the scroll."""

    def _open(self, pw, server, w, h, q="", **kw):
        pg = pw.new_page(viewport={"width": w, "height": h}, **kw)
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(m.text) if m.type in ("error", "warning") else None)
        pg.goto(server + "tour.html" + q)
        pg.wait_for_selector(".fw[data-ready]")
        pg.wait_for_timeout(300)
        pg.errs = errs
        return pg

    def test_narrow_screens_open_the_flow_wide_ones_the_film(self, server, pw):
        for w, h, want in ((360, 640, ".fw"), (412, 915, ".fw"), (768, 1024, ".fw"), (820, 1180, ".fw"), (1024, 768, ".stage"), (1280, 720, ".stage")):
            pg = pw.new_page(viewport={"width": w, "height": h})
            pg.goto(server + "tour.html")
            pg.wait_for_selector(want)
            other = ".stage" if want == ".fw" else ".fw"
            assert pg.locator(other).count() == 0 and pg.locator(".logview").count() == 0, f"{w}x{h}: opened the wrong view"
            pg.close()
        pg = pw.new_page(viewport={"width": 390, "height": 844})
        pg.goto(server + "tour.html?view=log")
        pg.wait_for_selector(".logview")
        assert pg.locator(".fw").count() == 0, "?view=log still opens the plain list"
        pg.close()

    def test_no_sideways_scroll_nothing_under_header_no_console_errors(self, server, pw):
        problems = []
        for w, h in FLOW_PHONES + [(768, 1024)]:
            pg = self._open(pw, server, w, h)
            pg.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")   # every disclosure open: the long subjects, the transcripts
            pg.wait_for_timeout(200)
            total = pg.evaluate("document.documentElement.scrollHeight")
            y = 0
            while y < total:
                pg.evaluate(f"window.scrollTo(0,{y})")
                pg.wait_for_timeout(60)
                r = pg.evaluate("""() => {
                  const hb = document.getElementById('fw-hdr').getBoundingClientRect().bottom, bad = [];
                  for (const e of document.querySelectorAll('.fw h1, .fw h2, .fw h3, .fw-subj, .fw-btn, .fw-cta, .fw-chip, .fw-fig, .fw-dept, .fw-pool, .fw-ticket, .fw-tags li')) {
                    const b = e.getBoundingClientRect(); if (!b.width) continue;
                    if (b.right > innerWidth + 0.5 || b.left < -0.5) bad.push(e.className + ' x ' + Math.round(b.left) + '-' + Math.round(b.right));
                  }
                  return { sx: document.documentElement.scrollWidth - innerWidth, hb, bad };
                }""")
                if r["sx"] > 0:
                    problems.append(f"{w}x{h}@{y}: scrolls sideways by {r['sx']}px")
                if r["bad"]:
                    problems.append(f"{w}x{h}@{y}: off the sides {r['bad'][:3]}")
                y += int(h * 0.8)
            # a jump lands the section's head just under the header, never behind it
            for beat in manifest()["beats"][1:]:
                pg.evaluate(f"document.getElementById('{beat['id']}').scrollIntoView()")
                pg.wait_for_timeout(40)
                top = pg.evaluate(f"document.querySelector('#{beat['id']} h2').getBoundingClientRect().top")
                hb = pg.evaluate("document.getElementById('fw-hdr').getBoundingClientRect().bottom")
                if top < hb - 0.5:
                    problems.append(f"{w}x{h}: {beat['id']} heading is under the header ({top:.0f} < {hb:.0f})")
            if pg.errs:
                problems.append(f"{w}x{h}: console {pg.errs[:3]}")
            pg.close()
        assert not problems, "\n".join(problems[:20])

    def test_nothing_readable_under_14px_and_every_target_is_44px(self, server, pw):
        problems = []
        for w, h in FLOW_PHONES:
            pg = self._open(pw, server, w, h)
            pg.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
            small = pg.evaluate(FLOW_TEXT_JS)
            if small:
                problems.append(f"{w}x{h}: {len(small)} text runs under 14px, e.g. {small[:3]}")
            tiny = pg.evaluate("""() => [...document.querySelectorAll('.fw a[href], .fw button, .fw summary, .fw input:not(.gate__hp)')].filter(e => {
                if (e.closest('.fw-tape')) return false; const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); })
                .map(e => (e.className || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))""")
            if tiny:
                problems.append(f"{w}x{h}: targets under 44px {tiny[:4]}")
            pg.close()
        assert not problems, "\n".join(problems)

    def test_header_is_compact_and_the_tour_button_is_gone(self, server, pw):
        M = manifest()["site"]
        for w, h in ((360, 640), (412, 915)):
            pg = self._open(pw, server, w, h)
            r = pg.evaluate("""() => { const q = s => document.querySelector(s).getBoundingClientRect();
              return { hdr: q('.fw-hdr'), cta: q('.fw-cta'), brand: q('.fw-brand'), nav: q('.fw-nav') }; }""")
            assert r["hdr"]["height"] <= 60, f"{w}: header is {r['hdr']['height']}px tall"
            assert r["cta"]["right"] <= w and r["nav"]["right"] <= r["cta"]["left"] + 1, f"{w}: the CTA covers the nav {r}"
            assert pg.locator(".fw-nav a").count() == len(M["nav"])
            assert pg.locator("a.fw-brand").get_attribute("href") == "index.html", "the brand is the way back to the front page"
            assert pg.get_by_text(M["viewFilm"], exact=True).count() == 0, "the page offers a tour of itself"
            pg.click(".fw-cta")
            pg.wait_for_timeout(900)
            r = pg.evaluate("(() => { const b = document.querySelector('#ask input[type=email]').getBoundingClientRect(); return [b.top, b.bottom, document.getElementById('fw-hdr').getBoundingClientRect().bottom]; })()")
            assert r[2] <= r[0] and r[1] <= h, f"{w}x{h}: the briefing CTA does not bring the form on screen under the header {r}"
            pg.close()

    def test_pins_only_when_the_whole_stage_fits(self, server, pw):
        problems, pinned = [], {}
        for w, h in FLOW_PHONES + [(768, 1024)]:
            pg = self._open(pw, server, w, h)
            info = pg.evaluate("""() => { const hdr = document.getElementById('fw-hdr').offsetHeight;
              return [...document.querySelectorAll('.fw-s')].map(s => ({ id: s.id, pinned: s.classList.contains('is-pinned'),
                need: s.firstElementChild.getBoundingClientRect().height, avail: innerHeight - hdr })); }""")
            pinned[(w, h)] = sum(1 for e in info if e["pinned"])
            # measured with the section pinned, its stage is the screen below the header: it never needs more
            for e in info:
                if e["pinned"] and e["need"] > e["avail"] + 1.5:
                    problems.append(f"{w}x{h}: {e['id']} is pinned but its stage is {e['need']:.0f}px of {e['avail']:.0f}")
            pg.close()
        assert pinned[(360, 640)] == 0, f"a 640px-tall phone cannot hold a stage under the header: {pinned}"
        assert pinned[(768, 1024)] >= 5, f"a tablet holds most stages: {pinned}"
        assert not problems, "\n".join(problems)

    def test_beats_advance_with_scroll_pinned_or_not(self, server, pw):
        for w, h in ((360, 640), (390, 844), (768, 1024)):
            pg = self._open(pw, server, w, h)
            seen, pools = set(), set()
            top = pg.evaluate("document.getElementById('gateway').getBoundingClientRect().top + scrollY")
            hh = pg.evaluate("document.getElementById('gateway').offsetHeight")
            for f in [x / 20 for x in range(0, 21)]:
                pg.evaluate(f"window.scrollTo(0,{top + (hh - h * 0.5) * f})")
                pg.wait_for_timeout(80)
                seen.add(pg.inner_text("#gateway .fw-decision code"))
                pools.add(pg.evaluate("[...document.querySelectorAll('#gateway .fw-pool')].map(p => p.className).join('|')"))
            assert len(seen) >= 2 and len(pools) >= 2, f"{w}x{h}: the gateway never changes as you scroll ({seen})"
            pg.close()

    def test_every_word_is_still_on_the_page(self, server, pw):
        M = manifest()
        norm = lambda t: re.sub(r"\s+", "", t)   # the lead, the "More" and the notes are separate blocks: compare the words, not the spacing
        pg = self._open(pw, server, 390, 844)
        pg.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
        for i, b in enumerate(M["beats"]):
            sid = "premise" if i == 0 else b["id"]
            text = norm(pg.evaluate(f"document.getElementById('{sid}').textContent"))
            for sentence in re.split(r"(?<=[.!?])\s+", b["body"]):   # the arrival's lead and "More" have the buttons between them
                assert norm(sentence) in text, f"{b['id']}: the body is cut at {sentence!r}"
            if b.get("copy", {}).get("aside"):
                assert norm(b["copy"]["aside"]) in text, f"{b['id']}: the aside is cut"
            for l in b.get("log", []):
                assert norm(l["subject"]) in text, f"{b['id']}: event subject {l['subject']} is missing"
                if l.get("note"):
                    assert norm(l["note"]) in text, f"{b['id']}: the note on {l['subject']} is missing"
        pg.close()

    def test_default_view_is_short_on_words(self, server, pw):
        """The point of the disclosures: far fewer words open by default than the list view, none lost (see the test above)."""
        pg = self._open(pw, server, 412, 915)
        flow = pg.evaluate("document.querySelector('.fw').innerText.split(/\\s+/).filter(Boolean).length")
        pg.close()
        pg = pw.new_page(viewport={"width": 412, "height": 915})
        pg.goto(server + "tour.html?view=log")
        pg.wait_for_selector(".logview")
        log = pg.evaluate("document.querySelector('.logview').innerText.split(/\\s+/).filter(Boolean).length")
        pg.close()
        assert flow < 0.8 * log, f"the flow opens with {flow} words, the list with {log}"

    def test_reduced_motion_never_pins_and_shows_final_states(self, server, pw):
        for w, h in ((390, 844), (1440, 900)):
            ctx = pw.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce")
            pg = ctx.new_page()
            pg.goto(server + "tour.html")
            pg.wait_for_selector(".fw[data-ready]")
            pg.wait_for_timeout(300)
            assert pg.evaluate("document.documentElement.classList.contains('fw-flat')")
            assert pg.evaluate("document.querySelectorAll('.fw-s.is-pinned').length") == 0
            last = manifest()["beats"][[b["id"] for b in manifest()["beats"]].index("gateway")]["copy"]["decisions"][-1]["route"]
            assert pg.inner_text("#gateway .fw-decision code") == last, f"{w}: reduced motion shows the first state, not the last"
            assert pg.evaluate("[...document.querySelectorAll('.fw-rv')].every(e => getComputedStyle(e).opacity === '1')")
            ctx.close()

    def test_the_footer_and_the_list_are_one_tap_apart(self, server, pw):
        M = manifest()["site"]
        pg = self._open(pw, server, 390, 844)
        assert pg.locator(f'.fw-foot a[href="{M["viewSimulationHref"]}"]').count() == 1, "the footer carries the 3D simulation link"
        pg.click(f'.fw-foot button:has-text("{M["viewLog"]}")')
        pg.wait_for_selector(".logview")
        assert pg.locator("a.hud__brief").is_visible() and pg.locator(".hud__nav button.btn").count() == 0, "the list's header offers the briefing, not the tour"
        pg.click(f'.logview__tour')
        pg.wait_for_selector(".fw[data-ready]")
        pg.close()

    def test_ask_form_posts_the_briefing_signup(self, server, pw):
        A = beat(manifest(), "ask")["copy"]
        pg = self._open(pw, server, 390, 844)
        sent = []

        def answer(route, request):
            sent.append(request.post_data)
            route.fulfill(status=200, content_type="application/json", body='{"ok": true, "id": "x"}')
        pg.route("**/_forms/briefing", answer)
        pg.evaluate("document.getElementById('ask').scrollIntoView()")
        pg.fill("#ask-email-flow", "someone@example.com")
        pg.click("#ask button[type=submit]")
        pg.wait_for_timeout(500)
        assert sent and "someone@example.com" in sent[0]
        assert A["done"] in pg.inner_text("#ask")
        pg.close()

    def test_reload_and_deep_links_keep_the_place(self, server, pw):
        pg = self._open(pw, server, 390, 844, "#heyma")
        pg.wait_for_timeout(300)
        top = pg.evaluate("document.querySelector('#heyma h2').getBoundingClientRect().top")
        assert 40 < top < 400, f"#heyma did not land on its section (heading at {top})"
        pg.evaluate("window.scrollTo(0, 7000)")
        pg.wait_for_timeout(300)
        y = pg.evaluate("scrollY")
        pg.reload()
        pg.wait_for_selector(".fw[data-ready]")
        pg.wait_for_timeout(400)
        assert abs(pg.evaluate("scrollY") - y) < 300, "a reload lost the place"
        pg.close()


# ---------------------------------------------------------------- one press of Down is one section

@pytest.mark.skipif(not LAYOUT, reason="set OVERNIGHT_LAYOUT=1 (needs playwright + chromium)")
class TestStepping(_Browser):
    """Presses the real page. ?pace=0.2 plays every move five times faster, so the whole tour is about 35 seconds."""
    PACE = 0.2

    def test_every_press_is_one_section(self, server):
        probe = Path(__file__).resolve().parents[1] / "overnight" / "step-probe.py"
        r = subprocess.run([sys.executable, str(probe), server, "--pace", str(self.PACE), "--json"], capture_output=True, text=True, timeout=400)
        assert r.stdout.strip(), r.stderr
        rep = json.loads(r.stdout)
        assert not rep["failed"], "\n".join(rep["failed"][:20])
        S = score()
        assert len(rep["moves"]) == len(S["majors"]), "one rest per major"
        # each move lasts what the score says (the node check prints the table for this viewport height)
        if NODE:
            t = subprocess.run([NODE, str(Path(__file__).with_name("overnight_score_check.js")), "--json"], capture_output=True, text=True, env={**os.environ, "OVERNIGHT_SITE": str(SITE)})
            nominal = json.loads(t.stdout)["720"]["forwardMs"]
            for mv, ms in zip(rep["moves"], nominal):
                want = ms * self.PACE
                assert 0.6 * want <= mv["ms"] <= 1.4 * want, f"{mv['major']}: moved for {mv['ms']}ms, the score says {want:.0f}ms"
        staff = next(m for m in rep["moves"] if m["major"] == "staff")
        assert staff["max_frame_gap_ms"] <= 150, f"the staff roll stuttered: a {staff['max_frame_gap_ms']}ms gap between frames"

    def test_simulation_link_and_header(self, server, pw):
        M = manifest()["site"]
        # the link is the last thing the header drops: it stays from a 900px window up to wide, and no header wraps
        for w, h in self.VIEWPORTS + [(1204, 800), (1210, 800), (1100, 800), (1024, 768), (820, 1180)]:
            pg = pw.new_page(viewport={"width": w, "height": h})
            pg.goto(server + "tour.html?view=film")
            pg.wait_for_selector(".hud")
            a = pg.locator("a.hud__sim")
            assert a.is_visible(), f"{w}: the 3D simulation link is hidden"
            assert a.get_attribute("href") == M["viewSimulationHref"] and a.get_attribute("target") == "_blank" and "noopener" in a.get_attribute("rel")
            assert a.inner_text() == M["viewSimulation"]
            hh = pg.evaluate("document.querySelector('.hud').getBoundingClientRect().height")
            assert hh <= 82, f"{w}: the header wrapped to {hh}px"
            pg.click(".hud__nav button.btn")           # View as log: the link stays
            pg.wait_for_selector(".logview")
            assert pg.locator("a.hud__sim").is_visible()
            pg.close()

    def test_phone_reaches_the_simulation_from_the_footer(self, server, pw):
        M = manifest()["site"]
        for q, sel in (("tour.html", ".fw-foot a[target=_blank]"), ("tour.html?view=log", "a.foot__sim")):
            pg = pw.new_page(viewport={"width": 390, "height": 844})
            pg.goto(server + q)
            pg.wait_for_selector(".fw[data-ready], .logview")
            assert not pg.locator("a.hud__sim").is_visible() and pg.locator(sel).is_visible(), q
            assert pg.locator(sel).get_attribute("href") == M["viewSimulationHref"]
            assert pg.evaluate("document.documentElement.scrollWidth") <= 390, "the phone header overflowed"
            pg.close()

    def test_tablet_keeps_the_caret(self, server, pw):
        """760 to 900px opens the film: no Down key on a tablet, so the caret must be there (the gauge may go)."""
        pg = pw.new_page(viewport={"width": 820, "height": 1180}, has_touch=True)
        pg.goto(server + "tour.html?view=film&pace=0.2")
        pg.wait_for_selector(".stage")
        pg.wait_for_timeout(700)
        assert pg.locator(".next").is_visible() and not pg.locator(".gauge").is_visible()
        pg.tap(".next")
        pg.wait_for_function("document.querySelector('.stage').dataset.station === '1' && document.querySelector('.stage').dataset.motion === 'rest'", timeout=20000)
        pg.close()

    def test_reload_and_deep_links_keep_the_place(self, server, pw):
        pg = pw.new_page(viewport={"width": 1280, "height": 720})
        pg.goto(server + "tour.html?view=film&pace=0.1")
        pg.wait_for_selector(".stage")
        pg.wait_for_timeout(700)
        for _ in range(3):
            pg.keyboard.press("ArrowDown")
            pg.wait_for_timeout(100)
            pg.wait_for_function("document.querySelector('.stage').dataset.motion === 'rest'", timeout=20000)
        assert pg.evaluate("location.hash") == "#numbers"
        pg.reload()
        pg.wait_for_selector(".stage")
        pg.wait_for_timeout(1200)
        st = pg.evaluate("({s: +document.querySelector('.stage').dataset.station, m: document.querySelector('.stage').dataset.motion, b: document.querySelector('.stage').dataset.beat})")
        assert st == {"s": 3, "m": "rest", "b": "numbers"}, f"a reload lost the place: {st}"
        pg.close()
        pg = pw.new_page(viewport={"width": 1280, "height": 720})   # a fresh tab: the hash alone
        pg.goto(server + "tour.html?view=film#staff")
        pg.wait_for_selector(".stage")
        pg.wait_for_timeout(1200)
        assert pg.evaluate("document.querySelector('.stage').dataset.beat") == "staff"
        pg.close()

    def test_tablet_card_and_loop_label_fit(self, server, pw):
        """1024x768: the department card is only as wide as the gap by the building. Nothing may run past it or be cut mid-sentence."""
        S = score()
        pg = pw.new_page(viewport={"width": 1024, "height": 768})
        pg.goto(server + "tour.html?view=film")
        pg.wait_for_selector(".hud")
        bad = []
        for mid in ("clock-records", "agents-desk", "runs-on-itself"):
            m = next(x for x in S["majors"] if x["id"] == mid)
            y = (m["start"] + (m["end"] - m["start"]) * 0.6) * S["scale"] * 768 / 100
            pg.evaluate(f"window.scrollTo(0,{y})")
            pg.wait_for_timeout(1500)
            bad += pg.evaluate("""(mid) => {
              const out = [], inside = (e, box) => { const r = e.getBoundingClientRect(); return r.right <= box.right + 0.5 && r.left >= box.left - 0.5; };
              if (mid === 'runs-on-itself') {
                const ring = document.querySelector('.loop__ring').getBoundingClientRect(), lab = document.querySelector('.loop__core .eyebrow').getBoundingClientRect();
                const cx = ring.left + ring.width / 2, cy = ring.top + ring.height / 2, rad = ring.width / 2;
                for (const [x, y] of [[lab.left, lab.top], [lab.right, lab.top], [lab.left, lab.bottom], [lab.right, lab.bottom]])
                  if (Math.hypot(x - cx, y - cy) > rad - 4) out.push('loop label corner outside the ring');
                return out;
              }
              const card = document.querySelector('.scard--dept'); if (!card) return ['no department card'];
              const box = card.getBoundingClientRect();
              card.querySelectorAll('.dept__name,.dept__role,.dept__n,.dept__label,.dept__stamp').forEach(e => {
                if (!inside(e, box)) out.push(e.className + ' runs past the card: ' + e.textContent.slice(0, 30));
              });
              card.querySelectorAll('.dept__label').forEach(e => { if (e.scrollHeight > e.clientHeight + 1) out.push('label cut: ' + e.textContent.slice(0, 30)); });
              return out;
            }""", mid)
        pg.close()
        assert not bad, "\n".join(bad)

    def test_header_does_not_jitter(self, server, pw):
        S = score()
        pg = pw.new_page(viewport={"width": 1280, "height": 720})
        pg.goto(server + "tour.html?view=film")
        pg.wait_for_selector(".hud")
        xs = {}
        for m in S["majors"][2:]:
            y = (m["start"] + (m["end"] - m["start"]) * 0.5) * S["scale"] * 720 / 100
            pg.evaluate(f"window.scrollTo(0,{y})")
            pg.wait_for_timeout(450)
            xs[m["id"]] = round(pg.evaluate("document.querySelector('.hud__nav').getBoundingClientRect().left"))
        pg.close()
        assert len(set(xs.values())) == 1, f"the header nav moves with the place name: {xs}"

    def test_log_view_deep_link_scrolls_to_the_entry(self, server, pw):
        pg = pw.new_page(viewport={"width": 390, "height": 844})
        pg.goto(server + "tour.html?view=log#flume")
        pg.wait_for_selector("#log-flume")
        pg.wait_for_timeout(500)
        top = pg.evaluate("document.getElementById('log-flume').getBoundingClientRect().top")
        assert pg.evaluate("window.scrollY") > 500 and 0 <= top < 200, f"#flume did not land on its entry (top {top})"
        pg.close()

    def test_log_view_has_no_empty_window_before_the_close(self, server, pw):
        pg = pw.new_page(viewport={"width": 390, "height": 844})
        pg.goto(server + "tour.html?view=log")
        pg.wait_for_selector(".logview__ask")
        assert pg.locator(".logview__you").count() == 0, "an unlit window with no label sits above the close"
        pg.close()

    def test_log_view_has_no_film_chrome(self, server, pw):
        for w, h in ((1280, 720), (390, 844)):
            pg = pw.new_page(viewport={"width": w, "height": h})
            pg.goto(server + "tour.html?view=log")
            pg.wait_for_selector(".logview")
            assert pg.locator(".gauge").count() == 0 and pg.locator(".next").count() == 0, f"{w}: the log view shows film chrome"
            pg.close()
        pg = pw.new_page(viewport={"width": 390, "height": 844})   # narrow screens open in the flow, which has no film chrome either
        pg.goto(server + "tour.html")
        pg.wait_for_selector(".fw[data-ready]")
        assert pg.locator(".gauge").count() == 0 and pg.locator(".next").count() == 0 and pg.locator(".stage").count() == 0
        pg.close()

    def test_reduced_motion_cuts(self, server, pw):
        ctx = pw.new_context(viewport={"width": 1280, "height": 720}, reduced_motion="reduce")
        pg = ctx.new_page()
        pg.goto(server + "tour.html?view=film")
        pg.wait_for_selector(".stage")
        pg.wait_for_timeout(600)
        pg.keyboard.press("ArrowDown")
        pg.wait_for_timeout(150)
        st = pg.evaluate("({m: document.querySelector('.stage').dataset.motion, s: +document.querySelector('.stage').dataset.station, y: scrollY})")
        assert st["m"] == "rest" and st["s"] == 1, f"a step under reduced motion must be a cut to the station: {st}"
        ctx.close()

    def test_caret_and_gauge_never_cover_copy(self, server, pw):
        """At every station, at the viewports that bind (and a tablet, where the film still opens): the caret and the
        Crank pill clear the captions, the cards and the nameplates; the gauge's ground sits on the ground line (48px above the stage bottom)."""
        problems = []
        for w, h in ((1280, 720), (1440, 860), (820, 1180)):
            pg = pw.new_page(viewport={"width": w, "height": h})
            pg.goto(server + "tour.html?view=film&pace=0.1")
            pg.wait_for_selector(".stage")
            pg.wait_for_timeout(700)
            for n in range(23):
                if n:
                    pg.keyboard.press("ArrowDown")
                    pg.wait_for_timeout(100)
                    pg.wait_for_function("document.querySelector('.stage').dataset.motion === 'rest'", timeout=30000)
                    pg.wait_for_timeout(500)
                hits = pg.evaluate("""() => {
                  const pill = document.querySelector('.crank'); pill.textContent = 'Still there? Crank keeps things moving.'; pill.classList.add('is-on');
                  const R = e => e.getBoundingClientRect(), caret = R(document.querySelector('.next')), gauge = R(document.querySelector('.gauge')), crank = R(pill);
                  const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
                  const out = [];
                  document.querySelectorAll('.cap, .scard, .plate, .roll, .org__grid, .directory, .car__screen, .car__list, .gate, .glass, .captions .on-caption, .cap__hint, .cap__actions').forEach(e => {
                    const r = R(e); if (r.width < 2 || r.height < 2) return;
                    if (e.closest('[style*="opacity: 0"]')) return;
                    if (hit(caret, r)) out.push('caret over ' + e.className);
                    if (hit(gauge, r)) out.push('gauge over ' + e.className);
                    if (hit(crank, r)) out.push('crank pill over ' + e.className);
                  });
                  if (gauge.width > 0) {
                    // the world's ground line is 48px above the stage bottom (the camera moves the building, not that line's rest)
                    const ground = R(document.querySelector('.stage')).bottom - 48, bar = R(document.querySelector('.gauge__ground')).bottom;
                    if (Math.abs(ground - bar) > 2) out.push('gauge ground ' + bar + ' is not the ground line ' + ground);
                  }
                  return out;
                }""")
                for hh in hits:
                    problems.append(f"{w}x{h} station {n}: {hh}")
            pg.close()
        assert not problems, "\n".join(problems[:20])



# ---------------------------------------------------------------- resize, rotation: a resized page must equal a fresh load
#
# Every page caches geometry (front.js geom(), flow.js readGeo(), the film's track top) and re-reads it only on a resize, a
# font, or a ResizeObserver. On 2026-11-23 a perf pass dropped the front page's resize listener and 521 tests stayed green, because
# none of them ever resized a page: pin decisions and --avail stayed at the old size until a reload. These tests open a page at
# one size, resize it to another, and require the same state a fresh load at the second size gives, at several scroll positions.

SNAPSHOT = """() => {
  const keep = ['--avail', '--q', '--f'];
  const props = [], pinned = [], steps = [];
  document.querySelectorAll('*').forEach((e, i) => {
    if (e.style && e.style.length) for (const k of keep) { const v = e.style.getPropertyValue(k); if (v !== '') props.push([i, k, v.trim()]); }
    if (e.classList.contains('is-pinned')) pinned.push(e.id || e.className);
    if (e.dataset && e.dataset.step !== undefined) steps.push([e.id || e.className, e.dataset.step]);
  });
  return { height: document.documentElement.scrollHeight, props, pinned, steps };
}"""


def _same(a, b):
    """Differences between two SNAPSHOTs: numbers within 0.02 (or 1.5px for px) are equal."""
    out = []
    if abs(a["height"] - b["height"]) > 2:
        out.append(f"page height {a['height']} vs fresh {b['height']}")
    if a["pinned"] != b["pinned"]:
        out.append(f"pinned {a['pinned']} vs fresh {b['pinned']}")
    if a["steps"] != b["steps"]:
        out.append(f"steps {a['steps']} vs fresh {b['steps']}")
    pa = {(i, k): v for i, k, v in a["props"]}
    pb = {(i, k): v for i, k, v in b["props"]}
    for key in sorted(set(pa) | set(pb)):
        va, vb = pa.get(key), pb.get(key)
        if va == vb:
            continue
        try:
            fa, fb = float(va.replace("px", "")), float(vb.replace("px", ""))
            if abs(fa - fb) <= (1.5 if "px" in (va or "") else 0.02):
                continue
        except (AttributeError, ValueError):
            pass
        out.append(f"element {key[0]} {key[1]} = {va} vs fresh {vb}")
    return out


@pytest.mark.skipif(not LAYOUT, reason="set OVERNIGHT_LAYOUT=1 (needs playwright + chromium)")
class TestResize(_Browser):
    """A page resized (or a phone rotated) must look and behave like a fresh load at the new size."""

    def _settle(self, pg, ms=450):
        """Wait out the rAF-coalesced resize handling, then until fonts are in and the page height holds still for 4 frames
        spaced 120ms apart (a fresh load reflows for up to a second while late fonts and the exhibits' measure land)."""
        pg.wait_for_timeout(ms)
        pg.evaluate("""() => new Promise(done => {
          const t0 = performance.now(); let last = -1, same = 0;
          (document.fonts ? document.fonts.ready : Promise.resolve()).then(function poll() {
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const h = document.documentElement.scrollHeight;
              same = h === last ? same + 1 : 0; last = h;
              if (same >= 3 || performance.now() - t0 > 6000) done(); else setTimeout(poll, 120);
            }));
          });
        })""")

    def _compare(self, pw, url, ready, a, b, fractions=(0.0, 0.2, 0.45, 0.7, 0.95)):
        problems = []
        resized = pw.new_page(viewport={"width": a[0], "height": a[1]})
        errs = []
        resized.on("pageerror", lambda e: errs.append(str(e)))
        resized.goto(url); resized.wait_for_selector(ready); self._settle(resized)
        resized.evaluate("window.scrollTo(0, document.documentElement.scrollHeight * 0.3)"); self._settle(resized, 250)
        resized.set_viewport_size({"width": b[0], "height": b[1]}); self._settle(resized, 700)
        fresh = pw.new_page(viewport={"width": b[0], "height": b[1]})
        fresh.goto(url); fresh.wait_for_selector(ready); self._settle(fresh)
        for f in fractions:
            for pg in (resized, fresh):
                pg.evaluate(f"window.scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) * {f}))")
                self._settle(pg)
            for d in _same(resized.evaluate(SNAPSHOT), fresh.evaluate(SNAPSHOT)):
                problems.append(f"{a[0]}x{a[1]} -> {b[0]}x{b[1]} at {int(f * 100)}%: {d}")
        if errs:
            problems.append(f"{a} -> {b}: page errors {errs[:3]}")
        resized.close(); fresh.close()
        return problems

    def test_front_page(self, server, pw):
        problems = []
        for a, b in (((1280, 900), (900, 500)), ((900, 500), (1280, 900)), ((390, 844), (844, 390)), ((844, 390), (390, 844)), ((1440, 900), (412, 915))):
            problems += self._compare(pw, server, "html.ready", a, b)
        assert not problems, "\n".join(problems[:25])

    def test_flow_view(self, server, pw):
        problems = []
        for a, b in (((390, 844), (768, 1024)), ((768, 1024), (390, 844)), ((390, 844), (844, 390)), ((844, 390), (390, 844)), ((360, 640), (430, 932))):
            problems += self._compare(pw, server + "tour.html?view=flow", ".fw[data-ready]", a, b)
        assert not problems, "\n".join(problems[:25])

    def test_film_view(self, server, pw):
        """The film caches the track's top; after a resize, the page height and where Down lands must match a fresh load."""
        url = server + "tour.html?view=film&pace=0.2"

        def press(pg, n):
            for _ in range(n):
                pg.keyboard.press("ArrowDown")
                try:
                    pg.wait_for_function("document.querySelector('.stage').dataset.motion === 'moving'", timeout=1500)
                except Exception:
                    pass
                pg.wait_for_function("document.querySelector('.stage').dataset.motion === 'rest'", timeout=60000)
                pg.wait_for_timeout(80)

        def state(pg):
            return pg.evaluate("() => ({ y: Math.round(scrollY), station: +document.querySelector('.stage').dataset.station, height: document.documentElement.scrollHeight })")

        problems = []
        for a, b, before, after in (((1280, 720), (1000, 640), 2, 1), ((1000, 640), (1440, 900), 4, 2)):
            resized = pw.new_page(viewport={"width": a[0], "height": a[1]})
            resized.goto(url); resized.wait_for_selector(".stage"); self._settle(resized, 900)
            press(resized, before)
            resized.set_viewport_size({"width": b[0], "height": b[1]}); self._settle(resized, 900)
            press(resized, after)
            fresh = pw.new_page(viewport={"width": b[0], "height": b[1]})
            fresh.goto(url); fresh.wait_for_selector(".stage"); self._settle(fresh, 900)
            press(fresh, before + after)
            r, f = state(resized), state(fresh)
            if r["station"] != f["station"] or abs(r["y"] - f["y"]) > 2 or abs(r["height"] - f["height"]) > 2:
                problems.append(f"{a} -> {b}, {before}+{after} presses: resized {r} vs fresh {f}")
            resized.close(); fresh.close()
        assert not problems, "\n".join(problems)
