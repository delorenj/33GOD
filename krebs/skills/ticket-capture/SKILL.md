---
name: ticket-capture
description: Visual evidence for a Krebs ticket handback or review. Use it when a ticket's change is user-visible (a web page, screen, UI, dashboard or rendered output) and you are writing the handback evidence comment, or judging one as the verdict giver. It decides whether the change is visual (open-capture assess-pr), captures it in headless Chromium (oc-evidence takes an after shot, a stitched before and after, and an optional walkthrough video), publishes through the artifacts skill and gives you links for the comment. It is best effort and never holds a ticket.
---

# ticket-capture: pictures in the handback

Krebs lifecycle spec 2.10.0, transition `handback.visual_evidence`. A user-visible change is
easier to judge from a picture than from a paragraph. This skill turns "the settings page now has
a dark mode toggle" into a link that shows it.

Tools (both on PATH, from `~/code/open-capture`, repo `delorenj/open-capture`):

| Command | Does |
|---|---|
| `open-capture assess-pr --title T --file F... --json` | Decides whether a change is visual (`eligibility`: `visual` or `non_visual`) |
| `oc-evidence --url URL [--before URL] [--record-ms N] --name NAME --publish --json` | Headless capture, then publish; prints `page_url`, `video_url`, `markdown` |
| `open-capture doctor --json` | Readiness check (ffmpeg, encoders) when something fails |

## 1. Decide

```bash
open-capture assess-pr --title "<ticket title>" \
  $(git diff --name-only <first-commit>^..HEAD | sed 's/^/--file /') --json
```

- `non_visual`: stop. Write nothing about capture in the evidence comment.
- `visual`: carry on. `suggested_format` is a hint: `video` means motion matters (pass
  `--record-ms 6000`), and anything else means screenshots are enough.
- If assess says `non_visual` but you know the change is visible (a CSS-only fix in an
  odd path, say), trust yourself and capture anyway.

## 2. Find a URL

Capture what the change looks like where it runs, never in the live browser (Kapture). `oc-evidence`
runs its own headless Chromium.

- Deployed (spa-host, a Traefik route, a preview): use that URL.
- Local only: start the repo's dev server in the background (`mise run dev`, `npm run dev`,
  whatever the README says), wait for it to answer, capture `http://127.0.0.1:<port>/<page>`,
  then stop it. Do not leave it running.
- Before: if the old version is still served (prod while you captured a preview), pass it as
  `--before`. Otherwise skip it. Do not rebuild old commits just to get a before shot.
- Native apps, TUIs, phones: oc-evidence is web-only. For a desktop window use the
  `agent-workspace-linux` skill's screenshot. For a phone, use the mobile-devex device screenshot.
  If neither applies, skip the capture and say so.

## 3. Capture and publish

```bash
oc-evidence --url "$URL" [--before "$OLD_URL"] [--record-ms 6000] \
  --name "<TICKET-REF>-<page>" --project "<repo slug>" --publish --json
```

It writes `after.png`, plus `before.png` and `compare.png` (Before | After) when there is a
before, and with `--record-ms` a `walkthrough.webm` of the page scrolling. It publishes the images
as one page on MinIO (`s3.delo.sh/projects/<project>/<date>/<name>/`) and the video on
`v.delo.sh`, and returns `ok: true` with the links. Look at the PNG yourself (Read it) before you
link it: a blank page, a login wall or an error screen is no evidence. Fix the URL, or skip.

Options: `--viewport 390x844` for a phone-sized view, `--full-page` for long pages, and
`--wait-ms 3000` for slow single-page apps.

## 4. Link it

Add the `markdown` lines to the evidence comment, under one plain sentence that says what the
pictures show:

> The settings page now has a dark mode toggle in the header (before and after below).
> Screenshots: https://s3.delo.sh/projects/...
> Walkthrough video: https://v.delo.sh/...

## Best effort, always

A capture never holds a ticket. If any step fails (no server, ffmpeg missing, publish pending),
write one line in the evidence comment, such as "No screenshots: the dev server needs a
database I could not start", and hand back as usual. Never add `lifecycle:blocked` or
`needs-input` because of a capture.

## As the verdict giver

Open the links and judge the change against the acceptance criteria from what you see. If a
visual change came back with no capture, you may run steps 1 to 3 yourself. A missing capture is
worth a note in the verdict. It is never on its own a reason to send the ticket back.

## Never

- Use the live browser, or `capture-share` / `capture-pr-offer` from the upstream plugin. Those
  post to GitHub or GitLab PRs, which is a client-visible send. Publishing goes through the
  artifacts skill only.
- Paste local paths or `file://` links into a comment. Link only the published `https://` URLs
  from a receipt that says `ok: true`.
- Capture pages that show secrets or other people's data unredacted. Use
  `open-capture annotate` with a redaction box first, or skip the capture.
