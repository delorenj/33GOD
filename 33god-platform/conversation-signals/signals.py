#!/usr/bin/env python3
"""Private, source-bound conversation-signal primitives.

This module does not start a consumer or publish events. See README for the
remaining integration work before enabling it as a service.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import sys
import tomllib
import urllib.error
import urllib.request
import uuid
from typing import Any

CLASSIFIER_VERSION = "conversation-signals:v1"
ID_NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, "https://33god.dev/conversation-signals/v1")
BUCKET_FIELDS = {"id", "version", "enabled", "description", "instructions", "criteria", "threshold", "context", "eligibility"}
SLUG = re.compile(r"^[a-z][a-z0-9_-]{0,63}$")


class SignalError(Exception):
    pass


def canonical(obj: Any) -> bytes:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def digest(obj: Any) -> str:
    return hashlib.sha256(canonical(obj)).hexdigest()


def probability(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and 0 <= value <= 1


def validate_bucket(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict) or set(value) != BUCKET_FIELDS:
        raise SignalError("bucket fields must be exactly: " + ", ".join(sorted(BUCKET_FIELDS)))
    if not isinstance(value["id"], str) or not SLUG.fullmatch(value["id"]):
        raise SignalError("invalid bucket id")
    for key, maximum in (("version", 64), ("description", 1000), ("instructions", 4000)):
        if not isinstance(value[key], str) or not value[key].strip() or len(value[key]) > maximum:
            raise SignalError(f"invalid bucket {key}")
    if type(value["enabled"]) is not bool or not probability(value["threshold"]):
        raise SignalError("invalid enabled or threshold")
    criteria = value["criteria"]
    if not isinstance(criteria, dict) or set(criteria) != {"true", "false"} or any(not isinstance(v, str) or not v.strip() or len(v) > 2000 for v in criteria.values()):
        raise SignalError("criteria must contain nonempty true and false strings")
    context = value["context"]
    if not isinstance(context, dict) or set(context) != {"require_prior"} or type(context["require_prior"]) is not bool:
        raise SignalError("context must contain boolean require_prior")
    eligibility = value["eligibility"]
    if not isinstance(eligibility, dict) or set(eligibility) != {"require_project"} or type(eligibility["require_project"]) is not bool:
        raise SignalError("eligibility must contain boolean require_project")
    return value


def load_buckets(directory: Path) -> dict[str, dict[str, Any]]:
    """Load all or fail: callers may atomically replace their active snapshot."""
    result = {}
    for path in sorted(directory.glob("*.toml")):
        try:
            with path.open("rb") as stream:
                bucket = validate_bucket(tomllib.load(stream))
        except (OSError, tomllib.TOMLDecodeError, SignalError) as exc:
            raise SignalError(f"{path.name}: {exc}") from exc
        if bucket["id"] in result:
            raise SignalError(f"duplicate bucket id: {bucket['id']}")
        result[bucket["id"]] = bucket
    if not result:
        raise SignalError("no bucket definitions found")
    return result


def signal_id(target: str, bucket: dict[str, Any], excerpt: dict[str, Any], model: str) -> str:
    uuid.UUID(target)
    if not model or len(model) > 128 or "|" in model:
        raise SignalError("invalid classifier model")
    parts = [target, bucket["id"], digest(bucket), digest(excerpt), CLASSIFIER_VERSION, model]
    return str(uuid.uuid5(ID_NAMESPACE, "|".join(parts)))


def event_identity(event: dict[str, Any]) -> tuple[str, str, str]:
    data, actor = event.get("data"), event.get("actor")
    if not isinstance(data, dict) or not isinstance(actor, dict):
        raise SignalError("missing_source_identity")
    source, producer, cli = event.get("source"), event.get("producer"), actor.get("cli")
    if any(not isinstance(s, str) or not s or len(s) > 512 for s in (source, producer, cli, data.get("thread_id"), data.get("turn_id"))):
        raise SignalError("missing_source_identity")
    namespace = hashlib.sha256(canonical([source, producer, cli])).hexdigest()
    return namespace, data["thread_id"], data["turn_id"]


def excerpt_for(start: dict[str, Any], completed: dict[str, Any], previous: dict[str, Any] | None = None, *, limit: int = 12000) -> dict[str, Any]:
    if start.get("type") != "bloodbank.conversation.turn.started" or completed.get("type") != "bloodbank.conversation.turn.completed":
        raise SignalError("wrong_event_type")
    if event_identity(start) != event_identity(completed):
        raise SignalError("source_identity_conflict")
    for event in (start, completed):
        try:
            uuid.UUID(event["id"])
        except (KeyError, ValueError, TypeError, AttributeError) as exc:
            raise SignalError("invalid_source_id") from exc
    sd, cd = start["data"], completed["data"]
    if cd.get("outcome") != "completed":
        raise SignalError("turn_not_completed")
    prompt, reply = sd.get("prompt_text"), cd.get("reply_text")
    if not isinstance(prompt, str) or not prompt.strip() or not isinstance(reply, str) or not reply.strip():
        raise SignalError("missing_content")
    if sd.get("prompt_truncated") or cd.get("reply_truncated"):
        raise SignalError("source_truncated")
    if len(prompt) + len(reply) > limit:
        raise SignalError("excerpt_too_large")
    actor = start["actor"]
    if actor.get("type") in ("service", "agent", "automation") or any(token in prompt.lower() for token in ("[crank]", "[crank relay]")):
        raise SignalError("automation_excluded")
    result = {"source_event_ids": [start["id"], completed["id"]], "prompt": prompt, "reply": reply}
    if previous is not None:
        # The caller must supply a separately verified previous turn, never infer
        # a relationship from timestamps. Deliberately not implemented yet.
        raise SignalError("previous_context_unavailable")
    return result


class Jev:
    def __init__(self, key: str, model: str = "jev-1.13.0", url: str = "https://jev.delo.sh/typesafe/v1/systemone", timeout: float = 20):
        if not key:
            raise SignalError("Jev key unavailable")
        self.key, self.model, self.url, self.timeout = key, model, url, timeout

    def decide(self, excerpt: dict[str, Any], buckets: list[dict[str, Any]], chunk: int = 25) -> dict[str, float]:
        if not 1 <= chunk <= 25:
            raise SignalError("invalid chunk size")
        answers = {}
        for offset in range(0, len(buckets), chunk):
            current = buckets[offset:offset + chunk]
            questions = {b["id"]: {"type": "noul", "instructions": b["instructions"], "criteria": b["criteria"]} for b in current}
            payload = canonical({"model": self.model, "state": {"conversation": excerpt}, "questions": questions})
            request = urllib.request.Request(self.url, data=payload, headers={"Authorization": "Bearer " + self.key, "Content-Type": "application/json"}, method="POST")
            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    body = json.load(response)
            except (urllib.error.URLError, OSError, ValueError) as exc:
                raise SignalError(f"Jev request failed ({type(exc).__name__})") from exc
            raw = body.get("answers") if isinstance(body, dict) else None
            if not isinstance(raw, dict):
                raise SignalError("Jev returned malformed answers")
            for b in current:
                item = raw.get(b["id"])
                if not isinstance(item, dict) or item.get("type") != "noul" or not probability(item.get("noul")):
                    raise SignalError("Jev returned malformed probability for " + b["id"])
                answers[b["id"]] = float(item["noul"])
        return answers


class Ledger:
    """Private ledger. Conflicts are recorded, never replace original bytes."""
    def __init__(self, path: Path):
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd = os.open(path, os.O_CREAT | os.O_RDWR, 0o600)
        os.close(fd)
        os.chmod(path, 0o600)
        self.db = sqlite3.connect(path)
        self.db.executescript("""
          CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, body BLOB NOT NULL, sha TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS conflicts(id TEXT NOT NULL, sha TEXT NOT NULL, body BLOB NOT NULL, UNIQUE(id,sha));
          CREATE TABLE IF NOT EXISTS results(key TEXT PRIMARY KEY, status TEXT NOT NULL, body BLOB NOT NULL);
        """)
        self.db.commit()

    def source(self, event: dict[str, Any]) -> str:
        event_id = str(uuid.UUID(event["id"]))
        body = canonical(event)
        sha = hashlib.sha256(body).hexdigest()
        row = self.db.execute("SELECT sha FROM sources WHERE id=?", (event_id,)).fetchone()
        with self.db:
            if row and row[0] != sha:
                self.db.execute("INSERT OR IGNORE INTO conflicts VALUES (?,?,?)", (event_id, sha, body))
                return "conflict"
            if row:
                return "duplicate"
            self.db.execute("INSERT INTO sources VALUES (?,?,?)", (event_id, body, sha))
        return "inserted"

    def put_result(self, key: str, status: str, body: dict[str, Any]) -> None:
        if status not in {"matched", "no_match", "gap", "failed"}:
            raise SignalError("invalid result status")
        encoded = canonical(body)
        row = self.db.execute("SELECT status,body FROM results WHERE key=?", (key,)).fetchone()
        if row and (row[0] != status or row[1] != encoded):
            raise SignalError("result conflict")
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO results VALUES (?,?,?)", (key, status, encoded))


def main() -> int:
    parser = argparse.ArgumentParser(description="Conversation signal bucket registry (worker integration pending)")
    parser.add_argument("--buckets", type=Path, default=Path(__file__).parent / "buckets")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("list")
    sub.add_parser("validate")
    args = parser.parse_args()
    try:
        buckets = load_buckets(args.buckets)
        if args.command == "list":
            print(json.dumps([{**b, "sha256": digest(b)} for b in buckets.values()], indent=2))
        else:
            print(f"valid: {len(buckets)} buckets")
        return 0
    except SignalError as exc:
        print(f"conversation-signals: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
