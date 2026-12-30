#!/usr/bin/env python3
"""Event-driven conversation signals consumer. No backfill or scheduler.

The caller supplies the Jev key and may inject a classifier/project resolver.
Private SQLite is the durable source, frozen configuration, result and outbox.
"""
from __future__ import annotations

import asyncio
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from typing import Any, Callable

import signals
from journal import Journal, utcnow, validate

START = "bloodbank.evt.conversation.turn.started"
END = "bloodbank.evt.conversation.turn.completed"
OUTPUT = "bloodbank.evt.conversation.signal.detected"
MAX_INPUT = 1024 * 1024
# Nothing is missing or wrong in these turns: they hold no words of an operator to judge.
EXCLUDED = {"automation_excluded", "unprompted_reply"}


class Retryable(Exception):
    pass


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


def readable_id(raw: bytes) -> str | None:
    """The event id of input that was refused, if it has a usable one."""
    try:
        event_id = signals.parse_source(raw)["id"] if len(raw) <= MAX_INPUT else None
        return event_id if str(uuid.UUID(event_id)) == event_id else None
    except Exception:
        return None


def moment(event_time: Any) -> datetime | None:
    try:
        value = datetime.fromisoformat(event_time)
        return value if value.tzinfo else None
    except (TypeError, ValueError):
        return None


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
        self.recheck_after = 0.0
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
        CREATE TABLE IF NOT EXISTS cs_recheck (
          namespace TEXT NOT NULL, thread TEXT NOT NULL, turn TEXT NOT NULL, PRIMARY KEY(namespace,thread,turn));
        """)
        self.db.commit()
        self.journal = Journal(self.db, "conversation-signals", signals.CLASSIFIER_VERSION)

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
                "journal": self.journal.status(),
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

    def mark_gap(self, ident: tuple[str, str, str], reason: str, only: str | None = None) -> None:
        """Mark a turn, or `only` one completion of it, and whatever used it as context.
        Suppress unpublished outputs; published facts remain immutable."""
        seen = [row[0] for row in self.db.execute("SELECT id FROM cs_events WHERE namespace=? AND thread=? AND turn=? ORDER BY rowid", ident)]
        own = [only] if only else [row[0] for row in self.db.execute("SELECT target FROM cs_turns WHERE namespace=? AND thread=? AND turn=?", ident)]
        dependents = [target for source in ([only] if only else seen) for (target,) in
                      self.db.execute("SELECT target FROM cs_context_sources WHERE source_id=?", (source,))]
        for target in dict.fromkeys([*own, *dependents]):
            self.db.execute("UPDATE cs_turns SET status='gap',reason=? WHERE target=?", (reason, target))
            self.db.execute("UPDATE cs_results SET status='gap',reason=? WHERE target=?", (reason, target))
            self.db.execute("UPDATE cs_outbox SET published=-1 WHERE published=0 AND target=?", (target,))
            cycle = self.journal.evaluation_id(target)
            state = self.journal.state(cycle)
            if state is None:
                continue  # settled before the journal existed
            if target in own:
                events = list(dict.fromkeys([target, *state["source"]["event_ids"], *seen]))[:16]
                self.journal.update(cycle, source={"event_ids": events})
            self.journal.settle(cycle, "gap", reason)

    def order(self, ident: tuple[str, str, str]) -> list[tuple[datetime | None, str, str, str]]:
        return [(moment(at), event_id, kind, turn) for event_id, kind, turn, at in self.db.execute(
            "SELECT id,kind,turn,json_extract(CAST(body AS TEXT),'$.time') FROM cs_events WHERE namespace=? AND thread=?", ident[:2])]

    def asked(self, start: dict[str, Any], order: list[tuple[datetime | None, str, str, str]]) -> dict[str, Any] | None:
        """The operator's prompt that a program's message was slipped in behind, if there is one.

        While an agent works, its CLI hands it task notifications and teammates' messages as if they were new prompts.
        The one reply that follows closes all of them, so it answers the operator's last prompt since the reply before."""
        at = moment(start.get("time"))
        if at is None or not all(row[0] for row in order):
            return None
        earlier = sorted(row for row in order if row[0] <= at and row[1] != start["id"])
        if len({row[0] for row in earlier}) < len(earlier) or (earlier and earlier[-1][0] == at):
            return None
        for _, event_id, kind, _ in reversed(earlier):
            if kind == "end":
                break
            event = json.loads(self.db.execute("SELECT body FROM cs_events WHERE id=?", (event_id,)).fetchone()[0])
            if not signals.automated(event):
                return event
        return None

    def pairing(self, ident: tuple[str, str, str]) -> list[tuple[dict[str, Any], dict[str, Any] | None, str]]:
        """Each completion of this turn id with its prompt, and how sure that is: paired, unprompted, missing_start or
        ambiguous_source.

        One prompt and one reply belong together. A turn id seen more often was issued twice, or its agent carried on
        by itself. Then the order of events in the thread decides, and only when it leaves no doubt: a reply belongs to
        the prompt right before it, and a reply right after another reply of the same turn had no prompt."""
        rows = [(kind, json.loads(body)) for kind, body in self.db.execute(
            "SELECT kind,body FROM cs_events WHERE namespace=? AND thread=? AND turn=? ORDER BY rowid", ident)]
        starts = {event["id"]: event for kind, event in rows if kind == "start"}
        ends = [event for kind, event in rows if kind == "end"]
        order = self.order(ident) if len(starts) > 1 or len(ends) > 1 else None
        found = []
        for end in ends:
            start, verdict = None, "ambiguous_source"
            if end["data"].get("unprompted") is True:
                verdict = "unprompted"  # its producer says so
            elif order is None:
                start = next(iter(starts.values()), None)
                verdict = "paired" if start else "missing_start"
            elif all(row[0] for row in order):
                at = moment(end["time"])
                earlier = [row for row in order if row[0] <= at and row[1] != end["id"]]
                last = max((row[0] for row in earlier), default=None)
                before = [row for row in earlier if row[0] == last]
                if len(before) == 1 and last < at and before[0][3] == ident[2]:
                    start = starts.get(before[0][1])
                    verdict = "paired" if start else "unprompted"
            if start and signals.automated(start):
                start = self.asked(start, order or self.order(ident)) or start
            found.append((end, start, verdict))
        return found

    def revisit(self, target: str, start: dict[str, Any] | None, scored: bytes | None) -> bool:
        """Whether a turn that already settled must be handled again, because its id turned up more than once.

        What was scored on the right prompt stands. What was scored on another one is contradicted, for good."""
        if scored is not None:
            if start is None or json.loads(scored)["source_event_ids"][-2] != start["id"]:
                raise signals.SignalError("ambiguous_source")
            return False
        ids = [target, *([start["id"]] if start else [])]
        state = self.journal.state(self.journal.evaluation_id(target))
        reason = self.db.execute("SELECT reason FROM cs_turns WHERE target=?", (target,)).fetchone()[0]
        if (state is None  # settled before the journal existed
                or any(self.db.execute("SELECT 1 FROM conflicts WHERE id=?", (event_id,)).fetchone() for event_id in ids)):
            return False
        if start is None:
            return reason != "unprompted_reply"
        return reason in ("ambiguous_source", "unprompted_reply") or start["id"] not in state["source"]["event_ids"]

    def admit(self, event: dict[str, Any], ident: tuple[str, str, str], config: dict[str, Any] | None) -> str:
        actor = event["actor"]
        text = lambda value, size: value if isinstance(value, str) and 0 < len(value) <= size else None  # noqa: E731
        return self.journal.admit(event["id"], event_type=event["type"], event_id=event["id"], buckets=config, source={
            "carrier": text(actor.get("cli"), 64), "actor_type": text(actor.get("type"), 64),
            "producer": text(event.get("producer"), 200), "namespace": ident[0], "thread_id": ident[1], "turn_id": ident[2],
            "event_ids": [event["id"]]})

    def stalled(self, event: dict[str, Any], ident: tuple[str, str, str], reason: str) -> Retryable:
        """A completion that cannot even be stored yet still shows up in the journal, with the reason."""
        if event["type"].endswith("completed"):
            with self.db:
                self.journal.settle(self.admit(event, ident, None), "failed", reason, retrying=True)
        return Retryable(reason)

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
            raise self.stalled(event, ident, "source_capacity")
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
                raise self.stalled(event, ident, "config_invalid") from exc
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO sources VALUES(?,?,?)", (event_id, source_body, source_sha))
            self.db.execute("INSERT OR IGNORE INTO cs_events VALUES(?,?,?,?,?,?)", (event_id, *ident, kind, source_body))
            if config is not None:
                self.db.execute("INSERT OR IGNORE INTO cs_turns(target,namespace,thread,turn,config,config_sha,status) VALUES(?,?,?,?,?,?,?)",
                                (event_id, *ident, signals.canonical(config), signals.digest(config), "waiting"))
                self.admit(event, ident, config)
        return outcome, ident

    async def process_pair(self, ident: tuple[str, str, str]) -> None:
        for end, start, verdict in self.pairing(ident):
            await self.process_end(ident, end, start, verdict)

    def overtaken(self, ident: tuple[str, str, str], start_id: str) -> tuple[str, str, str] | None:
        """The other turn whose reply came right after this prompt, when the prompt arrived later than that reply."""
        order = self.order(ident)
        if not all(row[0] for row in order):
            return None
        at = next(row[0] for row in order if row[1] == start_id)
        after = min((row for row in order if row[2] == "end" and row[0] > at), default=None)
        return (*ident[:2], after[3]) if after and after[3] != ident[2] else None

    async def process_end(self, ident: tuple[str, str, str], end: dict[str, Any], start: dict[str, Any] | None,
                          verdict: str) -> None:
        target = end["id"]
        row = self.db.execute("SELECT config,status,excerpt,project,reason FROM cs_turns WHERE target=?", (target,)).fetchone()
        if row is None or row[4] == "source_conflict":
            return  # a changed source is never judged again
        config = json.loads(row[0])
        settled = row[1] in ("done", "gap")
        if settled and verdict == "missing_start":
            return
        if settled and verdict != "ambiguous_source":
            try:
                if not self.revisit(target, start, row[2]):
                    return
            except signals.SignalError:
                verdict = "ambiguous_source"
        elif row[2] is not None and (start is None or json.loads(row[2])["source_event_ids"][-2] != start["id"]):
            # Its prompt changed between two attempts. An answer already given was about the other prompt.
            if self.db.execute("SELECT 1 FROM cs_results WHERE target=? AND probability IS NOT NULL", (target,)).fetchone():
                verdict = "ambiguous_source"
            else:
                row = (*row[:2], None, *row[3:])
                with self.db:
                    self.db.execute("UPDATE cs_turns SET excerpt=NULL WHERE target=?", (target,))
                    self.db.execute("DELETE FROM cs_results WHERE target=?", (target,))
                    self.db.execute("DELETE FROM cs_context_sources WHERE target=?", (target,))
        with self.db:
            if not settled:
                self.admit(end, ident, config)  # again here for a turn left open before the journal existed
            cycle = self.journal.evaluation_id(target)
            if verdict == "ambiguous_source":
                return self.mark_gap(ident, verdict, target)
            if settled:
                self.db.execute("UPDATE cs_turns SET status='waiting',reason=NULL WHERE target=?", (target,))
                self.journal.reopen(cycle)
            if verdict == "missing_start":
                return self.journal.settle(cycle, "waiting", verdict)
        if verdict == "unprompted":
            return await self.skip(cycle, None, end, "unprompted_reply")
        try:
            # Validate current configuration on each pair while retaining the
            # completion's frozen taxonomy for retries and redeliveries.
            signals.load_buckets(self.buckets_dir)
        except signals.SignalError as exc:
            with self.db:
                self.journal.settle(cycle, "failed", "config_invalid", retrying=True)
            raise Retryable("config_invalid") from exc
        prior = None
        prior_source_ids = []
        # The source supplies a causal link, not proof of adjacency.
        cause = start.get("causationid")
        if isinstance(cause, str):
            candidate = self.db.execute("SELECT body,namespace,thread,turn FROM cs_events WHERE id=? AND kind='end'", (cause,)).fetchone()
            if candidate and candidate[1:3] == ident[:2] and candidate[3] != ident[2]:
                prior_end, prior_start, _ = next(p for p in self.pairing(candidate[1:]) if p[0]["id"] == cause)
                if prior_start and not any(self.db.execute("SELECT 1 FROM conflicts WHERE id=?", (e["id"],)).fetchone() for e in (prior_start, prior_end)):
                    try:
                        signals.excerpt_for(prior_start, prior_end)
                        prior = prior_end
                        prior_source_ids = [prior_start['id'], prior_end['id']]
                    except signals.SignalError:
                        pass
        try:
            excerpt = json.loads(row[2]) if row[2] is not None else signals.excerpt_for(start, end, previous=prior)
        except signals.SignalError as exc:
            if prior is None or str(exc) not in {"previous_context_unavailable", "previous_context_identity_conflict", "excerpt_too_large"}:
                return await self.skip(cycle, start, end, str(exc))
            try:
                excerpt = signals.excerpt_for(start, end)
            except signals.SignalError as current_exc:
                return await self.skip(cycle, start, end, str(current_exc))
        if row[2] is None:
            if "prior_reply" in excerpt:
                excerpt["prior_context_kind"] = "causally_linked_completed_turn"
            try:
                project = await asyncio.to_thread(self.project_resolver, target)
            except Retryable:
                self.failure(target, "project_lookup_pending")
                with self.db:
                    self.db.execute("UPDATE cs_turns SET status='failed',reason='project_lookup_pending' WHERE target=?", (target,))
                    self.journal.settle(cycle, "failed", "project_lookup_pending", retrying=True)
                raise
            with self.db:
                self.db.execute("UPDATE cs_turns SET excerpt=?,project=?,status='pending' WHERE target=?", (signals.canonical(excerpt), project, target))
                # A change in any of these must reach this turn, although they belong to other turns.
                elsewhere = ([start["id"]] if start["data"]["turn_id"] != ident[2] else []) + (prior_source_ids if "prior_reply" in excerpt else [])
                self.db.executemany("INSERT OR IGNORE INTO cs_context_sources(target,source_id) VALUES(?,?)", [(target, source_id) for source_id in elsewhere])
        else:
            project = row[3]
        gaps = [] if project else ["project_unavailable"]
        if start.get('actor', {}).get('type') not in ('human', 'operator'):
            gaps.append('author_attribution_unverified')
        if 'prior_reply' not in excerpt:
            gaps.append('prior_context_unavailable')
        if start["data"]["turn_id"] != ident[2]:
            gaps.append('messages_in_between')
        # Both ends of the prior turn count as evidence: a conflict in either one invalidates this cycle.
        context = [source_id for source_id, in self.db.execute("SELECT source_id FROM cs_context_sources WHERE target=? ORDER BY rowid", (target,))]
        with self.db:
            self.journal.update(cycle, source={"project_id": project, "project_state": "resolved" if project else "none",
                                               "event_ids": list(dict.fromkeys([*excerpt["source_event_ids"], *context]))[:16]},
                                input={"sha256": signals.digest(excerpt), "gaps": gaps,
                                       "characters": sum(len(excerpt.get(key, "")) for key in ("prompt", "reply", "prior_reply"))})
        eligible = []
        for bucket in config.values():
            if not bucket["enabled"]:
                continue
            reason = None
            if bucket["context"]["require_prior"] and "prior_reply" not in excerpt:
                reason = "prior_context_unavailable"
            elif bucket["eligibility"]["require_project"] and not project:
                reason = "project_unavailable"
            if reason:
                with self.db:
                    self.db.execute("INSERT OR IGNORE INTO cs_results VALUES(?,?,?,?,?,?)", (target, bucket["id"], signals.digest(bucket), "gap", None, reason))
                    self.journal.result(cycle, bucket["id"], "not_evaluated", reason=reason)
            else:
                eligible.append(bucket)
        # Chunks are cut from the frozen list, so a retry meets the same chunks and skips the ones already stored.
        for index, offset in enumerate(range(0, len(eligible), self.classifier.CHUNK)):
            chunk = eligible[offset:offset + self.classifier.CHUNK]
            if self.db.execute("SELECT 1 FROM cs_results WHERE target=? AND bucket=?", (target, chunk[0]["id"])).fetchone():
                with self.db:
                    self.adopt(cycle, index, chunk, target)
                continue
            await self.classify(cycle, index, chunk, start=start, end=end, excerpt=excerpt, project=project, gaps=gaps)
        with self.db:
            self.db.execute("UPDATE cs_turns SET status='done',reason=NULL WHERE target=?", (target,))
            self.journal.settle(cycle, "completed")

    def adopt(self, cycle: str, index: int, chunk: list[dict[str, Any]], target: str) -> None:
        """Copy answers stored before the journal existed. Their requests were never recorded, so none are claimed."""
        results = self.journal.state(cycle)["results"]
        signal_ids = {json.loads(body)["data"]["bucket_id"]: sid for sid, body in
                      self.db.execute("SELECT id,envelope FROM cs_outbox WHERE target=?", (target,))}
        for bucket in chunk:
            if results[bucket["id"]]["disposition"] == "pending":
                verdict, score, reason = self.db.execute(
                    "SELECT status,probability,reason FROM cs_results WHERE target=? AND bucket=?", (target, bucket["id"])).fetchone()
                self.journal.result(cycle, bucket["id"], verdict, reason=reason, probability=score, chunk_index=index,
                                    signal_id=signal_ids.get(bucket["id"]))

    async def skip(self, cycle: str, start: dict[str, Any] | None, end: dict[str, Any], reason: str) -> None:
        """The turn cannot or must not be evaluated. Its project is still looked up, so the skip can be found by project."""
        try:
            project = await asyncio.to_thread(self.project_resolver, end["id"])
            found = {"project_id": project, "project_state": "resolved" if project else "none"}
        except Retryable:
            found = {}
        with self.db:
            self.db.execute("UPDATE cs_turns SET status='gap',reason=? WHERE target=?", (reason, end["id"]))
            self.journal.update(cycle, source={**found, "event_ids": [event["id"] for event in (start, end) if event]})
            self.journal.settle(cycle, "excluded" if reason in EXCLUDED else "gap", reason)

    async def classify(self, cycle: str, index: int, chunk: list[dict[str, Any]], *, start: dict[str, Any], end: dict[str, Any],
                       excerpt: dict[str, Any], project: str | None, gaps: list[str]) -> None:
        target, ids = end["id"], [b["id"] for b in chunk]
        body = self.classifier.body(excerpt, chunk)
        attempt = self.journal.begin(cycle, chunk_index=index, bucket_ids=ids, model=self.classifier.model, body=body)
        began = time.monotonic()
        elapsed = lambda: round((time.monotonic() - began) * 1000)  # noqa: E731
        try:
            probabilities, reported = await asyncio.to_thread(self.classifier.send, body, ids)
        except Exception as exc:
            code = exc.code if isinstance(exc, signals.ClassifierError) else "internal_error"
            self.failure(target, "classifier_failed")
            with self.db:
                self.journal.finish(attempt, latency_ms=elapsed(), error_code=code, **getattr(exc, "reported", {}))
                for bucket_id in ids:
                    self.journal.result(cycle, bucket_id, "failed", reason=code, chunk_index=index)
                self.db.execute("UPDATE cs_turns SET status='failed',reason='classifier_failed' WHERE target=?", (target,))
                self.journal.settle(cycle, "failed", "classifier_failed", retrying=True)
            raise Retryable("classifier_failed") from exc
        # All result rows and outbox bytes commit together, before input ack.
        with self.db:
            self.journal.finish(attempt, latency_ms=elapsed(), **reported)
            for bucket in chunk:
                score = probabilities[bucket["id"]]
                positive = score >= bucket["threshold"]
                verdict, signal_id = "matched" if positive else "no_match", None
                self.db.execute("INSERT INTO cs_results VALUES(?,?,?,?,?,?)", (target, bucket["id"], signals.digest(bucket), verdict, score, None))
                if positive:
                    envelope = signals.detected_envelope(start=start, completed=end, excerpt=excerpt, bucket=bucket,
                        model=self.classifier.model, score=score, project_id=project,
                        context_complete=True, gaps=gaps, detected_at=utcnow(), request_id=reported.get("request_id"))
                    signal_id = envelope["id"]
                    self.db.execute("INSERT INTO cs_outbox(id,target,envelope) VALUES(?,?,?)", (signal_id, target, signals.canonical(envelope)))
                self.journal.result(cycle, bucket["id"], verdict, probability=score, chunk_index=index, signal_id=signal_id)

    async def publish(self, subject: str, body: bytes, event_id: str) -> None:
        ack = await self.js.publish(subject, body, headers={"Nats-Msg-Id": event_id})
        if ack.stream != self.stream:
            raise RuntimeError("unexpected output stream")

    async def drain_outbox(self) -> None:
        with self.db:
            self.db.execute("UPDATE cs_outbox SET published=-1 WHERE published=0 AND target IN (SELECT target FROM cs_turns WHERE status='gap')")
        try:
            for sid, body in self.db.execute("SELECT id,envelope FROM cs_outbox WHERE published=0 ORDER BY rowid").fetchall():
                validate(json.loads(body))
                await self.publish(self.output_subject, body, sid)
                with self.db:
                    self.db.execute("UPDATE cs_outbox SET published=1 WHERE id=?", (sid,))
            await self.journal.drain(self.publish)
        except Exception as exc:
            self.failure(None, "publish_failed")
            raise Retryable("publish_failed") from exc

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
                if msg.subject == START and (other := self.overtaken(ident, header["id"])):
                    await self.process_pair(other)
            await self.drain_outbox()
            await msg.ack_sync()
        except signals.SignalError as exc:
            self.failure(None, "invalid_source")
            known = msg.subject.replace(".evt.", ".", 1) if msg.subject in (START, END) else None
            with self.db:
                self.journal.reject(msg.data, known, str(exc), readable_id(msg.data))
            await msg.term()
            await self.report()
        except Retryable as exc:
            self.failure(None, str(exc))
            await msg.nak(delay=self.retry_delay)
            await self.report()
        except Exception:
            self.failure(None, "internal_error")
            await msg.nak(delay=self.retry_delay)

    async def report(self) -> None:
        """Say why a message did not go through. If the bus is down too, the revision waits for the next drain."""
        try:
            await self.journal.drain(self.publish)
        except Exception:
            self.failure(None, "publish_failed")

    async def recheck(self) -> None:
        """Handle the turns that `signals.py recheck` queued. Done here, so one process does all the judging."""
        if time.monotonic() < self.recheck_after:
            return
        for ident in self.db.execute("SELECT namespace,thread,turn FROM cs_recheck ORDER BY rowid").fetchall():
            try:
                await self.process_pair(ident)
            except Retryable:
                raise
            except Exception:
                self.failure(None, "recheck_failed")  # one odd turn must not stop the watcher
            with self.db:
                self.db.execute("DELETE FROM cs_recheck WHERE namespace=? AND thread=? AND turn=?", ident)

    async def run(self) -> None:
        from nats.errors import TimeoutError as NatsTimeout
        if self.sub is None:
            raise RuntimeError("bind must be called before run")
        while True:
            try:
                messages = await self.sub.fetch(1, timeout=5)
            except NatsTimeout:
                try:
                    await self.recheck()
                    await self.drain_outbox()
                except Retryable:
                    self.recheck_after = time.monotonic() + self.retry_delay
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
