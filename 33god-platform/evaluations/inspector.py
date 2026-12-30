#!/usr/bin/env python3
"""Private evaluation inspector: exact model input, source text and operator judgments over a Unix socket.

Only this user can open the socket (directory 0700, socket 0600), so it needs no credential of its own. Whoever relays it
to a browser must authenticate the operator first. Evaluator ledgers are opened read-only. Judgments live in this
service's own file and are published as metadata: the words of a rationale never leave it.
"""
from __future__ import annotations

import asyncio
from contextlib import closing
import hashlib
from http.server import BaseHTTPRequestHandler
import json
import os
from pathlib import Path
import re
import socketserver
import sqlite3
import sys
import threading
import tomllib
from typing import Any, Callable
from urllib.parse import quote
import uuid

sys.path.insert(1, str(Path(__file__).resolve().parent))
from journal import canonical, digest, utcnow, validate  # noqa: E402

ASSESSMENT = "bloodbank.evaluation.assessment.recorded"
SERVICE = "evaluation-journal"
TEXT_FIELDS = ("prompt_text", "reply_text", "outcome", "working_directory", "git_branch")
MAX_BODY = 32 * 1024
STATE = Path.home() / ".local/state/33god/evaluations/assessments.db"


class Refused(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(code)
        self.status, self.code = status, code


def is_uuid(value: Any) -> bool:
    try:
        return isinstance(value, str) and str(uuid.UUID(value)) == value
    except ValueError:
        return False


def load_evaluators(path: Path) -> dict[str, dict[str, Any]]:
    found = {}
    for item in tomllib.loads(path.read_text())["evaluator"]:
        found[item["id"]] = {**item, "ledger": Path(item["ledger"]).expanduser(), "buckets": (path.parent / item["buckets"]).resolve(),
                             "source": item.get("source", [])}
    return found


async def publish_to_bus(items: list[tuple[str, bytes]], sent: Callable[[str], None]) -> None:
    import nats
    connection = await nats.connect(os.environ.get("NATS_URL", "nats://127.0.0.1:4222"), connect_timeout=2, allow_reconnect=False)
    try:
        js = connection.jetstream(timeout=3)
        for event_id, body in items:
            envelope = json.loads(body)
            ack = await js.publish(envelope["subject"], body, headers={"Nats-Msg-Id": event_id})
            if ack.stream != os.environ.get("BLOODBANK_STREAM", "BLOODBANK_EVENTS"):
                raise RuntimeError("unexpected output stream")
            sent(event_id)
    finally:
        await connection.close()


class Inspector:
    def __init__(self, evaluators: dict[str, dict[str, Any]], state: Path = STATE,
                 publisher: Callable[[list, Callable[[str], None]], Any] = publish_to_bus, retry: float = 2):
        self.evaluators, self.state, self.publisher, self.retry = evaluators, state, publisher, retry
        self.lock, self.retrying = threading.Lock(), False
        state.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.close(os.open(state, os.O_CREAT | os.O_RDWR, 0o600))
        with closing(sqlite3.connect(state)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS assessments (id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, "
                       "request_sha TEXT NOT NULL, rationale TEXT, envelope BLOB NOT NULL, published INTEGER NOT NULL DEFAULT 0)")
            db.execute("CREATE INDEX IF NOT EXISTS assessments_evaluation ON assessments(evaluation_id)")

    def _ledger(self, evaluator: dict[str, Any]) -> sqlite3.Connection:
        return sqlite3.connect(f"file:{quote(str(evaluator['ledger']))}?mode=ro", uri=True, timeout=5)

    def _meta(self, evaluator: dict[str, Any]) -> dict[str, str]:
        try:
            with closing(self._ledger(evaluator)) as db:
                return dict(db.execute("SELECT key,value FROM ej_meta"))
        except sqlite3.Error:
            return {}

    def health(self) -> dict[str, Any]:
        rows = [{"id": key, "ready": bool(meta := self._meta(item)), "activated_at": meta.get("activated_at")}
                for key, item in self.evaluators.items()]
        return {"status": "ok" if all(row["ready"] for row in rows) else "degraded", "evaluators": rows}

    def configured(self) -> dict[str, Any]:
        found = []
        for key, item in self.evaluators.items():
            meta, buckets = self._meta(item), []
            for path in sorted(item["buckets"].glob("*.toml")):
                try:
                    bucket = tomllib.loads(path.read_text())
                    buckets.append({name: bucket[name] for name in ("id", "version", "enabled", "threshold", "description")}
                                   | {"sha256": digest(bucket)})
                except (OSError, ValueError, KeyError):
                    buckets.append({"id": path.stem, "version": None, "enabled": False, "threshold": None, "sha256": None,
                                    "description": "This definition cannot be read. The evaluator stops until it is fixed."})
            found.append({"id": key, "version": meta.get("version"), "activated_at": meta.get("activated_at"),
                          "trigger_event_types": item["trigger_event_types"], "buckets": buckets, "sources": item["source"]})
        return {"evaluators": found}

    def _open(self, evaluation_id: str) -> tuple[sqlite3.Connection, list[tuple[int, dict[str, Any], int]]]:
        unavailable = False
        for item in self.evaluators.values():
            try:
                db = self._ledger(item)
            except sqlite3.Error:
                unavailable = True
                continue
            try:
                rows = db.execute("SELECT revision,envelope,published FROM ej_revisions WHERE evaluation_id=? ORDER BY revision DESC",
                                  (evaluation_id,)).fetchall()
            except sqlite3.Error:
                db.close()
                unavailable = True
                continue
            if rows:
                return db, [(revision, json.loads(body), published) for revision, body, published in rows]
            db.close()
        raise Refused(503, "ledger_unavailable") if unavailable else Refused(404, "evaluation_not_found")

    def show(self, evaluation_id: str) -> dict[str, Any]:
        db, revisions = self._open(evaluation_id)
        with closing(db):
            run = revisions[0][1]["data"]
            inputs = db.execute(
                "SELECT a.chunk_index,a.body_sha,a.bucket_ids,b.body FROM ej_attempts a JOIN ej_blobs b ON b.sha=a.body_sha "
                "WHERE a.evaluation_id=? GROUP BY a.body_sha ORDER BY min(a.sequence)", (evaluation_id,)).fetchall()
            definitions = {}
            if run["taxonomy"]:
                definitions = json.loads(db.execute("SELECT body FROM ej_blobs WHERE sha=?", (run["taxonomy"]["sha256"],)).fetchone()[0])
            sources = self._sources(db, run)
        return {
            "evaluation_id": evaluation_id, "run": run,
            "revisions": [{"revision": revision, "event_id": e["id"], "recorded_at": e["data"]["timing"]["recorded_at"],
                           "status": e["data"]["status"], "reason": e["data"]["reason"], "published": published == 1}
                          for revision, e, published in revisions],
            "model_inputs": [{"chunk_index": chunk, "sha256": sha, "bytes": len(body), "bucket_ids": json.loads(ids),
                              "request": json.loads(body)} for chunk, sha, ids, body in inputs],
            "definitions": [{**b, "sha256": digest(b)} for b in definitions.values()],
            "sources": sources, "assessments": self.assessments(evaluation_id)}

    @staticmethod
    def _sources(db: sqlite3.Connection, run: dict[str, Any]) -> list[dict[str, Any]]:
        """The source events around the model input, as the evaluator stored them."""
        try:
            db.execute("SELECT id,body FROM sources LIMIT 0")
            db.execute("SELECT id,body FROM conflicts LIMIT 0")
        except sqlite3.Error:
            return []  # this evaluator keeps no source copies
        found = []
        ids, trigger = run["source"]["event_ids"], run["trigger"]["event_id"]
        # The prompt stands right before the reply. It carries another turn id when messages were slipped in between.
        answered = ids[ids.index(trigger) - 1] if trigger in ids[1:] else None

        def add(event_id: str, role: str | None, body: bytes | None, conflicted: bool) -> None:
            event = json.loads(body) if body else {}
            data = event.get("data") if isinstance(event.get("data"), dict) else {}
            kind = event.get("type")
            if role is None:
                own = data.get("turn_id") == run["source"]["turn_id"] or event_id == answered
                role = "start" if own and str(kind).endswith("started") else "prior"
            content = {key: data[key] for key in TEXT_FIELDS if isinstance(data.get(key), str) and data[key]}
            missing = not (content.get("prompt_text") or content.get("reply_text"))
            cut = data.get("prompt_truncated") or data.get("reply_truncated")
            found.append({"event_id": event_id, "role": role, "type": kind, "time": event.get("time"),
                          "state": "missing" if missing else "truncated" if cut else "available",
                          "conflicted": conflicted, "content": content or None})

        for event_id in run["source"]["event_ids"]:
            row = db.execute("SELECT body FROM sources WHERE id=?", (event_id,)).fetchone()
            conflicts = db.execute("SELECT body FROM conflicts WHERE id=?", (event_id,)).fetchall()
            add(event_id, "trigger" if event_id == run["trigger"]["event_id"] else None, row and row[0], bool(conflicts))
            for (body,) in conflicts:
                add(event_id, "conflict", body, True)
        return found

    def assessments(self, evaluation_id: str) -> list[dict[str, Any]]:
        with closing(sqlite3.connect(self.state)) as db:
            rows = db.execute("SELECT envelope,rationale FROM assessments WHERE evaluation_id=? ORDER BY rowid", (evaluation_id,)).fetchall()
        return [json.loads(body)["data"] | {"rationale": rationale} for body, rationale in rows]

    def assess(self, evaluation_id: str, body: Any) -> dict[str, Any]:
        keys = {"assessment_id", "revision", "bucket_id", "verdict", "rationale", "supersedes"}
        if not isinstance(body, dict) or set(body) != keys:
            raise Refused(400, "invalid_assessment")
        rationale = body["rationale"]
        if (not is_uuid(body["assessment_id"]) or type(body["revision"]) is not int or body["verdict"] not in ("valid", "invalid", "uncertain")
                or not (body["bucket_id"] is None or isinstance(body["bucket_id"], str))
                or not (rationale is None or isinstance(rationale, str) and len(rationale) <= 4000)
                or not (body["supersedes"] is None or is_uuid(body["supersedes"]))):
            raise Refused(400, "invalid_assessment")
        rationale = rationale.strip() or None if rationale else None
        request_sha = digest({**body, "rationale": rationale, "evaluation_id": evaluation_id})
        with self.lock, closing(sqlite3.connect(self.state)) as db:
            known = db.execute("SELECT request_sha FROM assessments WHERE id=?", (body["assessment_id"],)).fetchone()
            if known and known[0] != request_sha:
                raise Refused(409, "assessment_conflict")
            if not known:
                envelope = self._envelope(evaluation_id, body, rationale)
                with db:
                    db.execute("INSERT INTO assessments(id,evaluation_id,request_sha,rationale,envelope) VALUES(?,?,?,?,?)",
                               (body["assessment_id"], evaluation_id, request_sha, rationale, canonical(envelope)))
        self.publish_pending()
        with closing(sqlite3.connect(self.state)) as db:
            stored, words, published = db.execute("SELECT envelope,rationale,published FROM assessments WHERE id=?", (body["assessment_id"],)).fetchone()
        return {"assessment": json.loads(stored)["data"] | {"rationale": words}, "duplicate": bool(known), "published": bool(published)}

    def _envelope(self, evaluation_id: str, body: dict[str, Any], rationale: str | None) -> dict[str, Any]:
        db, revisions = self._open(evaluation_id)
        db.close()
        judged = next((e for revision, e, _ in revisions if revision == body["revision"]), None)
        if judged is None:
            raise Refused(400, "unknown_revision")
        bucket_sha = None
        if body["bucket_id"] is not None:
            bucket_sha = next((r["bucket_sha256"] for r in judged["data"]["results"] if r["bucket_id"] == body["bucket_id"]), None)
            if bucket_sha is None:
                raise Refused(400, "unknown_bucket")
        if body["supersedes"] is not None and not any(
                a["assessment_id"] == body["supersedes"] and a["bucket_id"] == body["bucket_id"] for a in self.assessments(evaluation_id)):
            raise Refused(400, "unknown_superseded_assessment")
        now = utcnow()
        envelope = {
            "specversion": "1.0", "id": body["assessment_id"], "source": "urn:33god:service:" + SERVICE, "type": ASSESSMENT,
            "subject": ASSESSMENT.replace("bloodbank.", "bloodbank.evt.", 1), "time": now, "datacontenttype": "application/json",
            "dataschema": f"apicurio://holyfields/{ASSESSMENT}/versions/1", "correlationid": evaluation_id, "causationid": judged["id"],
            "producer": SERVICE, "service": SERVICE, "domain": "evaluation", "schemaref": ASSESSMENT + ".v1", "kind": "event",
            "actor": {"type": "operator", "agent_id": "operator:holocene"}, "ordering_key": "evaluation:" + evaluation_id,
            "data": {"schema_version": 1, "assessment_id": body["assessment_id"], "evaluation_id": evaluation_id,
                     "evaluation_revision": body["revision"], "bucket_id": body["bucket_id"], "bucket_sha256": bucket_sha,
                     "verdict": body["verdict"], "has_rationale": rationale is not None,
                     "rationale_sha256": hashlib.sha256(rationale.encode()).hexdigest() if rationale else None,
                     "supersedes": body["supersedes"], "assessed_at": now}}
        validate(envelope)
        return envelope

    def _publish_once(self) -> bool:
        """True when nothing is left to send."""
        with self.lock, closing(sqlite3.connect(self.state)) as db:
            rows = db.execute("SELECT id,envelope FROM assessments WHERE published=0 ORDER BY rowid").fetchall()

            def sent(event_id: str) -> None:
                with db:
                    db.execute("UPDATE assessments SET published=1 WHERE id=?", (event_id,))
            if rows:
                try:
                    asyncio.run(self.publisher(rows, sent))
                except Exception as exc:
                    print(f"evaluation-inspector: publish failed ({type(exc).__name__}); will retry", file=sys.stderr)
                    return False
        return True

    def publish_pending(self) -> None:
        """Send now. If the bus is down, keep trying in the background until the queue is empty, then stop."""
        if self._publish_once() or self.retrying:
            return
        self.retrying = True

        def later() -> None:
            delay = self.retry
            while not self._publish_once():
                threading.Event().wait(delay)
                delay = min(delay * 2, 60)
            self.retrying = False
            self.publish_pending()  # one more look: a judgment may have failed while this loop was ending
        threading.Thread(target=later, daemon=True).start()


class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True

    def __init__(self, path: Path, inspector: Inspector):
        self.inspector = inspector
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        path.unlink(missing_ok=True)
        previous = os.umask(0o177)
        try:
            super().__init__(str(path), Handler)
        finally:
            os.umask(previous)


class Handler(BaseHTTPRequestHandler):
    timeout = 15
    server: Server

    def log_message(self, *args: Any) -> None:
        return  # request paths name private evidence

    def reply(self, status: int, value: Any) -> None:
        body = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def answer(self, work: Callable[[], Any]) -> None:
        try:
            status, value = 200, work()
        except Refused as exc:
            status, value = exc.status, {"error": exc.code}
        except Exception as exc:
            print(f"evaluation-inspector: {type(exc).__name__}", file=sys.stderr)
            status, value = 500, {"error": "internal_error"}
        self.reply(status, value)

    def do_GET(self) -> None:
        inspector = self.server.inspector
        fixed = {"/health": inspector.health, "/evaluators": inspector.configured}.get(self.path)
        match = re.fullmatch(r"/evaluations/([0-9a-f-]{36})", self.path)
        if fixed:
            self.answer(fixed)
        elif match and is_uuid(match[1]):
            self.answer(lambda: inspector.show(match[1]))
        else:
            self.reply(404, {"error": "not_found"})

    def do_POST(self) -> None:
        match = re.fullmatch(r"/evaluations/([0-9a-f-]{36})/assessments", self.path)
        length = self.headers.get("Content-Length", "")
        if not match or not is_uuid(match[1]):
            return self.reply(404, {"error": "not_found"})
        if not length.isdigit() or int(length) > MAX_BODY:
            return self.reply(400, {"error": "invalid_assessment"})
        try:
            body = json.loads(self.rfile.read(int(length)))
        except ValueError:
            return self.reply(400, {"error": "invalid_assessment"})
        self.answer(lambda: self.server.inspector.assess(match[1], body))


def socket_path() -> Path:
    runtime = os.environ.get("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")
    return Path(os.environ.get("EVALUATION_INSPECTOR_SOCKET", f"{runtime}/33god-evaluations/inspector.sock"))


def main() -> None:
    inspector = Inspector(load_evaluators(Path(__file__).with_name("evaluators.toml")))
    with Server(socket_path(), inspector) as server:
        inspector.publish_pending()
        server.serve_forever()


if __name__ == "__main__":
    main()
