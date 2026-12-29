#!/usr/bin/env python3
"""Event-driven conversation signals consumer. No backfill or scheduler.

The caller supplies the Jev key and may inject a classifier/project resolver.
Private SQLite is the durable source, frozen configuration, result and outbox.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import urllib.error
import urllib.request
import uuid
from typing import Any, Callable

import signals

START = "bloodbank.evt.conversation.turn.started"
END = "bloodbank.evt.conversation.turn.completed"
OUTPUT = "bloodbank.evt.conversation.signal.detected"
MAX_INPUT = 1024 * 1024


class Retryable(Exception):
    pass


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def project_lookup(base_url: str, event_id: str) -> str | None:
    """Only a successful authoritative null means unknown; retry failures."""
    try:
        with urllib.request.urlopen(base_url.rstrip("/") + "/events/" + event_id, timeout=5) as response:
            body = json.load(response)
        if not isinstance(body, dict) or "project" not in body:
            raise ValueError("missing project")
        project = body["project"]
        if project is not None and (not isinstance(project, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}", project)):
            raise ValueError("invalid project")
        return project
    except (OSError, ValueError) as exc:
        raise Retryable("project_lookup_pending") from exc


class Worker:
    def __init__(self, *, db_path: Path, buckets_dir: Path, classifier: Any,
                 stream: str, durable: str, project_resolver: Callable[[str], str | None],
                 max_sources: int = 20000, max_deliver: int = -1, retry_delay: float = 30,
                 ack_wait: float = 600, output_subject: str = OUTPUT):
        if max_sources < 1 or (max_deliver != -1 and max_deliver < 1) or retry_delay <= 0 or ack_wait <= 0:
            raise ValueError("invalid worker limits")
        self.ledger = signals.Ledger(db_path)
        self.db = self.ledger.db
        self.buckets_dir, self.classifier = buckets_dir, classifier
        self.stream, self.durable, self.output_subject = stream, durable, output_subject
        self.project_resolver = project_resolver
        self.max_sources, self.max_deliver = max_sources, max_deliver
        self.retry_delay, self.ack_wait = retry_delay, ack_wait
        self.js = None
        self.sub = None
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS cs_events (
          id TEXT PRIMARY KEY, namespace TEXT NOT NULL, thread TEXT NOT NULL,
          turn TEXT NOT NULL, kind TEXT NOT NULL, body BLOB NOT NULL,
          UNIQUE(namespace,thread,turn,kind,id));
        CREATE INDEX IF NOT EXISTS cs_pair ON cs_events(namespace,thread,turn,kind);
        CREATE TABLE IF NOT EXISTS cs_turns (
          target TEXT PRIMARY KEY, namespace TEXT NOT NULL, thread TEXT NOT NULL,
          turn TEXT NOT NULL, config BLOB NOT NULL, config_sha TEXT NOT NULL,
          status TEXT NOT NULL, reason TEXT, excerpt BLOB, project TEXT);
        CREATE TABLE IF NOT EXISTS cs_results (
          target TEXT NOT NULL, bucket TEXT NOT NULL, bucket_sha TEXT NOT NULL,
          status TEXT NOT NULL, probability REAL, reason TEXT,
          PRIMARY KEY(target,bucket));
        CREATE TABLE IF NOT EXISTS cs_outbox (
          id TEXT PRIMARY KEY, target TEXT NOT NULL, envelope BLOB NOT NULL,
          published INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS cs_failures (
          seq INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT, code TEXT NOT NULL,
          occurred_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS cs_context_sources (
          target TEXT NOT NULL, source_id TEXT NOT NULL, PRIMARY KEY(target, source_id));
        """)
        self.db.commit()

    def failure(self, target: str | None, code: str) -> None:
        with self.db:
            self.db.execute("INSERT INTO cs_failures(target,code,occurred_at) VALUES(?,?,?)", (target, code, utcnow()))

    def status(self) -> dict[str, Any]:
        return {"turns": dict(self.db.execute("SELECT status,count(*) FROM cs_turns GROUP BY status")),
                "results": dict(self.db.execute("SELECT status,count(*) FROM cs_results GROUP BY status")),
                "pending_outputs": self.db.execute("SELECT count(*) FROM cs_outbox WHERE published=0").fetchone()[0],
                "conflicts": self.db.execute("SELECT count(*) FROM conflicts").fetchone()[0],
                "failures": self.db.execute("SELECT count(*) FROM cs_failures").fetchone()[0],
                "sources": (count := self.db.execute("SELECT count(*) FROM sources").fetchone()[0]),
                "max_sources": self.max_sources,
                "capacity_reason": "source_capacity" if count >= self.max_sources else None,
                "suppressed_outputs": self.db.execute("SELECT count(*) FROM cs_outbox WHERE published=-1").fetchone()[0]}

    async def bind(self, js: Any) -> None:
        from nats.js.api import AckPolicy, ConsumerConfig, DeliverPolicy
        from nats.js.errors import NotFoundError
        self.js = js
        try:
            info = await js.consumer_info(self.stream, self.durable)
        except NotFoundError:
            cfg = ConsumerConfig(durable_name=self.durable, deliver_policy=DeliverPolicy.NEW,
                                 ack_policy=AckPolicy.EXPLICIT, ack_wait=self.ack_wait,
                                 max_deliver=self.max_deliver, filter_subjects=[START, END], max_ack_pending=1)
            await js.add_consumer(self.stream, config=cfg)
            info = await js.consumer_info(self.stream, self.durable)
        cfg = info.config
        if (cfg.durable_name != self.durable or set(cfg.filter_subjects or []) != {START, END} or cfg.filter_subject or
            cfg.ack_policy != AckPolicy.EXPLICIT or cfg.deliver_subject is not None or
            cfg.max_deliver != self.max_deliver or cfg.max_ack_pending != 1 or
            abs((cfg.ack_wait or 0) - self.ack_wait) > 0.001):
            raise RuntimeError("existing consumer configuration mismatch")
        self.sub = await js.pull_subscribe_bind(consumer=self.durable, stream=self.stream)

    def mark_gap(self, ident: tuple[str, str, str], reason: str) -> None:
        """Suppress unpublished outputs; published facts remain immutable."""
        self.db.execute("UPDATE cs_turns SET status='gap',reason=? WHERE namespace=? AND thread=? AND turn=?", (reason, *ident))
        self.db.execute("UPDATE cs_results SET status='gap',reason=? WHERE target IN (SELECT target FROM cs_turns WHERE namespace=? AND thread=? AND turn=?)", (reason, *ident))
        self.db.execute("UPDATE cs_outbox SET published=-1 WHERE published=0 AND target IN (SELECT target FROM cs_turns WHERE namespace=? AND thread=? AND turn=?)", ident)
        for dependent in self.db.execute("SELECT DISTINCT t.namespace,t.thread,t.turn FROM cs_turns t JOIN cs_context_sources c ON c.target=t.target JOIN cs_events e ON e.id=c.source_id WHERE e.namespace=? AND e.thread=? AND e.turn=? AND NOT (t.namespace=? AND t.thread=? AND t.turn=?)", (*ident, *ident)).fetchall():
            self.db.execute("UPDATE cs_turns SET status='gap',reason=? WHERE namespace=? AND thread=? AND turn=?", (reason, *dependent))
            self.db.execute("UPDATE cs_results SET status='gap',reason=? WHERE target IN (SELECT target FROM cs_turns WHERE namespace=? AND thread=? AND turn=?)", (reason, *dependent))
            self.db.execute("UPDATE cs_outbox SET published=-1 WHERE published=0 AND target IN (SELECT target FROM cs_turns WHERE namespace=? AND thread=? AND turn=?)", dependent)

    def ingest(self, raw: bytes) -> tuple[str, tuple[str, str, str]]:
        if len(raw) > MAX_INPUT:
            raise signals.SignalError("source_too_large")
        try:
            event = signals.parse_source(raw)
            if not isinstance(event, dict) or event.get("type") not in ("bloodbank.conversation.turn.started", "bloodbank.conversation.turn.completed"):
                raise ValueError()
            event_id = str(uuid.UUID(event["id"]))
            if event_id != event["id"]:
                raise ValueError()
            ident = signals.event_identity(event)
        except (ValueError, TypeError, KeyError, signals.SignalError) as exc:
            raise signals.SignalError("invalid_source") from exc
        previous = self.db.execute("SELECT 1 FROM sources WHERE id=?", (event_id,)).fetchone()
        if not previous and self.db.execute("SELECT count(*) FROM sources").fetchone()[0] >= self.max_sources:
            raise Retryable("source_capacity")
        try:
            source_body = signals.canonical(event)
            source_sha = signals.digest(event)
        except (ValueError, TypeError, UnicodeError) as exc:
            raise signals.SignalError("invalid_source") from exc
        existing = self.db.execute("SELECT sha FROM sources WHERE id=?", (event_id,)).fetchone()
        outcome = "conflict" if existing and existing[0] != source_sha else "duplicate" if existing else "inserted"
        kind = "start" if event["type"].endswith("started") else "end"
        if outcome == "conflict":
            with self.db:
                self.db.execute("INSERT OR IGNORE INTO conflicts VALUES(?,?,?)", (event_id, source_sha, source_body))
            old = self.db.execute("SELECT namespace,thread,turn FROM cs_events WHERE id=?", (event_id,)).fetchone()
            with self.db:
                for identity in (ident, old):
                    if identity:
                        self.mark_gap(identity, "source_conflict")
                for dependent in self.db.execute("SELECT namespace,thread,turn FROM cs_turns WHERE target IN (SELECT target FROM cs_context_sources WHERE source_id=?)", (event_id,)).fetchall():
                    self.mark_gap(dependent, "source_conflict")
            self.failure(event_id, "source_conflict")
            return outcome, ident
        config = None
        if kind == "end" and not self.db.execute("SELECT 1 FROM cs_turns WHERE target=?", (event_id,)).fetchone():
            # Snapshot on completion arrival, not processing time. Broken config is
            # retryable and the completion is not acknowledged until it is saved.
            try:
                config = signals.load_buckets(self.buckets_dir)
            except signals.SignalError as exc:
                raise Retryable("config_invalid") from exc
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO sources VALUES(?,?,?)", (event_id, source_body, source_sha))
            self.db.execute("INSERT OR IGNORE INTO cs_events VALUES(?,?,?,?,?,?)", (event_id, *ident, kind, source_body))
            if config is not None:
                self.db.execute("INSERT OR IGNORE INTO cs_turns(target,namespace,thread,turn,config,config_sha,status) VALUES(?,?,?,?,?,?,?)",
                                (event_id, *ident, signals.canonical(config), signals.digest(config), "waiting"))
        return outcome, ident

    async def process_pair(self, ident: tuple[str, str, str]) -> None:
        events = self.db.execute("SELECT id,kind,body FROM cs_events WHERE namespace=? AND thread=? AND turn=?", ident).fetchall()
        starts = [row for row in events if row[1] == "start"]
        ends = [row for row in events if row[1] == "end"]
        if len(starts) > 1 or len(ends) > 1:
            with self.db:
                self.mark_gap(ident, "ambiguous_source")
            return
        if len(starts) != 1 or len(ends) != 1:
            return
        start, end = json.loads(starts[0][2]), json.loads(ends[0][2])
        target = end["id"]
        row = self.db.execute("SELECT config,status,excerpt,project FROM cs_turns WHERE target=?", (target,)).fetchone()
        if row is None or row[1] in ("done", "gap"):
            return
        try:
            # Validate current configuration on each pair while retaining the
            # completion's frozen taxonomy for retries and redeliveries.
            signals.load_buckets(self.buckets_dir)
        except signals.SignalError as exc:
            raise Retryable("config_invalid") from exc
        config = json.loads(row[0])
        prior = None
        prior_source_ids = []
        # The source supplies a causal link, not proof of adjacency.
        cause = start.get("causationid")
        if isinstance(cause, str):
            candidate = self.db.execute("SELECT body,namespace,thread,turn FROM cs_events WHERE id=? AND kind='end'", (cause,)).fetchone()
            if candidate and candidate[1:3] == ident[:2] and candidate[3] != ident[2]:
                prior_events = self.db.execute("SELECT id,kind,body FROM cs_events WHERE namespace=? AND thread=? AND turn=?", candidate[1:]).fetchall()
                starts = [e for e in prior_events if e[1] == 'start']
                ends = [e for e in prior_events if e[1] == 'end']
                if len(starts) == len(ends) == 1 and not any(self.db.execute("SELECT 1 FROM conflicts WHERE id=?", (e[0],)).fetchone() for e in prior_events):
                    try:
                        prior_start, prior_end = json.loads(starts[0][2]), json.loads(ends[0][2])
                        signals.excerpt_for(prior_start, prior_end)
                        prior = prior_end
                        prior_source_ids = [prior_start['id'], prior_end['id']]
                    except signals.SignalError:
                        pass
        try:
            excerpt = json.loads(row[2]) if row[2] is not None else signals.excerpt_for(start, end, previous=prior)
        except signals.SignalError as exc:
            if prior is not None and str(exc) in {"previous_context_unavailable", "previous_context_identity_conflict", "excerpt_too_large"}:
                try:
                    excerpt = signals.excerpt_for(start, end)
                except signals.SignalError as current_exc:
                    with self.db:
                        self.db.execute("UPDATE cs_turns SET status='gap',reason=? WHERE target=?", (str(current_exc), target))
                    return
            else:
                with self.db:
                    self.db.execute("UPDATE cs_turns SET status='gap',reason=? WHERE target=?", (str(exc), target))
                return
        if row[2] is None:
            if "prior_reply" in excerpt:
                excerpt["prior_context_kind"] = "causally_linked_completed_turn"
            try:
                project = await asyncio.to_thread(self.project_resolver, target)
            except Retryable:
                self.failure(target, "project_lookup_pending")
                with self.db:
                    self.db.execute("UPDATE cs_turns SET status='failed',reason='project_lookup_pending' WHERE target=?", (target,))
                raise
            with self.db:
                self.db.execute("UPDATE cs_turns SET excerpt=?,project=?,status='pending' WHERE target=?", (signals.canonical(excerpt), project, target))
                if 'prior_reply' in excerpt:
                    self.db.executemany("INSERT OR IGNORE INTO cs_context_sources(target,source_id) VALUES(?,?)", [(target, source_id) for source_id in prior_source_ids])
        else:
            project = row[3]
        pending = []
        for bucket in config.values():
            if not bucket["enabled"]:
                continue
            if self.db.execute("SELECT 1 FROM cs_results WHERE target=? AND bucket=?", (target, bucket["id"])).fetchone():
                continue
            reason = None
            if bucket["context"]["require_prior"] and "prior_reply" not in excerpt:
                reason = "prior_context_unavailable"
            elif bucket["eligibility"]["require_project"] and not project:
                reason = "project_unavailable"
            if reason:
                with self.db:
                    self.db.execute("INSERT INTO cs_results VALUES(?,?,?,?,?,?)", (target, bucket["id"], signals.digest(bucket), "gap", None, reason))
            else:
                pending.append(bucket)
        for offset in range(0, len(pending), 25):
            current = pending[offset:offset + 25]
            try:
                response = await asyncio.to_thread(self.classifier.decide, excerpt, current)
                answers = response.get('answers', response) if isinstance(response, dict) else {}
                probs = {b['id']: (answers.get(b['id'], {}).get('noul') if isinstance(answers.get(b['id']), dict) else answers.get(b['id'])) for b in current}
                if any(not signals.probability(probs[b['id']]) for b in current):
                    raise ValueError("invalid classifier response")
            except Exception as exc:
                self.failure(target, "classifier_failed")
                with self.db:
                    self.db.execute("UPDATE cs_turns SET status='failed',reason='classifier_failed' WHERE target=?", (target,))
                raise Retryable("classifier_failed") from exc
            # All result rows and outbox bytes commit together, before input ack.
            with self.db:
                for bucket in current:
                    score = float(probs[bucket["id"]])
                    positive = score >= bucket["threshold"]
                    self.db.execute("INSERT INTO cs_results VALUES(?,?,?,?,?,?)", (target, bucket["id"], signals.digest(bucket), "matched" if positive else "no_match", score, None))
                    if positive:
                        gaps = [] if project else ["project_unavailable"]
                        if start.get('actor', {}).get('type') not in ('human', 'operator'):
                            gaps.append('author_attribution_unverified')
                        if 'prior_reply' not in excerpt:
                            gaps.append('prior_context_unavailable')
                        envelope = signals.detected_envelope(start=start, completed=end, excerpt=excerpt, bucket=bucket,
                            model=self.classifier.model, score=score, project_id=project,
                            context_complete=True, gaps=gaps, detected_at=utcnow())
                        self.db.execute("INSERT INTO cs_outbox(id,target,envelope) VALUES(?,?,?)", (envelope["id"], target, signals.canonical(envelope)))
        with self.db:
            self.db.execute("UPDATE cs_turns SET status='done',reason=NULL WHERE target=?", (target,))

    async def drain_outbox(self) -> None:
        with self.db:
            self.db.execute("UPDATE cs_outbox SET published=-1 WHERE published=0 AND target IN (SELECT target FROM cs_turns WHERE status='gap')")
        for sid, body in self.db.execute("SELECT id,envelope FROM cs_outbox WHERE published=0 ORDER BY rowid").fetchall():
            try:
                hooks = Path(os.environ.get('BLOODBANK_HOOKS_DIR', str(Path(__file__).resolve().parents[2] / 'bloodbank/services/agent-hooks')))
                if str(hooks) not in sys.path:
                    sys.path.insert(0, str(hooks))
                from core.validate import validate_envelope
                validate_envelope(json.loads(body))
                ack = await self.js.publish(self.output_subject, body, headers={"Nats-Msg-Id": sid})
                if ack.stream != self.stream:
                    raise RuntimeError("unexpected output stream")
            except Exception as exc:
                self.failure(None, "publish_failed")
                raise Retryable("publish_failed") from exc
            with self.db:
                self.db.execute("UPDATE cs_outbox SET published=1 WHERE id=?", (sid,))

    async def handle(self, msg: Any) -> None:
        try:
            if msg.subject not in (START, END):
                raise signals.SignalError("unexpected_subject")
            if len(msg.data) > MAX_INPUT:
                raise signals.SignalError("source_too_large")
            header = signals.parse_source(msg.data)
            if not isinstance(header, dict) or header.get("type") != msg.subject.replace(".evt.", ".", 1):
                raise signals.SignalError("subject_type_mismatch")
            outcome, ident = self.ingest(msg.data)
            if outcome != "conflict":
                await self.process_pair(ident)
            await self.drain_outbox()
            await msg.ack_sync()
        except signals.SignalError as exc:
            self.failure(None, "invalid_source")
            await msg.term()
        except Retryable as exc:
            self.failure(None, str(exc))
            await msg.nak(delay=self.retry_delay)
        except Exception:
            self.failure(None, "internal_error")
            await msg.nak(delay=self.retry_delay)

    async def run(self) -> None:
        from nats.errors import TimeoutError as NatsTimeout
        if self.sub is None:
            raise RuntimeError("bind must be called before run")
        while True:
            try:
                messages = await self.sub.fetch(1, timeout=5)
            except NatsTimeout:
                try:
                    await self.drain_outbox()
                except Retryable:
                    pass
                continue
            for msg in messages:
                await self.handle(msg)


async def run(db_path: Path, buckets_dir: Path, base_url: str) -> None:
    import nats
    key = signals.resolve_jev_key()
    classifier = signals.Jev(key, model=os.environ.get("JEV_MODEL", "jev-latest"), url=os.environ.get("JEV_URL", "https://jev.delo.sh/typesafe/v1/systemone"))
    worker = Worker(db_path=Path(os.environ.get("CONVERSATION_SIGNALS_DB", str(db_path))).expanduser(),
                    buckets_dir=Path(os.environ.get("CONVERSATION_SIGNALS_BUCKETS", str(buckets_dir))),
                    classifier=classifier, stream=os.environ.get("BLOODBANK_STREAM", "BLOODBANK_EVENTS"),
                    durable=os.environ.get("CONVERSATION_SIGNALS_DURABLE", "conversation-signals"),
                    max_sources=int(os.environ.get("CONVERSATION_SIGNALS_MAX_SOURCES", "2000000")),
                    ack_wait=float(os.environ.get("CONVERSATION_SIGNALS_ACK_WAIT", "600")),
                    project_resolver=lambda event_id: project_lookup(base_url, event_id))
    nc = await nats.connect(os.environ.get("NATS_URL", "nats://127.0.0.1:4222"))
    try:
        await worker.bind(nc.jetstream())
        await worker.run()
    finally:
        await nc.close()
        worker.db.close()


if __name__ == "__main__":
    try:
        asyncio.run(run(Path.home() / '.local/state/33god/conversation-signals/state.db',
                        Path(__file__).parent / 'buckets',
                        os.environ.get('CANDYSTORE_URL', 'http://127.0.0.1:8683')))
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        print("conversation-signals runtime failed: " + type(exc).__name__, file=sys.stderr)
        sys.exit(1)
