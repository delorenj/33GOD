#!/usr/bin/env python3
"""Build the slim, self-hosted web fonts in site/fonts/ (run it again only when a face or the glyph set changes).

    uv run --with fonttools --with brotli python3 build-fonts.py [--src DIR]

Why: the page used to pull five full variable fonts from Google (369 KB, 78% of the first load, requested only after the
hero was drawn, with two extra TLS connections). This pins each face to the weights the CSS really uses and cuts it down to
the glyphs the pages use: about 110 KB, from our own origin, cached for a year.

Sources are the OFL fonts in github.com/google/fonts (ofl/newsreader, ofl/atkinsonhyperlegiblenext, ofl/atkinsonhyperlegiblemono),
downloaded into --src (default /tmp/g33-fonts-src; the script fetches what is missing).

Weights (grep the CSS for `font:` and `font-weight` before changing these):
  Newsreader roman and italic pinned to wght 400, opsz kept whole (6-72: display sizes use 'opsz' 20 to 72). Keeping a wght
    range costs 3x the bytes (117 KB for 360-500 against 33 KB pinned), so the tour's 360/380 display weights draw at 400.
    The @font-face still declares 300-500 so the browser never synthesises bold or fades the face for those weights.
  Atkinson Hyperlegible Next roman and italic 400-700 (400, 500, 600 and 640 are used)
  Atkinson Hyperlegible Mono 400-700

Glyphs: Basic Latin, Latin-1 Supplement, General Punctuation, Latin Extended-A's oe/dotless i, the arrows block, the minus
and multiplication signs, check marks and the four-point star, plus every non-ASCII character that appears in the site's
manifest, HTML and scripts. Characters the face does not have (none of these faces has arrows, check marks or the star) are
left to the fallback font, exactly as they were with Google's files. Every layout feature is kept (tnum is used). Each face is two files, core and "-more", split by unicode-range (see build()).

Output names carry a content hash, so /fonts/ can be served `immutable` for a year: a changed cut is a new file name.
"""
import hashlib
import io
import json
import pathlib
import re
import sys
import urllib.parse
import urllib.request

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = pathlib.Path(__file__).resolve().parent
SITE = HERE / "site"
OUT = SITE / "fonts"
SRC = pathlib.Path(sys.argv[sys.argv.index("--src") + 1]) if "--src" in sys.argv else pathlib.Path("/tmp/g33-fonts-src")
GF = "https://github.com/google/fonts/raw/main/ofl/"

# key -> (source file under ofl/<dir>/, axis limits, css family, style, css weight range)
FACES = {
    "newsreader":          ("newsreader/Newsreader[opsz,wght].ttf",                    {"wght": 400}, "Newsreader", "normal", "300 500"),
    "newsreader-italic":   ("newsreader/Newsreader-Italic[opsz,wght].ttf",             {"wght": 400}, "Newsreader", "italic", "300 500"),
    "atkinson-next":        ("atkinsonhyperlegiblenext/AtkinsonHyperlegibleNext[wght].ttf",        {"wght": (400, 700)}, "Atkinson Hyperlegible Next", "normal", "400 700"),
    "atkinson-next-italic": ("atkinsonhyperlegiblenext/AtkinsonHyperlegibleNext-Italic[wght].ttf", {"wght": (400, 700)}, "Atkinson Hyperlegible Next", "italic", "400 700"),
    "atkinson-mono":        ("atkinsonhyperlegiblemono/AtkinsonHyperlegibleMono[wght].ttf",        {"wght": (400, 700)}, "Atkinson Hyperlegible Mono", "normal", "400 700"),
}
LICENSES = ("newsreader", "atkinsonhyperlegiblenext", "atkinsonhyperlegiblemono")

BASE = (
    list(range(0x20, 0x7F)) + list(range(0xA0, 0x100))            # Basic Latin, Latin-1 Supplement
    + [0x131, 0x152, 0x153, 0x2C6, 0x2DA, 0x2DC]                  # dotless i, oe, a few modifiers
    + list(range(0x2000, 0x2070))                                 # General Punctuation (dashes, curly quotes, ellipsis, bullet)
    + [0x20AC, 0x2122, 0x2215]                                    # euro, trade, division slash
    + list(range(0x2190, 0x2200))                                 # arrows
    + [0x2212, 0xD7, 0x2713, 0x2714, 0x2726]                      # minus, multiplication, check marks, four-point star
)


def site_codepoints():
    """Every non-ASCII character in what the pages ship, JSON escapes decoded."""
    cps = set()
    for name in ("manifest.json", "score.json", "index.html", "tour.html", "404.html", "flow.js", "overnight.js", "front.js", "sky.js", "tower.js", "forms.js", "dolly.js", "score.js"):
        p = SITE / name
        if not p.exists():
            continue
        t = p.read_text(encoding="utf-8")
        if name.endswith(".json"):
            t = json.dumps(json.load(p.open(encoding="utf-8")), ensure_ascii=False)
        t = re.sub(r"\\u([0-9a-fA-F]{4})", lambda m: chr(int(m.group(1), 16)), t)
        cps |= {ord(c) for c in t if ord(c) > 0x7E}
    return cps


def fetch(rel):
    dest = SRC / pathlib.PurePosixPath(rel).name
    if not dest.exists():
        SRC.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(GF + urllib.parse.quote(rel, safe="/"), dest)
    return dest


def ranges(cps):
    """U+0020-007E,U+00A0,... for a unicode-range descriptor."""
    cps = sorted(cps)
    out, a, b = [], None, None
    for c in cps:
        if a is None:
            a = b = c
        elif c == b + 1:
            b = c
        else:
            out.append((a, b)); a = b = c
    if a is not None:
        out.append((a, b))
    return ", ".join(f"U+{x:04X}" if x == y else f"U+{x:04X}-{y:04X}" for x, y in out)


def make(instanced, unicodes):
    """Subset an instanced font to these codepoints; return (woff2 bytes, codepoints the file really holds)."""
    font = TTFont(io.BytesIO(instanced))
    opts = subset.Options()
    opts.layout_features = ["*"]
    opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    opts.notdef_outline = True
    opts.hinting = False
    opts.glyph_names = False
    opts.legacy_kern = False
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=sorted(unicodes))
    sub.subset(font)
    have = {c for c in font.getBestCmap() if c in unicodes}
    buf = io.BytesIO()
    font.flavor = "woff2"
    font.save(buf)
    return buf.getvalue(), have


def build():
    OUT.mkdir(exist_ok=True)
    used = site_codepoints()
    # "core" is what the pages draw today (ASCII, the typographic marks, anything the site's files hold); "more" is the rest
    # of the standard set (Latin-1 accents, punctuation, arrows, check marks), declared with a unicode-range of its own so a
    # browser downloads it only when a page character needs it. New copy with an accented name still draws in the face.
    core = set(range(0x20, 0x7F)) | used | {0xA0, 0xA7, 0xA9, 0xB7, 0xD7, 0xE9, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2212}
    more = set(BASE) - core
    css = ["/* Self-hosted, slimmed copies of Newsreader, Atkinson Hyperlegible Next and Atkinson Hyperlegible Mono (SIL OFL 1.1, see LICENSE.txt).",
           "   Written by overnight/build-fonts.py: do not edit by hand. Each face keeps only the weights the CSS uses. The first file of a face holds the",
           "   glyphs the pages draw; the second holds the rest of Latin-1, punctuation and symbols and is fetched only if a page needs one of them.",
           "   File names carry a content hash and /fonts/ is served immutable for a year; a changed cut gets a new name. */"]
    total = 0
    for old in OUT.glob("*.woff2"):
        old.unlink()
    for key, (rel, limits, family, style, weights) in FACES.items():
        font = instancer.instantiateVariableFont(TTFont(str(fetch(rel))), limits, inplace=False)
        tmp = io.BytesIO()
        font.save(tmp)           # round-trip: the subsetter trips over the instancer's sparse gvar until the font is reloaded
        instanced = tmp.getvalue()
        for part, want in (("", core), ("-more", more)):
            data, have = make(instanced, want)
            if not have:
                continue
            h = hashlib.sha256(data).hexdigest()[:8]
            fname = f"{key}{part}.{h}.woff2"
            (OUT / fname).write_bytes(data)
            total += len(data)
            print(f"{fname:46s} {len(data):7d} B  {len(have):3d} codepoints")
            css.append(f"@font-face {{ font-family: \"{family}\"; font-style: {style}; font-weight: {weights}; font-display: swap; "
                       f"src: url({fname}) format(\"woff2\"); unicode-range: {ranges(have)}; }}")
    (OUT / "fonts.css").write_text("\n".join(css) + "\n", encoding="utf-8")
    lic = []
    for d in LICENSES:
        p = SRC / f"{d}-OFL.txt"
        if not p.exists():
            urllib.request.urlretrieve(f"{GF}{d}/OFL.txt", p)
        lic.append(f"===== {d} =====\n" + p.read_text(encoding="utf-8").strip() + "\n")
    (OUT / "LICENSE.txt").write_text("\n".join(lic), encoding="utf-8")
    print(f"total {total} B in {len(FACES)} faces; the pages need the first file of each ({len(core)} codepoints asked for)")


if __name__ == "__main__":
    build()
