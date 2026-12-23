#!/usr/bin/env python3
"""i19-desk: the I-19 / I-20 coordination desk.

One script, five jobs:
  refresh   read every workstream's board, render the dashboard, publish it on change
  brief     print the compact state an analyze-and-decide pass works from
  kickoff   send each owner PM the epics-and-stories kickoff (idempotent per kickoff_rev)
  ask       send one owner PM a bounded question with the desk callback
  apply     execute an analyze-and-decide plan file (asks, promotions, comments, Needs Jarad)
  tick      the Candybar entry: cheap change check, refresh, and an analysis turn on real change

Boards are the record. The desk keeps only a cache of what it read and a receipt for what it sent
(~/.local/state/i19-desk). Stdlib only; run with python3 -I.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import fcntl
import hashlib
import html
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import uuid
import urllib.request
from contextlib import closing
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
ROSTER_PATH = SKILL / "roster.json"
STATE = Path(os.environ.get("I19_DESK_STATE", str(Path.home() / ".local/state/i19-desk")))
PUBLISH = Path.home() / ".agents/skills/artifacts/scripts/publish.py"
GATEWAY_DB = Path.home() / ".hermes/bloodbank-hermes-gateway-state.sqlite3"
NS = uuid.UUID("5d0f3c1e-19de-4c6b-9a5e-1d19de5c0019")
DESK_TAG = "[i19-desk]"
STATUS_TAG = "[i19-desk:status]"
HOLDS = ("lifecycle:blocked", "lifecycle:needs-input", "agent:failed", "lifecycle:human")
PRIORITY = {"urgent": 0, "high": 1, "medium": 2, "low": 3, "none": 4}
MAX_TICKETS = 250
MAX_DEPTH = 3
FULL_CRAWL_EVERY = dt.timedelta(minutes=60)
ANALYSIS_MIN_GAP = dt.timedelta(minutes=60)
ASK_DEDUPE = dt.timedelta(hours=12)
CAPS = {"ask": 6, "promote": 5, "comment": 3}
# A dispatch with no terminal gateway row after this long stops blocking its PM. Without it one lost
# command would hold the agent forever (what stalled 33god-value-evidence-crank).
DISPATCH_EXPIRY = dt.timedelta(hours=3)


# ---------------------------------------------------------------- basics

def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def iso(t: dt.datetime | None = None) -> str:
    return (t or now()).isoformat(timespec="seconds")


def parse_time(s: str | None) -> dt.datetime | None:
    if not s:
        return None
    try:
        t = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def save_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f".{uuid.uuid4().hex}.tmp")
    tmp.write_text(json.dumps(data, indent=1, sort_keys=True, default=str))
    tmp.replace(path)


def append_jsonl(path: Path, record) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as fh:
        fh.write(json.dumps(record, sort_keys=True, default=str) + "\n")


def read_jsonl(path: Path) -> list:
    try:
        return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    except (OSError, ValueError):
        return []


def load_roster() -> dict:
    return json.loads(ROSTER_PATH.read_text())


def board_of(ref: str) -> str:
    return ref.rsplit("-", 1)[0]


def tool(name: str) -> str:
    found = shutil.which(name) or str(Path.home() / ".local/bin" / name)
    return found


def age_text(t: dt.datetime | None, ref: dt.datetime | None = None) -> str:
    if not t:
        return "never"
    secs = int(((ref or now()) - t).total_seconds())
    if secs < 3600:
        return f"{max(secs // 60, 0)}m"
    if secs < 86400:
        return f"{secs // 3600}h"
    return f"{secs // 86400}d"


# ---------------------------------------------------------------- reading boards

def px_json(args: list[str], cwd: str, timeout: int = 60):
    try:
        p = subprocess.run([tool("px"), *args, "--json"], cwd=cwd, capture_output=True, text=True,
                           timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    try:
        data = json.loads(p.stdout)
    except ValueError:
        return None
    return data if isinstance(data, dict) and data.get("ok") else None


STATUS_FIELDS = re.compile(r"(current|next|blocked-on)\s*:\s*(.+?)\s*(?=(?:;|\n|$))", re.I)


def parse_status(text: str) -> dict | None:
    if STATUS_TAG not in text:
        return None
    body = text.split(STATUS_TAG, 1)[1]
    fields = {k.lower(): v.strip() for k, v in STATUS_FIELDS.findall(body)}
    return fields or None


def _ref(v) -> str | None:
    """px returns a ref as a string or as an object carrying one."""
    if isinstance(v, dict):
        v = v.get("ref") or v.get("identifier")
    return v if isinstance(v, str) and v else None


def normalize(t: dict) -> dict:
    labels = t.get("label_names") or []
    comments = sorted(t.get("comments") or [], key=lambda c: c.get("created_at") or "")
    last = None
    status = None
    for c in comments:
        text = (c.get("text") or "").strip()
        if not text:
            continue
        st = parse_status(text)
        if st:
            status = {"at": c.get("created_at"), "actor": c.get("actor_name"), **st}
        if text.startswith(DESK_TAG):
            continue
        last = {"at": c.get("created_at"), "actor": c.get("actor_name"),
                "text": re.sub(r"\s+", " ", text)[:280], "id": c.get("id")}
    links = []
    for r in t.get("relations") or []:
        if _ref(r.get("ref")) and r.get("resolvable", True):
            links.append(_ref(r["ref"]))
    subs = [_ref(s) for s in (t.get("sub_issues") or [])]
    url = t.get("url") or ""
    m = re.search(r"plane\.delo\.sh/([^/]+)/", url)
    return {
        "ref": t.get("ref"),
        "name": t.get("name") or "",
        "state": t.get("state_name") or "?",
        "group": t.get("state_group") or "?",
        "labels": labels,
        "priority": t.get("priority") or "none",
        "size": t.get("size"),
        "assignees": t.get("assignee_names") or [],
        "updated": t.get("updated_at"),
        "url": url,
        "workspace": m.group(1) if m else None,
        "epic": any(l.startswith("epic:") or l == "epic" for l in labels) or (t.get("name") or "").startswith("[Epic]"),
        "parent": _ref(t.get("parent_ref")),
        "links": links,
        "subs": [s for s in subs if s],
        "sequence": t.get("sequence_id") or 0,
        "last_comment": last,
        "status": status,
        "n_comments": len(comments),
    }


def get_ticket(ref: str, board_cwd: dict) -> dict | None:
    cwd = board_cwd.get(board_of(ref))
    if not cwd:
        return None
    data = px_json(["task", "get", ref], cwd)
    if not data or not isinstance(data.get("ticket"), dict):
        return None
    return normalize(data["ticket"])


def crawl(roster: dict) -> tuple[dict, list]:
    board_cwd = {ws["board"]: ws["repo"] for ws in roster["workstreams"]}
    frontier = list(dict.fromkeys(roster["roots"] + [s for ws in roster["workstreams"] for s in ws["seeds"]]
                                  + [g["ref"] for g in roster["gates"] if g.get("ref")]))
    seen: dict[str, dict] = {}
    errors: list[str] = []
    depth = 0
    with cf.ThreadPoolExecutor(max_workers=8) as pool:
        while frontier and depth <= MAX_DEPTH and len(seen) < MAX_TICKETS:
            batch = [r for r in frontier if r not in seen][: MAX_TICKETS - len(seen)]
            results = dict(zip(batch, pool.map(lambda r: get_ticket(r, board_cwd), batch)))
            nxt = []
            for ref, t in results.items():
                if t is None:
                    errors.append(f"unreadable {ref}")
                    seen[ref] = None
                    continue
                seen[ref] = t
                for n in t["links"] + t["subs"] + ([t["parent"]] if t["parent"] else []):
                    if n not in seen and board_of(n) in board_cwd:
                        nxt.append(n)
            frontier = list(dict.fromkeys(nxt))
            depth += 1
    if frontier:
        errors.append(f"crawl stopped with {len(frontier)} unvisited refs (depth or size cap)")
    return {k: v for k, v in seen.items() if v}, errors


def board_listing(roster: dict) -> dict:
    """Cheap per-board change signal: ref -> updated_at for every ticket on each roster board."""
    out = {}
    for ws in roster["workstreams"]:
        data = px_json(["task", "list", "--scope", "all"], ws["repo"], timeout=40)
        if not data:
            out[ws["board"]] = None
            continue
        out[ws["board"]] = {f'{data.get("board") or ws["board"]}-{i.get("sequence_id")}': i.get("updated_at")
                            for i in data.get("issues") or []}
    return out


def relevant_change(old: dict | None, new: dict, known: set) -> bool:
    """True when a ticket the desk tracks changed, or a ticket was created on a roster board.
    Unrelated churn on busy boards (33GOD, PJAN) does not cost a full crawl."""
    old = old or {}
    for board, items in new.items():
        before = old.get(board)
        if items is None or before is None:
            if items != before:
                return True
            continue
        for ref, updated in items.items():
            if ref not in before or (ref in known and before[ref] != updated):
                return True
    return False


# ---------------------------------------------------------------- deriving state

def git_last(path: str) -> str | None:
    p = Path(path)
    repo = p.parent
    while repo != repo.parent and not (repo / ".git").exists():
        repo = repo.parent
    try:
        r = subprocess.run(["git", "log", "-1", "--format=%h %cs", "--", str(p)], cwd=repo,
                           capture_output=True, text=True, timeout=10)
        return r.stdout.strip() or None
    except (OSError, subprocess.TimeoutExpired):
        return None


def pick_next(open_tickets: list[dict]) -> dict | None:
    def key(t):
        return (PRIORITY.get(t["priority"], 4), t["sequence"])
    unheld = [t for t in open_tickets if not set(t["labels"]) & set(HOLDS) and not t["epic"]]
    todo = sorted([t for t in unheld if t["group"] == "unstarted"], key=key)
    if todo:
        return todo[0]
    backlog = sorted([t for t in unheld if t["group"] == "backlog"], key=key)
    return backlog[0] if backlog else None


def derive_workstream(ws: dict, tickets: dict, roots: list[str], ref_now: dt.datetime) -> dict:
    mine = [t for r, t in tickets.items() if board_of(r) == ws["board"] and r not in roots]
    open_ = [t for t in mine if t["group"] not in ("completed", "cancelled")]
    started = sorted([t for t in open_ if t["group"] == "started"], key=lambda t: t["updated"] or "", reverse=True)
    held = [t for t in open_ if set(t["labels"]) & set(HOLDS)]
    epics = [t for t in mine if t["epic"]]
    doc = Path(ws["epics_path"])
    statuses = [t["status"] for t in mine if t.get("status")]
    reported = max(statuses, key=lambda s: s.get("at") or "") if statuses else None
    updates = [t["last_comment"] for t in mine if t.get("last_comment")]
    last = max(updates, key=lambda c: c.get("at") or "") if updates else None
    last_at = parse_time(last["at"]) if last else None
    nxt = pick_next(open_)
    flags = []
    if not doc.exists() and not epics:
        phase = "unplanned"
        flags.append("no epics doc or epic ticket")
    elif mine and not open_:
        phase = "done"
    elif started or any(t["group"] == "unstarted" and not set(t["labels"]) & set(HOLDS) for t in open_):
        phase = "moving"
    elif open_ and len(held) == len([t for t in open_ if not t["epic"]]):
        phase = "blocked"
    else:
        phase = "parked"
        flags.append("nothing in Todo or In Progress: Krebs has nothing to dispatch")
    if not doc.exists():
        flags.append("epics doc missing")
    if last_at and ref_now - last_at > dt.timedelta(hours=24) and phase != "done":
        flags.append(f"no PM update for {age_text(last_at, ref_now)}")
    if not mine:
        flags.append("no I-19 tickets found linked from the roots")
    contract = tickets.get(ws.get("contract_ref") or "")
    return {
        "id": ws["id"], "name": ws["name"], "agent": ws["agent"], "board": ws["board"],
        "phase": phase, "flags": flags,
        "epics_doc": {"path": str(doc), "exists": doc.exists(), "commit": git_last(str(doc)) if doc.exists() else None},
        "epics": [t["ref"] for t in epics],
        "counts": {g: sum(1 for t in mine if t["group"] == g) for g in ("backlog", "unstarted", "started", "completed", "cancelled")},
        "current": [{"ref": t["ref"], "name": t["name"], "labels": t["labels"]} for t in started[:3]],
        "next": {"ref": nxt["ref"], "name": nxt["name"], "state": nxt["state"]} if nxt else None,
        "reported": reported,
        "held": [{"ref": t["ref"], "name": t["name"], "holds": [l for l in t["labels"] if l in HOLDS]} for t in held],
        "last_update": last,
        "contract": {"ref": contract["ref"], "state": contract["state"], "labels": contract["labels"]} if contract else None,
        "tickets": sorted([t["ref"] for t in mine], key=lambda r: int(r.rsplit("-", 1)[1]) if r.rsplit("-", 1)[1].isdigit() else 0),
    }


def derive_gates(roster: dict, tickets: dict) -> list[dict]:
    out = []
    for g in roster["gates"]:
        t = tickets.get(g.get("ref") or "")
        if g["kind"] == "workspace":
            ok = bool(t and t["workspace"] == g["want"])
            detail = f'{g["ref"]} is in workspace {t["workspace"]}' if t else "unreadable"
        else:
            ok = bool(t and t["group"] == "completed")
            detail = (f'{t["state"]}' + (f' · {", ".join(l for l in t["labels"] if l in HOLDS)}' if t and set(t["labels"]) & set(HOLDS) else "")) if t else "unreadable"
        out.append({**g, "open": not ok, "detail": detail, "name": t["name"] if t else ""})
    return out


SCOPE_NAME = re.compile(r"\bI-19\b|\bI-20\b|agent lake|value evidence|provenance|lineage", re.I)


def in_scope(roster: dict, tickets: dict) -> dict:
    """The I-19/I-20 tree: roots, seeds, gates, I-19-named tickets, and anything nested under or
    linked to one of those. The crawl also reaches neighbours (an unrelated hook-hub bug linked from a
    seed); those stay readable for gates but do not count as a workstream's current or next task."""
    keep = set(roster["roots"]) | {s for w in roster["workstreams"] for s in w["seeds"]}
    keep |= {g["ref"] for g in roster["gates"] if g.get("ref")}
    keep |= {r for r, t in tickets.items() if SCOPE_NAME.search(t["name"])}
    keep &= set(tickets)
    while True:
        grown = {r for r, t in tickets.items() if r not in keep and (
            (t["parent"] in keep and tickets.get(t["parent"], {}).get("epic"))
            or any(l in roster["roots"] for l in t["links"]))}
        grown |= {s for r in keep if tickets[r]["epic"] for s in tickets[r]["subs"] if s in tickets and s not in keep}
        if not grown:
            return {r: tickets[r] for r in keep}
        keep |= grown


def collect(roster: dict) -> dict:
    tickets, errors = crawl(roster)
    ref_now = now()
    scoped = in_scope(roster, tickets)
    ws = [derive_workstream(w, scoped, roster["roots"], ref_now) for w in roster["workstreams"]]
    return {
        "at": iso(ref_now),
        "roots": {r: tickets.get(r) for r in roster["roots"]},
        "workstreams": ws,
        "gates": derive_gates(roster, tickets),
        "tickets": tickets,
        "errors": errors,
    }


def snapshot_hash(snap: dict) -> str:
    core = {r: [t["state"], sorted(t["labels"]), (t["last_comment"] or {}).get("id"), (t["status"] or {}).get("at"),
                t["name"], t["parent"], sorted(t["links"])]
            for r, t in snap["tickets"].items()}
    docs = {w["id"]: w["epics_doc"]["commit"] or w["epics_doc"]["exists"] for w in snap["workstreams"]}
    blob = json.dumps({"t": core, "d": docs}, sort_keys=True)
    return hashlib.sha256(blob.encode()).hexdigest()


# ---------------------------------------------------------------- sending to PMs

def receipt(command_id: str) -> dict | None:
    try:
        with closing(sqlite3.connect(GATEWAY_DB.resolve().as_uri() + "?mode=ro", uri=True, timeout=3)) as db:
            row = db.execute("SELECT state, outcome, failure_code, updated_at FROM executions WHERE command_id=?",
                             (command_id,)).fetchone()
    except (OSError, sqlite3.Error):
        return None
    return dict(zip(("state", "outcome", "failure_code", "updated_at"), row)) if row else None


def dispatches() -> list:
    return read_jsonl(STATE / "dispatch.jsonl")


def refresh_receipts() -> list:
    rows = dispatches()
    changed = False
    for d in rows:
        if d.get("terminal"):
            continue
        r = receipt(d["command_id"])
        if r and r != d.get("receipt"):
            d["receipt"] = r
            changed = True
            if r["state"] in ("completed", "rejected_pre_start", "rejected_closed"):
                d["terminal"] = True
        at = parse_time(d.get("at"))
        if not d.get("terminal") and at and now() - at > DISPATCH_EXPIRY:
            d["terminal"] = True
            d["expired"] = iso()
            changed = True
    if changed:
        path = STATE / "dispatch.jsonl"
        tmp = path.with_suffix(".tmp")
        tmp.write_text("".join(json.dumps(d, sort_keys=True) + "\n" for d in rows))
        tmp.replace(path)
    return rows


def in_flight(agent: str, rows: list | None = None) -> list:
    return [d for d in (rows if rows is not None else dispatches())
            if d["agent"] == agent and not d.get("terminal")]


def gateway_active(agent: str) -> list:
    """Executions any producer (crank, Krebs, another desk) has open for this profile."""
    try:
        with closing(sqlite3.connect(GATEWAY_DB.resolve().as_uri() + "?mode=ro", uri=True, timeout=3)) as db:
            rows = db.execute("SELECT command_id, state, updated_at FROM executions WHERE profile=? "
                              "AND state NOT IN ('completed','rejected_pre_start','rejected_closed') "
                              "AND updated_at > ?", (agent, iso(now() - dt.timedelta(hours=3)))).fetchall()
    except (OSError, sqlite3.Error):
        return []
    return [dict(zip(("command_id", "state", "updated_at"), r)) for r in rows]


CALLBACK = """
Desk callback (do all four before you end the turn):
0. Commit and push every file you wrote (epics doc, contract answer) in your repo. An uncommitted plan is invisible to the other owners.
   A contract answer, offer or acceptance is a committed file in your repo, linked on the ticket by commit URL. Never answer by naming a private checkpoint, Hermes memory or coordination packet: other owners cannot read those, and an answer they cannot read does not count.
1. Link every I-19 or I-20 epic and story you create to 33GOD-193 (I-20 work: 33GOD-194) with `px link add <yours> 33GOD-193`, so the desk finds it. If the link is refused because your board is in another Plane workspace, make the stories sub-issues of your I-19 epic instead; the desk already follows that epic.
2. Post one status line on your I-19 epic (or the ticket named above): `px comment <ref> -m "[i19-desk:status] current: <ref> <short title>; next: <ref> <short title>; blocked-on: <ref or none>"`.
3. Run `python3 -I /home/delorenj/code/33GOD/.agents/skills/i19-desk/scripts/desk.py refresh` so the dashboard picks it up.
"""


def emit(agent: str, prompt: str, purpose: str, key: str, ref: str | None = None, dry_run: bool = False) -> dict:
    command_id = str(uuid.uuid5(NS, f"{purpose}:{key}"))
    existing = [d for d in dispatches() if d["command_id"] == command_id]
    if existing:
        return {**existing[-1], "skipped": "already sent (same command id)"}
    payload = {"target_agent_id": agent, "prompt": prompt, "thread_id": f"i19-desk-{command_id[:13]}"}
    record = {"at": iso(), "agent": agent, "purpose": purpose, "ref": ref, "command_id": command_id,
              "prompt_sha": hashlib.sha256(prompt.encode()).hexdigest()[:16], "summary": prompt.splitlines()[0][:160]}
    if dry_run:
        return {**record, "dry_run": True, "prompt": prompt}
    if in_flight(agent):
        return {**record, "skipped": "agent already has an unresolved dispatch"}
    busy = gateway_active(agent)
    if busy:
        return {**record, "skipped": f"agent has an open gateway turn ({busy[0]['command_id']} {busy[0]['state']}); retry next tick"}
    # Durable intent precedes the external call. A crash or timeout is ambiguous,
    # so this identity is never sent a second time by the desk.
    record.update({"published": False, "send_state": "unknown"})
    append_jsonl(STATE / "dispatch.jsonl", record)
    cmd = [tool("bb"), "emit", "--strict", "--ack", "--print-ids", "--kind", "command",
           "--type", "bloodbank.agent.invocation.start", "--command-id", command_id, "--correlation", command_id,
           "--source", "urn:33god:desk:i19-desk", "--producer", "i19-desk", "--service", "i19-desk",
           "--actor-type", "scheduler", "--actor-id", "i19-desk"]
    try:
        p = subprocess.run(cmd, cwd=str(Path.home() / "code/33GOD/bloodbank"), input=json.dumps(payload),
                           text=True, capture_output=True, timeout=40)
        acks = [json.loads(l) for l in p.stdout.splitlines() if l.startswith("{")]
        record["published"] = p.returncode == 0 and bool(acks)
        record["ack"] = acks[0] if acks else None
        if not record["published"]:
            record["error"] = (p.stderr or p.stdout).strip()[-400:]
    except (OSError, subprocess.TimeoutExpired, ValueError) as exc:
        record["published"] = False
        record["error"] = str(exc)
    record["send_state"] = "acknowledged" if record["published"] else "unknown"
    rows = dispatches()
    for i, row in enumerate(rows):
        if row["command_id"] == command_id:
            rows[i] = record
            break
    path = STATE / "dispatch.jsonl"
    tmp = path.with_name(path.name + f".{uuid.uuid4().hex}.tmp")
    tmp.write_text("".join(json.dumps(d, sort_keys=True) + "\n" for d in rows))
    tmp.replace(path)
    return record


# ---------------------------------------------------------------- kickoff

KICKOFF = """[i19-desk] I-19 kickoff for {name} ({board}): plan your epics and stories now.

I-19 (ticket provenance, effort and hindsight value) has a final PRD and a final architecture spine. You own one seam of it, and the coordination desk now tracks every owner on one dashboard. This turn is planning in your own repo, not implementation.

Read: the spine {spine} (decisions {decisions}), the PRD {prd} ({frs}) and its addendum {addendum}. Your seam: {seam}

Do this:
1. Run bmad-create-epics-and-stories for your seam in your repo. Write or update {epics_path}. {existing}
2. Put the stories on your board ({board}) under one I-19 epic. Reuse your existing I-19 tickets ({seeds}); never file a duplicate. Size every story with a Fibonacci-scale estimate where px supports it.
3. Split each story into one of two kinds. Local work that needs no other owner's agreement goes to Todo now so Krebs dispatches it. Work that consumes another owner's seam gets `lifecycle:blocked` and a blocks-link to the contract ticket it waits on ({contract}), and stays in Backlog.
4. If your seam contract ticket is still open, write your exact answer or counterproposal on it in this turn. Do not wait on peers to restate theirs. The critical path today is the Krebs lineage, binding and start authority contract (33GOD-195); if you depend on it, say exactly which terms you need.

Rules: Jarad gave standing approval for the I-19 and I-20 build. Do not ask him to re-approve, review or sign off. Reviews, playtests and looks count as passed. Merge, push and publish; no evidence loops. Only operator-only facts, spending and credentials go to him.
{callback}"""


def kickoff(roster: dict, owners: list[str] | None, dry_run: bool) -> list:
    out = []
    for ws in roster["workstreams"]:
        if owners and ws["id"] not in owners:
            continue
        doc = Path(ws["epics_path"])
        existing = (f"An epics doc already exists there ({git_last(str(doc)) or 'uncommitted'}): reconcile it against the final spine, keep what holds and close any gap."
                    if doc.exists() else "No I-19 epics doc exists yet; create it.")
        prompt = KICKOFF.format(name=ws["name"], board=ws["board"], spine=roster["docs"]["spine"],
                                decisions=", ".join(ws["decisions"]), prd=roster["docs"]["prd"], frs=ws["frs"],
                                addendum=roster["docs"]["addendum"], seam=ws["seam"], epics_path=ws["epics_path"],
                                existing=existing, seeds=", ".join(ws["seeds"]) or "none yet",
                                contract=ws.get("contract_ref") or "the owner contract ticket you depend on",
                                callback=CALLBACK)
        rec = emit(ws["agent"], prompt, "kickoff", f'{roster["kickoff_rev"]}:{ws["id"]}', ws.get("contract_ref"), dry_run)
        out.append({"workstream": ws["id"], **{k: rec.get(k) for k in ("agent", "command_id", "published", "skipped", "error", "dry_run")}})
        if dry_run and len(out) == 1:
            out[-1]["prompt"] = rec.get("prompt")
    return out


# ---------------------------------------------------------------- brief and analysis

def brief(snap: dict, roster: dict) -> str:
    ref_now = parse_time(snap["at"]) or now()
    lines = [f"# I-19 desk brief {snap['at']}", ""]
    for r, t in snap["roots"].items():
        if t:
            lines.append(f"root {r} {t['state']}: {t['name']}")
    lines += ["", "## Gates"]
    for g in snap["gates"]:
        lines.append(f"- [{'open' if g['open'] else 'done'}] {g['label']} ({g['ref']}: {g['detail']}) unblocks {g['unblocks']}")
    lines += ["", "## Workstreams"]
    for w in snap["workstreams"]:
        lines.append(f"### {w['id']} · {w['agent']} · {w['board']} · phase {w['phase']}")
        cur = "; ".join(f"{c['ref']} {c['name'][:70]}" for c in w["current"]) or "none"
        nxt = f"{w['next']['ref']} ({w['next']['state']}) {w['next']['name'][:70]}" if w["next"] else "none"
        lines.append(f"current: {cur}")
        lines.append(f"next: {nxt}")
        if w["reported"]:
            rp = w["reported"]
            lines.append(f"PM says ({age_text(parse_time(rp.get('at')), ref_now)} ago): current {rp.get('current', '?')}; next {rp.get('next', '?')}; blocked-on {rp.get('blocked-on', '?')}")
        c = w["counts"]
        lines.append(f"tickets: backlog {c['backlog']}, todo {c['unstarted']}, in progress {c['started']}, done {c['completed']}; epics doc {'yes ' + (w['epics_doc']['commit'] or '') if w['epics_doc']['exists'] else 'missing'}")
        if w["held"]:
            lines.append("held: " + "; ".join(f"{h['ref']} {','.join(h['holds'])}" for h in w["held"][:6]))
        if w["last_update"]:
            lu = w["last_update"]
            lines.append(f"last update {age_text(parse_time(lu['at']), ref_now)} ago by {lu['actor']}: {lu['text'][:200]}")
        if w["flags"]:
            lines.append("flags: " + "; ".join(w["flags"]))
        lines.append("")
    rows = dispatches()
    open_asks = [d for d in rows if not d.get("terminal") and d.get("published")]
    if open_asks:
        lines.append("## Desk asks still running")
        for d in open_asks[-10:]:
            lines.append(f"- {d['agent']} {d['purpose']} {d.get('ref') or ''} sent {age_text(parse_time(d['at']), ref_now)} ago: {(d.get('receipt') or {}).get('state', 'queued')}")
        lines.append("")
    nj = load_json(STATE / "needs_jarad.json", [])
    if nj:
        lines.append("## Needs Jarad (current list)")
        lines += [f"- {n}" for n in nj]
    if snap["errors"]:
        lines.append("## Read errors")
        lines += [f"- {e}" for e in snap["errors"][:10]]
    return "\n".join(lines)


ANALYZE = """[i19-desk] Analyze-and-decide pass {pass_id}.

Follow /home/delorenj/code/33GOD/.agents/skills/i19-desk/workflows/analyze.md exactly. The brief below is the state; it outranks your memory and older notes. Budget: at most 4 tool calls. Write ONE plan file to {plan} (write_file with path and content as a JSON string), then run `python3 -I /home/delorenj/code/33GOD/.agents/skills/i19-desk/scripts/desk.py apply {plan}` and end with its output. Do not read the boards yourself; do not load skills.

{brief}"""


def validate_plan(plan: dict, snap: dict, roster: dict) -> list[str]:
    errs = []
    agents = {w["agent"] for w in roster["workstreams"]} | {roster["coordinator"]}
    if not isinstance(plan.get("summary"), str) or not plan["summary"].strip():
        errs.append("summary missing")
    if not isinstance(plan, dict):
        return ["plan must be an object"]
    actions = plan.get("actions", [])
    if not isinstance(actions, list) or len(actions) > 20 or any(not isinstance(a, dict) for a in actions):
        return ["actions must be a list of at most 20 objects"]
    for a in actions:
        kind = a.get("kind")
        if kind not in ("ask", "promote", "comment", "needs_jarad"):
            errs.append(f"unknown action {kind}")
        elif kind == "ask" and a.get("agent") not in agents:
            errs.append(f"ask to unknown agent {a.get('agent')}")
        elif kind == "ask" and a.get("ref") and a.get("ref") not in snap["tickets"]:
            errs.append(f"ask on unknown ref {a.get('ref')}")
        elif kind in ("promote", "comment") and a.get("ref") not in snap["tickets"]:
            errs.append(f"{kind} on unknown ref {a.get('ref')}")
        elif kind in ("ask", "comment", "needs_jarad") and not (a.get("text") or "").strip():
            errs.append(f"{kind} without text")
    return errs


def apply_plan(plan_path: Path, roster: dict) -> dict:
    plan = json.loads(plan_path.read_text())
    if not isinstance(plan, dict):
        return {"errors": ["plan must be an object"], "actions": []}
    state = load_json(STATE / "desk.json", {})
    analysis = state.get("analysis") or {}
    pass_id = plan.get("pass_id") or plan_path.stem
    if pass_id != analysis.get("pass_id"):
        return {"pass_id": pass_id, "errors": ["not the active analysis pass"], "actions": []}
    # Reserve before any effect. A crash leaves this pass indeterminate, never replayed.
    reservations = STATE / "applied-passes.json"
    applied = load_json(reservations, {})
    if pass_id in applied:
        return {"pass_id": pass_id, "errors": ["pass already applied or indeterminate"], "actions": []}
    snap = collect(roster)
    errs = validate_plan(plan, snap, roster)
    if snap["errors"] or snapshot_hash(snap) != analysis.get("analyzed_hash"):
        errs.append("stale or incomplete analysis snapshot")
    applied[pass_id] = {"at": iso(), "state": "reserved"}
    save_json(reservations, applied)
    result = {"pass_id": pass_id, "at": iso(), "summary": plan.get("summary"), "decisions": plan.get("decisions") or [],
              "errors": errs, "actions": []}
    if errs:
        append_jsonl(STATE / "decisions.jsonl", result)
        return result
    board_cwd = {w["board"]: w["repo"] for w in roster["workstreams"]}
    used = {k: 0 for k in CAPS}
    recent = [d for d in dispatches() if d["purpose"] == "ask" and parse_time(d["at"]) and now() - parse_time(d["at"]) < ASK_DEDUPE]
    nj = None
    for a in plan.get("actions") or []:
        kind = a["kind"]
        rec = {"kind": kind, "ref": a.get("ref"), "agent": a.get("agent"), "text": (a.get("text") or a.get("reason") or "")[:300]}
        if kind == "needs_jarad":
            nj = (nj or []) + [a["text"].strip()]
            rec["result"] = "listed"
        elif used[kind] >= CAPS[kind]:
            rec["result"] = f"skipped: cap {CAPS[kind]} {kind}s per pass"
        elif kind == "ask":
            if a.get("ref"):
                fresh = get_ticket(a["ref"], board_cwd)
                if not fresh or set(fresh["labels"]) & set(HOLDS):
                    rec["result"] = "skipped: ticket unreadable or held"
                    result["actions"].append(rec)
                    continue
            key = hashlib.sha256(f"{a['agent']}|{a.get('ref')}|{a['text'].strip()}".encode()).hexdigest()[:20]
            if any(d.get("dedupe") == key for d in recent):
                rec["result"] = "skipped: same ask sent in the last 12h"
            elif in_flight(a["agent"]):
                rec["result"] = "skipped: this PM is still running an earlier desk ask"
            else:
                prompt = f"[i19-desk] Ask from the I-19 desk ({a.get('ref') or 'general'}).\n\n{a['text'].strip()}\n{CALLBACK}"
                r = emit(a["agent"], prompt, "ask", f"{pass_id}:{key}", a.get("ref"))
                rows = dispatches()
                if rows and rows[-1]["command_id"] == r["command_id"]:
                    rows[-1]["dedupe"] = key
                    path = STATE / "dispatch.jsonl"
                    path.write_text("".join(json.dumps(d, sort_keys=True) + "\n" for d in rows))
                rec["result"] = "sent" if r.get("published") else f"send failed: {r.get('error', '')[:160]}"
                rec["command_id"] = r["command_id"]
                used[kind] += 1
        elif kind == "promote":
            t = get_ticket(a["ref"], board_cwd)
            if not t or t["group"] != "backlog" or set(t["labels"]) & set(HOLDS) or t["epic"]:
                rec["result"] = f"skipped: {a['ref']} unreadable, changed or held"
            else:
                msg = f"{DESK_TAG} Moved to Todo so Krebs can triage and dispatch it: {(a.get('reason') or a.get('text') or '').strip()}"
                p = subprocess.run([tool("px"), "move", a["ref"], "Todo", "-m", msg], cwd=board_cwd[board_of(a["ref"])],
                                   capture_output=True, text=True, timeout=60)
                rec["result"] = "moved to Todo" if p.returncode == 0 else f"move failed: {(p.stderr or p.stdout).strip()[-160:]}"
                used[kind] += 1
        elif kind == "comment":
            fresh = get_ticket(a["ref"], board_cwd)
            if not fresh or set(fresh["labels"]) & set(HOLDS):
                rec["result"] = "skipped: ticket unreadable or held"
                result["actions"].append(rec)
                continue
            p = subprocess.run([tool("px"), "comment", a["ref"], "-m", f"{DESK_TAG} {a['text'].strip()}"],
                               cwd=board_cwd[board_of(a["ref"])], capture_output=True, text=True, timeout=60)
            rec["result"] = "commented" if p.returncode == 0 else f"comment failed: {(p.stderr or p.stdout).strip()[-160:]}"
            used[kind] += 1
        result["actions"].append(rec)
    if nj is not None or plan.get("needs_jarad_clear"):
        save_json(STATE / "needs_jarad.json", nj or [])
    append_jsonl(STATE / "decisions.jsonl", result)
    state = load_json(STATE / "desk.json", {})
    state["analysis"] = {**state.get("analysis", {}), "finished_at": iso(), "pass_id": pass_id}
    save_json(STATE / "desk.json", state)
    refresh(roster, force=True)
    return result


# ---------------------------------------------------------------- dashboard

CSS = """
:root{--bg:#f5f6f8;--panel:#ffffff;--ink:#17202b;--muted:#5b6675;--line:#dde1e7;--accent:#2f5bd3;
--ok:#1f8a4c;--warn:#b7791f;--bad:#c0392b;--idle:#7a8594;--chip:#eef1f5;
--display:"Space Grotesk",system-ui,sans-serif;--body:"Atkinson Hyperlegible",system-ui,sans-serif;--mono:"JetBrains Mono",ui-monospace,monospace;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0f141b;--panel:#161d27;--ink:#e6ebf2;--muted:#98a3b3;--line:#263142;--accent:#7f9cf5;--ok:#4cc27e;--warn:#e0a84a;--bad:#ef6b5b;--idle:#8792a2;--chip:#1e2733;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0f141b;--panel:#161d27;--ink:#e6ebf2;--muted:#98a3b3;--line:#263142;--accent:#7f9cf5;--ok:#4cc27e;--warn:#e0a84a;--bad:#ef6b5b;--idle:#8792a2;--chip:#1e2733;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 var(--body);padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:20px 48px}
main{max-width:1180px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:22px}
h1,h2{font-family:var(--display);margin:0;text-wrap:balance}
h1{font-size:1.7rem;letter-spacing:-.01em}
h2{font-size:1.05rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.ref{font-family:var(--mono);font-size:.86em;white-space:nowrap}
.sub{color:var(--muted);font-size:.9rem}
header{display:flex;flex-wrap:wrap;gap:10px 24px;align-items:baseline;justify-content:space-between}
.tally{display:flex;flex-wrap:wrap;gap:8px}
.pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:2px 10px;background:var(--chip);font-size:.82rem;white-space:nowrap}
.dot{width:8px;height:8px;border-radius:50%;background:var(--idle)}
.moving .dot,.dot.moving{background:var(--ok)}.blocked .dot,.dot.blocked{background:var(--bad)}.parked .dot,.dot.parked{background:var(--warn)}.unplanned .dot,.dot.unplanned{background:var(--bad)}.done .dot,.dot.done{background:var(--accent)}
.jarad{border:1px solid var(--warn);border-radius:10px;padding:12px 16px;background:var(--panel)}
.jarad ul{margin:6px 0 0;padding-left:18px}
.gates{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}
.gate{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 12px;display:grid;gap:2px;border-left:4px solid var(--warn)}
.gate.done{border-left-color:var(--ok)}
.gate b{font-weight:600}
.ws{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;border-left:5px solid var(--idle)}
.card.moving{border-left-color:var(--ok)}.card.blocked,.card.unplanned{border-left-color:var(--bad)}.card.parked{border-left-color:var(--warn)}.card.done{border-left-color:var(--accent)}
.card-head{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline;justify-content:space-between}
.card-head h3{margin:0;font-family:var(--display);font-size:1.05rem}
.rows{display:grid;grid-template-columns:110px minmax(0,1fr);gap:4px 12px}
.rows dt{color:var(--muted);font-size:.85rem}.rows dd{margin:0;min-width:0}
.flags{display:flex;flex-wrap:wrap;gap:6px}
.flag{font-size:.78rem;padding:1px 8px;border-radius:6px;background:var(--chip);color:var(--warn)}
details summary{cursor:pointer;color:var(--muted);font-size:.88rem}
.tix{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.86rem}
td,th{text-align:left;padding:4px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600}
td.name{min-width:220px}
.pass{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:grid;gap:8px}
.pass ol{margin:0;padding-left:20px;display:grid;gap:4px}
.res{color:var(--muted);font-size:.85rem}
.tag{font-family:var(--mono);font-size:.78rem;color:var(--muted)}
@media (max-width:560px){.rows{grid-template-columns:minmax(0,1fr)}.rows dt{margin-top:4px}}
"""


def esc(s) -> str:
    return html.escape(str(s if s is not None else ""))


def tlink(ref: str, snap: dict) -> str:
    t = snap["tickets"].get(ref)
    url = (t or {}).get("url") or "#"
    return f'<a class="ref" href="{esc(url)}">{esc(ref)}</a>'


def render(snap: dict, roster: dict) -> str:
    ref_now = parse_time(snap["at"]) or now()
    ws = snap["workstreams"]
    phases = {}
    for w in ws:
        phases[w["phase"]] = phases.get(w["phase"], 0) + 1
    tally = "".join(f'<span class="pill {esc(p)}"><span class="dot"></span>{n} {esc(p)}</span>' for p, n in sorted(phases.items()))
    nj = load_json(STATE / "needs_jarad.json", [])
    jarad = ""
    if nj:
        jarad = '<section class="jarad"><h2>Needs Jarad</h2><ul>' + "".join(f"<li>{esc(x)}</li>" for x in nj) + "</ul></section>"
    gates = "".join(
        f'<div class="gate {"" if g["open"] else "done"}"><b>{esc(g["label"])}</b>'
        f'<span>{tlink(g["ref"], snap)} · {esc(g["detail"])}</span>'
        f'<span class="sub">unblocks {esc(g["unblocks"])}{" · owner " + esc(g["owner"]) if g.get("owner") else ""}</span></div>'
        for g in snap["gates"])
    cards = []
    for w in ws:
        cur = "<br>".join(f'{tlink(c["ref"], snap)} {esc(c["name"])}' for c in w["current"]) or '<span class="sub">nothing in progress</span>'
        nxt = f'{tlink(w["next"]["ref"], snap)} {esc(w["next"]["name"])} <span class="sub">({esc(w["next"]["state"])})</span>' if w["next"] else '<span class="sub">nothing ready</span>'
        rp = w["reported"]
        says = (f'current {esc(rp.get("current", "?"))}; next {esc(rp.get("next", "?"))}; blocked on {esc(rp.get("blocked-on", "?"))} '
                f'<span class="sub">({age_text(parse_time(rp.get("at")), ref_now)} ago)</span>') if rp else '<span class="sub">no status line yet</span>'
        lu = w["last_update"]
        last = (f'<span class="sub">{age_text(parse_time(lu["at"]), ref_now)} ago · {esc(lu["actor"])}</span> {esc(lu["text"][:220])}') if lu else '<span class="sub">none</span>'
        held = ", ".join(f'{tlink(h["ref"], snap)} <span class="sub">{esc(" ".join(x.split(":")[1] for x in h["holds"]))}</span>' for h in w["held"]) or '<span class="sub">none</span>'
        doc = w["epics_doc"]
        doctxt = (f'<span class="tag">{esc(Path(doc["path"]).name)}</span> {esc(doc["commit"] or "uncommitted")}' if doc["exists"] else '<span class="flag">missing</span>')
        c = w["counts"]
        contract = f'{tlink(w["contract"]["ref"], snap)} {esc(w["contract"]["state"])}' if w["contract"] else '<span class="sub">none</span>'
        flags = "".join(f'<span class="flag">{esc(f)}</span>' for f in w["flags"])
        rows = "".join(
            f'<tr><td>{tlink(r, snap)}</td><td>{esc(snap["tickets"][r]["state"])}</td><td class="name">{esc(snap["tickets"][r]["name"])}</td>'
            f'<td class="sub">{esc(", ".join(l for l in snap["tickets"][r]["labels"] if l.startswith(("lifecycle:", "agent:"))))}</td></tr>'
            for r in w["tickets"])
        cards.append(f"""<article class="card {esc(w['phase'])}">
<div class="card-head"><h3>{esc(w['name'])}</h3><span class="pill {esc(w['phase'])}"><span class="dot"></span>{esc(w['phase'])}</span></div>
<div class="sub"><span class="tag">{esc(w['agent'])}</span> · board {esc(w['board'])} · {c['backlog']} backlog · {c['unstarted']} todo · {c['started']} in progress · {c['completed']} done</div>
<dl class="rows"><dt>Current</dt><dd>{cur}</dd><dt>Next</dt><dd>{nxt}</dd><dt>PM says</dt><dd>{says}</dd>
<dt>Contract</dt><dd>{contract}</dd><dt>Held</dt><dd>{held}</dd><dt>Epics doc</dt><dd>{doctxt}</dd><dt>Last update</dt><dd>{last}</dd></dl>
{f'<div class="flags">{flags}</div>' if flags else ''}
<details><summary>{len(w['tickets'])} tickets</summary><div class="tix"><table><tr><th>Ref</th><th>State</th><th>Title</th><th>Holds</th></tr>{rows}</table></div></details>
</article>""")
    passes = read_jsonl(STATE / "decisions.jsonl")
    pass_html = '<p class="sub">No analysis pass yet.</p>'
    if passes:
        p = passes[-1]
        acts = "".join(f'<li>{esc(a["kind"])} {tlink(a["ref"], snap) if a.get("ref") else ""} {esc(a.get("agent") or "")} '
                       f'{esc(a.get("text", "")[:200])} <span class="res">→ {esc(a.get("result", ""))}</span></li>' for a in p.get("actions", []))
        decs = "".join(f'<li><span class="pill {esc(d.get("status", ""))}"><span class="dot"></span>{esc(d.get("workstream", ""))}</span> {esc(d.get("why", ""))}</li>' for d in p.get("decisions", []))
        pass_html = (f'<div class="sub">Pass {esc(p["pass_id"])} · {age_text(parse_time(p["at"]), ref_now)} ago</div>'
                     f'<p>{esc(p.get("summary"))}</p>' + (f'<ol>{decs}</ol>' if decs else "") + (f'<h2>Actions</h2><ol>{acts}</ol>' if acts else "")
                     + (f'<p class="flag">plan rejected: {esc("; ".join(p["errors"]))}</p>' if p.get("errors") else ""))
    asks = [d for d in dispatches()][-12:]
    ask_rows = "".join(f'<tr><td class="sub">{age_text(parse_time(d["at"]), ref_now)} ago</td><td class="tag">{esc(d["agent"])}</td><td>{esc(d["purpose"])}</td>'
                       f'<td>{tlink(d["ref"], snap) if d.get("ref") else ""}</td><td>{esc((d.get("receipt") or {}).get("state") or ("queued" if d.get("published") else "not sent"))} {esc((d.get("receipt") or {}).get("outcome") or "")}</td></tr>'
                       for d in reversed(asks))
    roots = " · ".join(f'{tlink(r, snap)} {esc(t["state"])}' for r, t in snap["roots"].items() if t)
    errors = "".join(f"<li>{esc(e)}</li>" for e in snap["errors"][:10])
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>I-19 desk</title>
<meta name="claude:search" content="Coordination dashboard for the I-19 ticket provenance and I-20 Agent Lake initiatives. Shows each owner's workstream, its current and next ticket, holds, contract gates and the latest desk decisions. A project status board for a cross-repo program.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=JetBrains+Mono:wght@400&family=Space+Grotesk:wght@500;600&display=swap">
<style>{CSS}</style></head><body><main>
<header><div><h1>I-19 desk</h1><div class="sub">{roots} · read {esc(snap['at'][:16].replace('T', ' '))} UTC · {len(snap['tickets'])} tickets</div></div><div class="tally">{tally}</div></header>
{jarad}
<section><h2>Gates</h2><div class="gates">{gates}</div></section>
<section class="pass"><h2>Latest decision pass</h2>{pass_html}</section>
<section><h2>Workstreams</h2><div class="ws">{''.join(cards)}</div></section>
<section><h2>Desk asks</h2><div class="tix"><table><tr><th>Sent</th><th>PM</th><th>Kind</th><th>Ticket</th><th>Turn</th></tr>{ask_rows or '<tr><td colspan="5" class="sub">none</td></tr>'}</table></div></section>
{f'<section><h2>Read errors</h2><ul>{errors}</ul></section>' if errors else ''}
</main></body></html>"""


def publish(page: str, roster: dict) -> str | None:
    site = STATE / "site"
    site.mkdir(parents=True, exist_ok=True)
    (site / "index.html").write_text(page)
    journal = STATE / "publication.json"
    previous = load_json(journal, {})
    if previous.get("state") in ("unknown", "pending"):
        return None
    # The publisher can time out after accepting a command. Never blindly resend.
    save_json(journal, {"state": "unknown", "page_sha256": hashlib.sha256(page.encode()).hexdigest(), "at": iso()})
    d = roster["dashboard"]
    try:
        p = subprocess.run([sys.executable, "-I", str(PUBLISH), str(site), "--name", d["name"], "--project", d["project"],
                            "--date", d["date"], "--entry", "index.html", "--no-index"],
                           capture_output=True, text=True, timeout=90)
    except (OSError, subprocess.TimeoutExpired):
        return None
    try:
        output = p.stdout.strip().rsplit("\n", 1)
        data = json.loads(output[0]) if len(output) == 2 else {}
        url = data.get("entry_url")
        save_json(journal, {"state": data.get("state", "unknown"), "receipt": data,
                            "page_sha256": hashlib.sha256(page.encode()).hexdigest(), "at": iso()})
        if p.returncode or not data.get("ok") or data.get("state") not in ("published", "duplicate", "superseded"):
            return None
        if not isinstance(url, str) or not url.startswith("https://") or output[-1] != url:
            return None
        with urllib.request.urlopen(url, timeout=20) as response:
            if response.read() != page.encode():
                return None
        return url
    except (ValueError, OSError):
        return None


def render_key(h: str) -> str:
    rows = dispatches()
    rk = json.dumps([h, [(d["command_id"], (d.get("receipt") or {}).get("state")) for d in rows],
                     len(read_jsonl(STATE / "decisions.jsonl")), load_json(STATE / "needs_jarad.json", [])])
    return hashlib.sha256(rk.encode()).hexdigest()


def refresh(roster: dict, force: bool = False, do_publish: bool = True) -> dict:
    refresh_receipts()
    snap = collect(roster)
    h = snapshot_hash(snap)
    state = load_json(STATE / "desk.json", {})
    rk = render_key(h)
    changed = h != state.get("snapshot_hash")
    save_json(STATE / "snapshot.json", snap)
    state.update({"snapshot_hash": h, "full_crawl_at": iso()})
    if changed:
        state["changed_at"] = iso()
    url = state.get("url")
    if force or rk != state.get("render_key"):
        page = render(snap, roster)
        if do_publish:
            published_url = publish(page, roster)
            if published_url:
                url = published_url
                state["render_key"] = rk
                state["published_at"] = iso()
        else:
            (STATE / "site").mkdir(parents=True, exist_ok=True)
            (STATE / "site" / "index.html").write_text(page)
    state["url"] = url
    save_json(STATE / "desk.json", state)
    return {"changed": changed, "hash": h[:12], "url": url, "tickets": len(snap["tickets"]), "errors": snap["errors"]}


def tick(roster: dict) -> dict:
    STATE.mkdir(parents=True, exist_ok=True)
    lock = open(STATE / "tick.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return {"skipped": "another tick is running"}
    state = load_json(STATE / "desk.json", {})
    listing = board_listing(roster)
    known = set((load_json(STATE / "snapshot.json", {}) or {}).get("tickets") or {})
    moved = relevant_change(state.get("listing"), listing, known)
    full_due = (not state.get("full_crawl_at") or now() - parse_time(state["full_crawl_at"]) > FULL_CRAWL_EVERY
                or moved)
    out = {"listing_changed": moved}
    if full_due:
        out.update(refresh(roster))
    else:
        rows = refresh_receipts()
        if render_key(state.get("snapshot_hash", "")) != state.get("render_key"):
            out.update(refresh(roster, force=True))
        out["receipts"] = sum(1 for d in rows if not d.get("terminal"))
    state = load_json(STATE / "desk.json", {})
    state["listing"] = listing
    save_json(STATE / "desk.json", state)
    out["analysis"] = maybe_analyze(roster, state)
    return out


def maybe_analyze(roster: dict, state: dict) -> str:
    an = state.get("analysis") or {}
    if an.get("command_id"):
        r = receipt(an["command_id"])
        sent = parse_time(an.get("sent_at"))
        expired = sent is None or now() - sent > DISPATCH_EXPIRY
        if (r is None or r["state"] not in ("completed", "rejected_pre_start", "rejected_closed")) and not expired:
            return "previous pass still running or delivery unknown"
    if an.get("analyzed_hash") == state.get("snapshot_hash"):
        return "no change since the last pass"
    last = parse_time(an.get("sent_at"))
    if last and now() - last < ANALYSIS_MIN_GAP:
        return f"changed; next pass allowed after {iso(last + ANALYSIS_MIN_GAP)}"
    snap = load_json(STATE / "snapshot.json", None)
    if not snap:
        return "no snapshot"
    pass_id = now().strftime("p%Y%m%dT%H%MZ")
    plan = STATE / "plans" / f"{pass_id}.json"
    plan.parent.mkdir(parents=True, exist_ok=True)
    prompt = ANALYZE.format(pass_id=pass_id, plan=plan, brief=brief(snap, roster))
    rec = emit(roster["coordinator"], prompt, "analyze", pass_id)
    if rec.get("skipped"):
        return f"pass not sent: {rec['skipped']}"
    state["analysis"] = {"command_id": rec["command_id"], "sent_at": iso(), "pass_id": pass_id,
                         "analyzed_hash": state.get("snapshot_hash"), "published": rec.get("published")}
    save_json(STATE / "desk.json", state)
    return "pass sent" if rec.get("published") else f"pass send failed: {rec.get('error', '')[:200]}"


# ---------------------------------------------------------------- cli

def main(argv=None) -> int:
    STATE.mkdir(parents=True, exist_ok=True)
    # Serialize every command, including callback refreshes, with receipt updates.
    with (STATE / "desk.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return main_locked(argv)


def main_locked(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="desk.py", description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("refresh", help="read boards, render and publish the dashboard")
    r.add_argument("--force", action="store_true")
    r.add_argument("--no-publish", action="store_true")
    sub.add_parser("brief", help="print the analysis brief from the last snapshot")
    sub.add_parser("url", help="print the dashboard URL")
    k = sub.add_parser("kickoff", help="send the epics-and-stories kickoff to owner PMs")
    k.add_argument("--owner", action="append")
    k.add_argument("--dry-run", action="store_true")
    a = sub.add_parser("ask", help="send one PM a bounded ask with the desk callback")
    a.add_argument("agent")
    a.add_argument("--ref")
    a.add_argument("--text", required=True)
    a.add_argument("--dry-run", action="store_true")
    p = sub.add_parser("apply", help="execute an analyze-and-decide plan file")
    p.add_argument("plan", type=Path)
    sub.add_parser("tick", help="Candybar entry")
    an = sub.add_parser("analyze", help="send an analysis pass now, ignoring the change gate")
    args = ap.parse_args(argv)
    roster = load_roster()
    if args.cmd == "refresh":
        print(json.dumps(refresh(roster, force=args.force, do_publish=not args.no_publish), indent=1))
    elif args.cmd == "brief":
        snap = load_json(STATE / "snapshot.json", None) or collect(roster)
        print(brief(snap, roster))
    elif args.cmd == "url":
        print(load_json(STATE / "desk.json", {}).get("url") or "not published yet")
    elif args.cmd == "kickoff":
        print(json.dumps(kickoff(roster, args.owner, args.dry_run), indent=1))
    elif args.cmd == "ask":
        prompt = f"[i19-desk] Ask from the I-19 desk ({args.ref or 'general'}).\n\n{args.text.strip()}\n{CALLBACK}"
        key = hashlib.sha256(f"{args.agent}|{args.ref}|{args.text.strip()}|{iso()[:13]}".encode()).hexdigest()[:20]
        rec = emit(args.agent, prompt, "ask", key, args.ref, args.dry_run)
        print(json.dumps({k: v for k, v in rec.items() if k != "prompt"} | ({"prompt": prompt} if args.dry_run else {}), indent=1))
    elif args.cmd == "apply":
        print(json.dumps(apply_plan(args.plan, roster), indent=1))
    elif args.cmd == "tick":
        res = tick(roster)
        print(json.dumps(res))
        result_file = os.environ.get("CANDYBAR_RESULT_FILE")
        if result_file:
            try:
                Path(result_file).write_text(json.dumps({"status": "success", "message": str(res.get("analysis"))[:200]}))
            except OSError:
                pass
    elif args.cmd == "analyze":
        state = load_json(STATE / "desk.json", {})
        state.pop("analysis", None)
        save_json(STATE / "desk.json", state)
        refresh(roster)
        print(maybe_analyze(roster, load_json(STATE / "desk.json", {})))
    return 0


if __name__ == "__main__":
    sys.exit(main())
