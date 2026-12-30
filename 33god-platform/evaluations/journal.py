"""Evaluation journal: what an automated classifier was given, asked, answered and charged, one cycle at a time.

Any evaluator can adopt it. The journal lives in the evaluator's own SQLite file and on its connection, so a cycle's state
and its outgoing event commit together with the evaluator's own rows. Methods never commit unless they say so: wrap them
in `with db:`. Events carry metadata only. Exact model requests and bucket definitions stay in this file, where
inspector.py reads them. Field meanings: bloodbank schemas/bloodbank/evaluation/run.recorded.json.
"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import sys
from typing import Any, Awaitable, Callable
import uuid

NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, "https://33god.dev/evaluations/v1")
RUN = "bloodbank.evaluation.run.recorded"
SETTLED = {"completed", "excluded", "gap", "rejected", "invalidated"}
KEPT_ATTEMPTS = 64
NO_SOURCE = {"carrier": None, "actor_type": None, "producer": None, "namespace": None, "project_id": None,
             "project_state": "not_checked", "thread_id": None, "turn_id": None, "event_ids": []}

TABLES = """
CREATE TABLE IF NOT EXISTS ej_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ej_runs (
  evaluation_id TEXT PRIMARY KEY, trigger_key TEXT NOT NULL UNIQUE, state BLOB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0, recorded TEXT, recorded_attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ej_revisions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, evaluation_id TEXT NOT NULL, revision INTEGER NOT NULL,
  event_id TEXT NOT NULL UNIQUE, envelope BLOB NOT NULL, published INTEGER NOT NULL DEFAULT 0,
  UNIQUE(evaluation_id, revision));
CREATE INDEX IF NOT EXISTS ej_unpublished ON ej_revisions(seq) WHERE published = 0;
CREATE TABLE IF NOT EXISTS ej_attempts (
  attempt_id TEXT PRIMARY KEY, evaluation_id TEXT NOT NULL, sequence INTEGER NOT NULL, chunk_index INTEGER NOT NULL,
  bucket_ids TEXT NOT NULL, body_sha TEXT NOT NULL, started_at TEXT NOT NULL, latency_ms INTEGER, outcome TEXT,
  error_code TEXT, request_id TEXT, requested_model TEXT NOT NULL, returned_model TEXT, input_tokens INTEGER,
  output_tokens INTEGER, cost_usd REAL, UNIQUE(evaluation_id, sequence));
CREATE TABLE IF NOT EXISTS ej_blobs (sha TEXT PRIMARY KEY, body BLOB NOT NULL);
"""


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def canonical(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def digest(value: Any) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()


def identity(*parts: Any) -> str:
    return str(uuid.uuid5(NAMESPACE, json.dumps(list(parts), ensure_ascii=False, separators=(",", ":"))))


def raw_key(raw: bytes) -> str:
    """Trigger key of input that carries no usable event id."""
    return "sha256:" + hashlib.sha256(raw).hexdigest()


def validate(envelope: dict[str, Any]) -> None:
    """Bloodbank owns the contract, so its validator decides, not a copy of it."""
    default = Path(__file__).resolve().parents[2] / "bloodbank/services/agent-hooks"
    hooks = os.environ.get("BLOODBANK_HOOKS_DIR", str(default))
    if hooks not in sys.path:
        sys.path.insert(0, hooks)
    from core.validate import validate_envelope
    validate_envelope(envelope)


class Journal:
    def __init__(self, db: Any, evaluator: str, version: str):
        self.db, self.evaluator, self.version = db, evaluator, version
        db.executescript(TABLES)
        with db:
            db.execute("INSERT OR IGNORE INTO ej_meta VALUES('activated_at',?)", (utcnow(),))
            db.executemany("INSERT INTO ej_meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                           [("evaluator", evaluator), ("version", version)])
            # A request that was sent before a crash may have been answered and billed. Nobody can say.
            db.execute("UPDATE ej_attempts SET outcome='unknown',error_code='interrupted' WHERE outcome IS NULL")

    def evaluation_id(self, trigger_key: str) -> str:
        return identity(self.evaluator, trigger_key)

    def state(self, evaluation_id: str) -> dict[str, Any] | None:
        row = self.db.execute("SELECT state FROM ej_runs WHERE evaluation_id=?", (evaluation_id,)).fetchone()
        return json.loads(row[0]) if row else None

    def _save(self, evaluation_id: str, state: dict[str, Any]) -> None:
        self.db.execute("UPDATE ej_runs SET state=? WHERE evaluation_id=?", (canonical(state), evaluation_id))

    def _blob(self, body: bytes) -> str:
        sha = hashlib.sha256(body).hexdigest()
        self.db.execute("INSERT OR IGNORE INTO ej_blobs VALUES(?,?)", (sha, body))
        return sha

    def admit(self, trigger_key: str, *, event_type: str | None, event_id: str | None,
              source: dict[str, Any] | None = None, buckets: dict[str, dict[str, Any]] | None = None) -> str:
        """Open the cycle for one trigger. Repeating it changes nothing, except that a cycle admitted while the bucket
        definitions could not be read receives them once."""
        evaluation_id = self.evaluation_id(trigger_key)
        state = self.state(evaluation_id)
        if state is None:
            now = utcnow()
            state = {"status": "waiting", "reason": None, "retrying": False,
                     "trigger": {"key": trigger_key, "event_type": event_type, "event_id": event_id, "observed_at": now},
                     "source": {**NO_SOURCE, **(source or {})},
                     "input": {"sha256": None, "characters": None, "gaps": []},
                     "taxonomy": None, "results": {}, "admitted_at": now, "settled_at": None}
            self.db.execute("INSERT INTO ej_runs(evaluation_id,trigger_key,state) VALUES(?,?,?)",
                            (evaluation_id, trigger_key, canonical(state)))
        elif state["status"] == "rejected" and source is not None:
            # A readable event now carries the id of one that could not be read: the cycle is about this one.
            state["trigger"]["event_type"], state["source"] = event_type, {**NO_SOURCE, **source}
            self._save(evaluation_id, state)
        if buckets is not None and state["taxonomy"] is None:
            sha = self._blob(canonical(buckets))
            state["taxonomy"] = {"sha256": sha, "bucket_count": len(buckets),
                                 "enabled_count": sum(b["enabled"] for b in buckets.values())}
            state["results"] = {key: {
                "bucket_id": key, "bucket_version": b["version"], "bucket_sha256": digest(b),
                "disposition": "pending" if b["enabled"] else "disabled", "reason": None, "probability": None,
                "threshold": b["threshold"], "chunk_index": None, "signal_id": None} for key, b in buckets.items()}
            self._save(evaluation_id, state)
        return evaluation_id

    def update(self, evaluation_id: str, *, source: dict[str, Any] | None = None, input: dict[str, Any] | None = None) -> None:
        state = self.state(evaluation_id)
        state["source"].update(source or {})
        state["input"].update(input or {})
        self._save(evaluation_id, state)

    def result(self, evaluation_id: str, bucket_id: str, disposition: str, *, reason: str | None = None,
               probability: float | None = None, chunk_index: int | None = None, signal_id: str | None = None) -> None:
        state = self.state(evaluation_id)
        state["results"][bucket_id].update(disposition=disposition, reason=reason, probability=probability,
                                           chunk_index=chunk_index, signal_id=signal_id)
        self._save(evaluation_id, state)

    def begin(self, evaluation_id: str, *, chunk_index: int, bucket_ids: list[str], model: str, body: bytes) -> str:
        """Commit the attempt and its exact request bytes. Call it before sending, or a crash hides a paid request."""
        attempt_id = str(uuid.uuid4())
        with self.db:
            self.db.execute(
                "INSERT INTO ej_attempts(attempt_id,evaluation_id,sequence,chunk_index,bucket_ids,body_sha,started_at,requested_model) "
                "SELECT ?,?,coalesce(max(sequence),0)+1,?,?,?,?,? FROM ej_attempts WHERE evaluation_id=?",
                (attempt_id, evaluation_id, chunk_index, json.dumps(bucket_ids), self._blob(body), utcnow(), model, evaluation_id))
        return attempt_id

    def finish(self, attempt_id: str, *, latency_ms: int, error_code: str | None = None, request_id: str | None = None,
               returned_model: str | None = None, input_tokens: int | None = None, output_tokens: int | None = None,
               cost_usd: float | None = None) -> None:
        """Pass None for whatever the provider did not report. It must never become zero."""
        if input_tokens is None or output_tokens is None:
            input_tokens = output_tokens = None  # half a count cannot be summed honestly
        self.db.execute(
            "UPDATE ej_attempts SET outcome=?,latency_ms=?,error_code=?,request_id=?,returned_model=?,input_tokens=?,"
            "output_tokens=?,cost_usd=? WHERE attempt_id=?",
            ("failed" if error_code else "succeeded", latency_ms, error_code, request_id, returned_model, input_tokens,
             output_tokens, cost_usd, attempt_id))

    def settle(self, evaluation_id: str, status: str, reason: str | None = None, *, retrying: bool = False) -> None:
        """Set the cycle's status and record a revision if that says something new."""
        state = self.state(evaluation_id)
        scored = any(row["probability"] is not None for row in state["results"].values())
        if status in ("gap", "excluded", "rejected"):
            if status == "gap" and state["status"] == "invalidated":
                status, reason = "invalidated", state["reason"]  # the first contradiction stands; repeats are not news
            elif status == "gap" and (scored or state["settled_at"]) and (state["status"], state["reason"]) != ("gap", reason):
                # It had already settled on evidence that is now contradicted: keep what it said and mark it.
                status = "invalidated"
            else:
                for row in state["results"].values():
                    if row["disposition"] != "disabled":
                        row.update(disposition="not_evaluated", reason=reason)
        elif status == "failed" and scored:
            status = "partial"
        state.update(status=status, reason=reason, retrying=retrying)
        state["settled_at"] = (state["settled_at"] or utcnow()) if status in SETTLED else None
        self._save(evaluation_id, state)
        self._record(evaluation_id, state)

    def reopen(self, evaluation_id: str) -> None:
        """Take back a settled "nobody could judge this", because its evidence turned out to be clear after all.
        Answers are kept. The revisions already recorded stay, and the next `settle` adds one that supersedes them."""
        state = self.state(evaluation_id)
        state.update(status="waiting", reason=None, retrying=False, settled_at=None)
        for row in state["results"].values():
            if row["disposition"] == "not_evaluated":
                row.update(disposition="pending", reason=None)
        self._save(evaluation_id, state)

    def reject(self, raw: bytes, event_type: str | None, reason: str, event_id: str | None = None) -> str:
        """Pass the event id if it could be read. An id that already names another cycle does not touch that cycle."""
        known = self.state(self.evaluation_id(event_id)) if event_id else None
        if known and known["status"] != "rejected":
            event_id = None
        evaluation_id = self.admit(event_id or raw_key(raw), event_type=event_type, event_id=event_id)
        self.settle(evaluation_id, "rejected", reason)
        return evaluation_id

    def _record(self, evaluation_id: str, state: dict[str, Any]) -> None:
        names = ("attempt_id", "sequence", "chunk_index", "bucket_ids", "started_at", "latency_ms", "outcome", "error_code",
                 "request_id", "requested_model", "returned_model", "input_tokens", "output_tokens", "cost_usd")
        attempts = [dict(zip(names, row)) for row in self.db.execute(
            f"SELECT {','.join(names)} FROM ej_attempts WHERE evaluation_id=? ORDER BY sequence", (evaluation_id,))]
        for attempt in attempts:
            attempt["bucket_count"] = len(json.loads(attempt.pop("bucket_ids")))
            attempt["outcome"] = attempt["outcome"] or "unknown"
        error = attempts[-1]["error_code"] if attempts else None
        # What a reader would call news. A long outage repeats itself every retry: then only the attempt count moves,
        # and powers of two keep that visible without thousands of revisions.
        news = digest([state["status"], state["reason"], state["retrying"], state["source"], state["input"],
                       state["taxonomy"], state["results"], error])
        revision, recorded, counted = self.db.execute(
            "SELECT revision,recorded,recorded_attempts FROM ej_runs WHERE evaluation_id=?", (evaluation_id,)).fetchone()
        count = len(attempts)
        if recorded == news and (count == counted or count.bit_count() != 1):
            return
        revision += 1

        def total(key: str) -> Any:
            known = [a[key] for a in attempts if a[key] is not None]
            return sum(known) if known else None

        outcomes = [a["outcome"] for a in attempts]
        now = utcnow()
        data = {
            "schema_version": 1, "evaluation_id": evaluation_id, "revision": revision, "status": state["status"],
            "reason": state["reason"], "retrying": state["retrying"],
            "evaluator": {"id": self.evaluator, "version": self.version},
            "trigger": state["trigger"], "source": state["source"], "input": state["input"], "taxonomy": state["taxonomy"],
            "results": list(state["results"].values()), "attempts": attempts[-KEPT_ATTEMPTS:],
            "usage": {"attempts": count, **{key: outcomes.count(key) for key in ("succeeded", "failed", "unknown")},
                      "input_tokens": total("input_tokens"), "output_tokens": total("output_tokens"),
                      "attempts_with_tokens": sum(a["input_tokens"] is not None for a in attempts),
                      "cost_usd": total("cost_usd"), "attempts_with_cost": sum(a["cost_usd"] is not None for a in attempts),
                      "latency_ms_total": total("latency_ms")},
            "timing": {"admitted_at": state["admitted_at"], "first_attempt_at": attempts[0]["started_at"] if attempts else None,
                       "settled_at": state["settled_at"], "recorded_at": now}}
        event_id = identity(evaluation_id, revision)
        envelope = {
            "specversion": "1.0", "id": event_id, "source": "urn:33god:service:" + self.evaluator, "type": RUN,
            "subject": RUN.replace("bloodbank.", "bloodbank.evt.", 1), "time": now, "datacontenttype": "application/json",
            "dataschema": f"apicurio://holyfields/{RUN}/versions/1", "correlationid": evaluation_id,
            "causationid": state["trigger"]["event_id"], "producer": self.evaluator, "service": self.evaluator,
            "domain": "evaluation", "schemaref": RUN + ".v1", "kind": "event",
            "actor": {"type": "service", "agent_id": "bloodbank.service." + self.evaluator},
            "ordering_key": "evaluation:" + evaluation_id, "data": data}
        self.db.execute("INSERT INTO ej_revisions(evaluation_id,revision,event_id,envelope) VALUES(?,?,?,?)",
                        (evaluation_id, revision, event_id, canonical(envelope)))
        self.db.execute("UPDATE ej_runs SET revision=?,recorded=?,recorded_attempts=? WHERE evaluation_id=?",
                        (revision, news, count, evaluation_id))

    async def drain(self, publish: Callable[[str, bytes, str], Awaitable[None]]) -> None:
        """Send unsent revisions in order. A bus failure raises and leaves them queued. A revision that breaks the
        contract is parked (-1, counted by status) so that a journal bug cannot stop the evaluator."""
        for seq, event_id, body in self.db.execute(
                "SELECT seq,event_id,envelope FROM ej_revisions WHERE published=0 ORDER BY seq").fetchall():
            envelope = json.loads(body)
            try:
                validate(envelope)
            except ImportError:
                raise
            except Exception as exc:
                print(f"evaluation journal: revision {event_id} breaks the contract ({type(exc).__name__})", file=sys.stderr)
                mark = -1
            else:
                await publish(envelope["subject"], body, event_id)
                mark = 1
            with self.db:
                self.db.execute("UPDATE ej_revisions SET published=? WHERE seq=?", (mark, seq))

    def status(self) -> dict[str, Any]:
        return journal_status(self.db)


def journal_status(db: Any) -> dict[str, Any]:
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='ej_runs'").fetchone():
        return {"activated_at": None}
    count = lambda sql: db.execute(sql).fetchone()[0]
    return {"activated_at": count("SELECT value FROM ej_meta WHERE key='activated_at'"),
            "cycles": dict(db.execute("SELECT json_extract(CAST(state AS TEXT),'$.status'),count(*) FROM ej_runs GROUP BY 1")),
            "attempts": dict(db.execute("SELECT coalesce(outcome,'in_flight'),count(*) FROM ej_attempts GROUP BY 1")),
            "unsent_revisions": count("SELECT count(*) FROM ej_revisions WHERE published=0"),
            "invalid_revisions": count("SELECT count(*) FROM ej_revisions WHERE published=-1")}
