#!/usr/bin/env python3
"""Private source-bound conversation signals, bucket management and review CLI."""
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
import subprocess
import tomllib
import urllib.error
import urllib.request
import uuid
from typing import Any

sys.path.insert(1, str(Path(__file__).resolve().parents[1] / "evaluations"))
import journal  # noqa: E402

CLASSIFIER_VERSION = "conversation-signals:v1"
ID_NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, "https://33god.dev/conversation-signals/v1")
BUCKET_FIELDS = {"id", "version", "enabled", "description", "instructions", "criteria", "threshold", "context", "eligibility"}
SLUG = re.compile(r"^[a-z][a-z0-9_-]{0,63}$")


class SignalError(Exception):
    pass


canonical, digest = journal.canonical, journal.digest


def parse_source(raw: bytes) -> dict[str, Any]:
    """Reject ambiguous/non-JSON input before storing or inferring over it."""
    def pairs(values):
        result = {}
        for key, value in values:
            if key in result: raise ValueError('duplicate key')
            result[key] = value
        return result
    def constant(_value):
        raise ValueError('non-finite number')
    try:
        value = json.loads(raw.decode('utf-8'), object_pairs_hook=pairs, parse_constant=constant)
        if not isinstance(value, dict): raise ValueError('not an object')
        canonical(value)  # also rejects unpaired surrogates / overflow-to-infinity
        return value
    except (ValueError, UnicodeError, TypeError, RecursionError) as exc:
        raise SignalError('invalid_source') from exc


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
        if len(result) > 256:
            raise SignalError('registry supports at most 256 buckets per worker')
    if not result:
        raise SignalError("no bucket definitions found")
    return result


def signal_id(target: str, bucket: dict[str, Any], excerpt: dict[str, Any], model: str) -> str:
    uuid.UUID(target)
    if not model or len(model) > 128 or "|" in model:
        raise SignalError("invalid classifier model")
    parts = [str(uuid.UUID(target)), bucket["id"], digest(bucket), digest(excerpt), CLASSIFIER_VERSION, model]
    return str(uuid.uuid5(ID_NAMESPACE, canonical(parts).decode('utf-8')))


def detected_envelope(*, start: dict[str, Any], completed: dict[str, Any],
                      excerpt: dict[str, Any], bucket: dict[str, Any], model: str,
                      score: float, project_id: str | None, context_complete: bool,
                      gaps: list[str], detected_at: str, request_id: str | None = None) -> dict[str, Any]:
    """Freeze the schema-bound, metadata-only positive match for the outbox."""
    validate_bucket(bucket)
    if not probability(score) or score < bucket['threshold']:
        raise SignalError('signal_requires_positive_probability')
    namespace, thread, turn = event_identity(completed)
    if event_identity(start)[:2] != (namespace, thread):
        raise SignalError('source_identity_conflict')
    refs = excerpt.get('source_event_ids')
    if not isinstance(refs, list) or completed['id'] not in refs or start['id'] not in refs:
        raise SignalError('missing_source_references')
    if not 1 <= len(refs) <= 16 or len(set(refs)) != len(refs):
        raise SignalError('invalid_source_references')
    for ref in refs:
        uuid.UUID(ref)
    if project_id is not None and (not isinstance(project_id, str) or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}', project_id)):
        raise SignalError('invalid_project')
    if type(context_complete) is not bool or len(gaps) > 16 or len(set(gaps)) != len(gaps) or any(not re.fullmatch(r'[a-z][a-z0-9_]{0,63}', gap) for gap in gaps):
        raise SignalError('invalid_coverage')
    from datetime import datetime
    try:
        parsed = datetime.fromisoformat(detected_at.replace('Z', '+00:00'))
        if parsed.tzinfo is None: raise ValueError()
    except (ValueError, AttributeError) as exc:
        raise SignalError('invalid_detection_time') from exc
    sid = signal_id(completed['id'], bucket, excerpt, model)
    correlation = completed.get('correlationid')
    try:
        correlation = str(uuid.UUID(correlation))
    except (ValueError, TypeError, AttributeError):
        correlation = sid
    data = {'schema_version': 1, 'signal_id': sid, 'bucket_id': bucket['id'],
            'bucket_version': bucket['version'], 'bucket_sha256': digest(bucket),
            'excerpt_sha256': digest(excerpt), 'classifier_version': CLASSIFIER_VERSION,
            'classifier_model': model, 'probability': float(score), 'threshold': bucket['threshold'],
            'project_id': project_id, 'source_namespace': namespace, 'thread_id': thread,
            'turn_id': turn, 'source_event_ids': refs, 'target_event_id': completed['id'],
            'context_complete': context_complete, 'gaps': list(gaps), 'detected_at': detected_at}
    if request_id is not None:
        if not re.fullmatch(r'[a-zA-Z0-9_.:-]{1,128}', request_id):
            raise SignalError('invalid_request_id')
        data['request_id'] = request_id
    event_type = 'bloodbank.conversation.signal.detected'
    return {'specversion': '1.0', 'id': sid, 'source': 'urn:33god:service:conversation-signals',
            'type': event_type, 'subject': 'bloodbank.evt.conversation.signal.detected',
            'time': detected_at, 'datacontenttype': 'application/json',
            'dataschema': f'apicurio://holyfields/{event_type}/versions/1',
            'correlationid': correlation, 'causationid': completed['id'],
            'producer': 'conversation-signals', 'service': 'conversation-signals',
            'domain': 'conversation', 'schemaref': event_type + '.v1', 'kind': 'event',
            'actor': {'type': 'service', 'agent_id': 'bloodbank.service.conversation-signals'},
            'ordering_key': 'conversation_signal:' + thread, **source_project(completed), 'data': data}


def source_project(event: dict[str, Any]) -> dict[str, str]:
    """The project the turn itself names (BB-131): copied, both fields or neither, never resolved again."""
    project, kind = event.get('project'), event.get('project_kind')
    if isinstance(project, str) and project and isinstance(kind, str) and kind:
        return {'project': project, 'project_kind': kind}
    return {}


def event_identity(event: dict[str, Any]) -> tuple[str, str, str]:
    data, actor = event.get("data"), event.get("actor")
    if not isinstance(data, dict) or not isinstance(actor, dict):
        raise SignalError("missing_source_identity")
    source, producer, cli = event.get("source"), event.get("producer"), actor.get("cli")
    if any(not isinstance(s, str) or not s or len(s) > 512 for s in (source, producer, cli, data.get("thread_id"), data.get("turn_id"))):
        raise SignalError("missing_source_identity")
    namespace = hashlib.sha256(canonical([source, producer, cli])).hexdigest()
    return namespace, data["thread_id"], data["turn_id"]


# Openings that a harness writes into the prompt slot. Nobody typed these turns, so they say nothing about the operator.
MACHINE_PROMPTS = ('You are a subagent', '[From session ', '[SYSTEM NOTIFICATION', '<task-notification>', '<agent-message ', '<teammate-message ')


def automated(start: dict[str, Any]) -> bool:
    """Whether a prompt is known to come from a program, not from the operator."""
    sd = start["data"]
    payload = sd.get('payload') if isinstance(sd.get('payload'), dict) else {}
    extra = payload.get('extra') if isinstance(payload.get('extra'), dict) else {}
    prompt = sd.get("prompt_text") or ""
    return (start["actor"].get("type") in ("service", "agent", "automation") or '[crank' in prompt.lower()
            or any(m.get('platform') in {'subagent', 'cron', 'automation'}
                   or m.get('purpose') in {'monitoring', 'scheduled', 'subagent'}
                   or m.get('is_subagent') is True or m.get('parent_session_id') for m in (sd, payload, extra))
            or prompt.lstrip().startswith(MACHINE_PROMPTS))


def excerpt_for(start: dict[str, Any], completed: dict[str, Any], previous: dict[str, Any] | None = None, *, limit: int = 12000) -> dict[str, Any]:
    if start.get("type") != "bloodbank.conversation.turn.started" or completed.get("type") != "bloodbank.conversation.turn.completed":
        raise SignalError("wrong_event_type")
    if event_identity(start)[:2] != event_identity(completed)[:2]:  # which turn answers which is the runtime's to prove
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
    if automated(start) or '[crank' in reply.lower():
        raise SignalError("automation_excluded")
    result = {"source_event_ids": [start["id"], completed["id"]], "prompt": prompt, "reply": reply}
    if previous is not None:
        if not isinstance(previous, dict) or previous.get('type') != 'bloodbank.conversation.turn.completed':
            raise SignalError('previous_context_unavailable')
        previous_identity = event_identity(previous)
        if previous_identity[:2] != event_identity(start)[:2] or previous_identity[2] == event_identity(start)[2]:
            raise SignalError('previous_context_identity_conflict')
        previous_reply = previous['data'].get('reply_text')
        if (previous['data'].get('outcome') != 'completed' or previous['data'].get('reply_truncated')
                or not isinstance(previous_reply, str) or not previous_reply.strip()):
            raise SignalError('previous_context_unavailable')
        try:
            uuid.UUID(previous['id'])
        except (KeyError, TypeError, ValueError) as exc:
            raise SignalError('previous_context_unavailable') from exc
        if len(prompt) + len(reply) + len(previous_reply) > limit:
            raise SignalError('excerpt_too_large')
        # The runtime proves adjacency from its per-thread source sequence;
        # this function verifies identity, never chooses a prior event by time.
        result['prior_reply'] = previous_reply
        result['source_event_ids'].insert(0, previous['id'])
    return result


def resolve_jev_key() -> str:
    """Resolve the existing ingress credential in memory; never persist or log it."""
    if os.environ.get('JEV_API_KEY', '').strip():
        return os.environ['JEV_API_KEY'].strip()
    reference = os.environ.get('JEV_API_KEY_REF')
    host = Path.home() / '.config/33god/host.env'
    if not reference and host.is_file():
        for line in host.read_text().splitlines():
            if line.startswith('JEV_API_KEY_REF='):
                reference = line.split('=', 1)[1].strip().strip('\"').strip("'")
                break
    if not reference or not reference.startswith('op://DeLoSecrets/'):
        raise SignalError('Jev ingress key reference unavailable')
    result = subprocess.run(['op', 'read', reference], capture_output=True, text=True, timeout=15)
    if result.returncode or not result.stdout.strip():
        raise SignalError('Jev ingress key could not be resolved')
    return result.stdout.strip()


class ClassifierError(SignalError):
    """A failed request: a safe code, plus whatever the provider still reported about it."""
    def __init__(self, code: str, **reported: Any):
        super().__init__(code)
        self.code, self.reported = code, reported


class Jev:
    CHUNK = 25  # the provider's limit on questions per request

    def __init__(self, key: str, model: str = "jev-latest", url: str = "https://jev.delo.sh/typesafe/v1/systemone", timeout: float = 20):
        if not key:
            raise SignalError("Jev key unavailable")
        self.key, self.model, self.url, self.timeout = key, model, url, timeout

    def body(self, excerpt: dict[str, Any], buckets: list[dict[str, Any]]) -> bytes:
        """The exact bytes one request sends. The caller journals them before sending."""
        if not 1 <= len(buckets) <= self.CHUNK:
            raise SignalError("invalid chunk size")
        questions = {b["id"]: {"type": "noul", "instructions": b["instructions"], "criteria": b["criteria"]} for b in buckets}
        return canonical({"model": self.model, "state": {"conversation": excerpt}, "questions": questions})

    def send(self, body: bytes, bucket_ids: list[str]) -> tuple[dict[str, float], dict[str, Any]]:
        """Return the probabilities and what the provider reported (request id, model, tokens; None when it did not)."""
        request = urllib.request.Request(self.url, data=body, headers={"Authorization": "Bearer " + self.key, "Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                request_id = response.headers.get("X-Typesafe-Request-Id")
                raw = response.read()
        except urllib.error.HTTPError as exc:
            raise ClassifierError(f"http_{exc.code}", request_id=_token(exc.headers.get("X-Typesafe-Request-Id") if exc.headers else None)) from exc
        except (urllib.error.URLError, OSError) as exc:
            late = isinstance(exc, TimeoutError) or isinstance(getattr(exc, "reason", None), TimeoutError)
            raise ClassifierError("timeout" if late else "connection_failed") from exc
        reported = {"request_id": _token(request_id)}
        try:
            value = json.loads(raw)
        except ValueError as exc:
            raise ClassifierError("malformed_response", **reported) from exc
        if not isinstance(value, dict):
            raise ClassifierError("malformed_response", **reported)
        usage = value.get("usage") if isinstance(value.get("usage"), dict) else {}
        reported |= {"returned_model": _token(value.get("model")),
                     **{key: usage[key] if type(usage.get(key)) is int and usage[key] >= 0 else None for key in ("input_tokens", "output_tokens")}}
        if value.get("error") or value.get("errors"):
            raise ClassifierError("provider_error", **reported)
        answers = value.get("answers") if isinstance(value.get("answers"), dict) else {}
        probabilities = {}
        for bucket_id in bucket_ids:
            item = answers.get(bucket_id)
            if not isinstance(item, dict) or item.get('error') or item.get('errors') or item.get("type") != "noul" or not probability(item.get("noul")):
                raise ClassifierError("malformed_answer", **reported)
            probabilities[bucket_id] = float(item["noul"])
        return probabilities, reported


def _token(value: Any) -> str | None:
    return value if isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", value) else None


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
    parser = argparse.ArgumentParser(description="Configurable Jev conversation signals")
    parser.add_argument("--buckets", type=Path, default=Path(__file__).parent / "buckets")
    parser.add_argument("--state", type=Path, default=Path.home() / '.local/state/33god/conversation-signals/state.db')
    parser.add_argument("--base-url", default=os.environ.get('CANDYSTORE_URL', 'http://127.0.0.1:8683'))
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("list")
    sub.add_parser("validate")
    add = sub.add_parser('add'); add.add_argument('definition', type=Path)
    sub.add_parser('run')
    sub.add_parser('status')
    sub.add_parser('recheck', help='judge again the recorded turns that were skipped; the running watcher does the work')
    evidence = sub.add_parser('evidence', help='private terminal-only source evidence; never publish by default')
    evidence.add_argument('signal_id')
    sub.add_parser('reload', help='validate updated definitions; running worker loads them atomically on next pair')
    view = sub.add_parser('detections'); view.add_argument('--bucket'); view.add_argument('--limit', type=int, default=100)
    report = sub.add_parser('review'); report.add_argument('--bucket'); report.add_argument('--limit', type=int, default=100); report.add_argument('--output', required=True)
    probe = sub.add_parser('classify'); probe.add_argument('excerpt', type=Path)
    args = parser.parse_args()
    try:
        buckets = load_buckets(args.buckets)
        if args.command == "list":
            result = [{**b, "sha256": digest(b)} for b in buckets.values()]
        elif args.command in {'validate', 'reload'}:
            result = {'valid': True, 'buckets': len(buckets), 'enabled': sum(b['enabled'] for b in buckets.values()), 'reload': 'next_pair_after_atomic_validation'}
        elif args.command == 'add':
            bucket = validate_bucket(tomllib.loads(args.definition.read_text()))
            if bucket['id'] in buckets: raise SignalError('bucket already exists; edit its definition and reload')
            path = args.buckets / (bucket['id'] + '.toml')
            with path.open('xb') as stream: stream.write(args.definition.read_bytes())
            result = {'added': bucket['id'], 'sha256': digest(bucket)}
        elif args.command == 'run':
            import asyncio
            import runtime
            asyncio.run(runtime.run(args.state, args.buckets, args.base_url))
            return 0
        elif args.command == 'evidence':
            sid = str(uuid.UUID(args.signal_id))
            con = sqlite3.connect(f'file:{args.state}?mode=ro', uri=True)
            try:
                row = con.execute('SELECT o.envelope,t.excerpt,t.status,t.reason FROM cs_outbox o JOIN cs_turns t ON t.target=o.target WHERE o.id=?', (sid,)).fetchone()
                if not row: raise SignalError('signal not in private local ledger')
                result = {'signal': json.loads(row[0]), 'private_excerpt': json.loads(row[1]),
                          'current_source_status': row[2], 'reason': row[3], 'public_by_default': False}
            finally: con.close()
        elif args.command == 'recheck':
            if not args.state.is_file(): raise SignalError('watcher state not created')
            con = sqlite3.connect(args.state, timeout=30)
            try:
                with con:
                    # Only turns the journal holds: older ones were never on the page, and stay out of it.
                    queued = con.execute("INSERT OR IGNORE INTO cs_recheck SELECT DISTINCT namespace,thread,turn FROM cs_turns "
                                         "WHERE status='gap' AND target IN (SELECT trigger_key FROM ej_runs)").rowcount
                result = {'queued': queued, 'waiting': con.execute('SELECT count(*) FROM cs_recheck').fetchone()[0]}
            finally: con.close()
        elif args.command == 'status':
            if not args.state.is_file(): raise SignalError('watcher state not created')
            con = sqlite3.connect(f'file:{args.state}?mode=ro', uri=True)
            try:
                result = {'turns': dict(con.execute('SELECT status,count(*) FROM cs_turns GROUP BY status')),
                          'results': dict(con.execute('SELECT status,count(*) FROM cs_results GROUP BY status')),
                          'gaps': dict(con.execute("SELECT reason,count(*) FROM cs_turns WHERE reason IS NOT NULL GROUP BY reason")),
                          'failures': dict(con.execute('SELECT code,count(*) FROM cs_failures GROUP BY code')),
                          'pending_outputs': con.execute('SELECT count(*) FROM cs_outbox WHERE published=0').fetchone()[0],
                          'conflicts': con.execute('SELECT count(*) FROM conflicts').fetchone()[0],
                          'sources': con.execute('SELECT count(*) FROM sources').fetchone()[0],
                          'incomplete_pairs': con.execute("SELECT count(*) FROM (SELECT namespace,thread,turn FROM cs_events GROUP BY namespace,thread,turn HAVING count(DISTINCT kind)<2 EXCEPT SELECT namespace,thread,turn FROM cs_turns WHERE reason='unprompted_reply')").fetchone()[0],
                          'journal': journal.journal_status(con),
                          'source_cap': int(os.environ.get('CONVERSATION_SIGNALS_MAX_SOURCES', '2000000'))}
            finally: con.close()
        elif args.command in {'detections', 'review'}:
            import review
            result = review.query_signals(args.base_url, args.bucket, args.limit)
            if args.command == 'review': result = review.render(result, args.output)
        else:
            excerpt = json.loads(args.excerpt.read_text())
            enabled = [b for b in buckets.values() if b['enabled']]
            classifier = Jev(resolve_jev_key(), model=os.environ.get('JEV_MODEL', 'jev-latest'), url=os.environ.get('JEV_URL', 'https://jev.delo.sh/typesafe/v1/systemone'))
            probabilities = {}
            for offset in range(0, len(enabled), classifier.CHUNK):
                current = enabled[offset:offset + classifier.CHUNK]
                probabilities |= classifier.send(classifier.body(excerpt, current), [b['id'] for b in current])[0]
            result = {'probabilities': probabilities, 'published': False}
        print(json.dumps(result, indent=2))
        return 0
    except (SignalError, ValueError, OSError, subprocess.SubprocessError) as exc:
        print(f"conversation-signals: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
