import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
import urllib.error
from unittest.mock import patch
import uuid

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("signals", ROOT / "signals.py")
s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)


def pair():
    common = {"source": "urn:test", "producer": "test", "actor": {"type": "human", "cli": "example"}}
    return (
        {**common, "id": str(uuid.uuid4()), "type": "bloodbank.conversation.turn.started", "data": {"thread_id": "thread", "turn_id": "turn", "prompt_text": "Why this approach?"}},
        {**common, "id": str(uuid.uuid4()), "type": "bloodbank.conversation.turn.completed", "data": {"thread_id": "thread", "turn_id": "turn", "reply_text": "It is simple.", "outcome": "completed"}},
    )


class BucketTests(unittest.TestCase):
    def test_registry_and_unknown_fields(self):
        buckets = s.load_buckets(ROOT / "buckets")
        self.assertEqual([k for k, b in buckets.items() if b["enabled"]], ["pushback"])
        bad = {**buckets["pushback"], "handler": "arbitrary"}
        with self.assertRaises(s.SignalError):
            s.validate_bucket(bad)
        for threshold in (True, float("nan"), 2):
            with self.assertRaises(s.SignalError):
                s.validate_bucket({**buckets["pushback"], "threshold": threshold})

    def test_fourth_bucket_and_fingerprint(self):
        with tempfile.TemporaryDirectory() as td:
            source = (ROOT / "buckets" / "pushback.toml").read_text()
            path = Path(td) / "new.toml"
            path.write_text(source.replace('id = "pushback"', 'id = "new"'))
            loaded = s.load_buckets(Path(td))["new"]
            before = s.digest(loaded)
            path.write_text(path.read_text().replace('threshold = 0.7', 'threshold = 0.8'))
            self.assertNotEqual(before, s.digest(s.load_buckets(Path(td))["new"]))


class SourceTests(unittest.TestCase):
    def test_strict_source_json(self):
        self.assertEqual(s.parse_source(b'{"x":1}'), {'x': 1})
        for raw in (b'{"x":1,"x":2}', b'{"x":NaN}', b'{"x":1e999}',
                    b'{"x":"\\ud800"}', '{"x":1}'.encode('utf-16'), b'\xff', b'[]'):
            with self.subTest(raw=raw), self.assertRaises(s.SignalError):
                s.parse_source(raw)

    def test_identity_and_content_gaps(self):
        start, end = pair()
        excerpt = s.excerpt_for(start, end)
        self.assertEqual(excerpt["source_event_ids"], [start["id"], end["id"]])
        for mutation, error in (({"thread_id": "other"}, "source_identity_conflict"), ({"reply_text": None}, "missing_content"), ({"reply_truncated": True}, "source_truncated")):
            bad = copy.deepcopy(end)
            bad["data"].update(mutation)
            with self.assertRaisesRegex(s.SignalError, error):
                s.excerpt_for(start, bad)
        with self.assertRaisesRegex(s.SignalError, "previous_context_unavailable"):
            s.excerpt_for(start, end, {})

    def test_previous_context_and_automation_exclusions(self):
        start, end = pair()
        prior = copy.deepcopy(end)
        prior['id'] = str(uuid.uuid4())
        prior['data']['turn_id'] = 'previous-turn'
        prior['data']['reply_text'] = 'I recommend a manual verification queue.'
        result = s.excerpt_for(start, end, prior)
        self.assertEqual(result['source_event_ids'][0], prior['id'])
        self.assertEqual(result['prior_reply'], prior['data']['reply_text'])
        for data in ({'prompt_text': '[crank] continue'}, {'platform': 'subagent'},
                     {'payload': {'extra': {'platform': 'cron'}}}):
            bad = copy.deepcopy(start)
            bad['data'].update(data)
            with self.assertRaisesRegex(s.SignalError, 'automation_excluded'):
                s.excerpt_for(bad, end)

    def test_stable_id_and_revisions(self):
        start, end = pair()
        excerpt = s.excerpt_for(start, end)
        bucket = s.load_buckets(ROOT / "buckets")["pushback"]
        one = s.signal_id(end["id"], bucket, excerpt, "model")
        self.assertEqual(one, s.signal_id(end["id"], bucket, excerpt, "model"))
        self.assertNotEqual(one, s.signal_id(end["id"], {**bucket, "version": "2"}, excerpt, "model"))

    def test_a_signal_names_the_project_its_turn_names(self):
        start, end = pair()
        bucket = s.load_buckets(ROOT / "buckets")["pushback"]
        both = {"project": "bb", "project_kind": "project"}
        for given, expected in ((both, both), ({}, {}), ({"project": "bb"}, {}),
                                ({"project": None, "project_kind": None}, {})):
            with self.subTest(given=given):
                event = s.detected_envelope(
                    start=start, completed={**end, **given}, excerpt=s.excerpt_for(start, end), bucket=bucket,
                    model="model", score=1.0, project_id=None, context_complete=True, gaps=[],
                    detected_at="2027-01-01T12:00:00Z")
                self.assertEqual({key: event[key] for key in both if key in event}, expected)

    def test_ledger_duplicate_conflict_and_mode(self):
        with tempfile.TemporaryDirectory() as td:
            ledger = s.Ledger(Path(td) / "state.db")
            event, _ = pair()
            self.assertEqual(ledger.source(event), "inserted")
            self.assertEqual(ledger.source(event), "duplicate")
            self.assertEqual(ledger.source({**event, "producer": "other"}), "conflict")
            self.assertEqual(ledger.db.execute("SELECT count(*) FROM conflicts").fetchone()[0], 1)
            self.assertEqual(os.stat(Path(td) / "state.db").st_mode & 0o777, 0o600)
            ledger.put_result("x", "no_match", {})
            with self.assertRaises(s.SignalError):
                ledger.put_result("x", "matched", {})


class JevTests(unittest.TestCase):
    def send(self, answer, ids=("pushback",)):
        class Response:
            headers = {"X-Typesafe-Request-Id": "req-1"}
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self): return answer if isinstance(answer, bytes) else json.dumps(answer).encode()
        with patch.object(s.urllib.request, "urlopen", side_effect=answer if isinstance(answer, Exception) else None, return_value=Response()):
            return s.Jev("secret").send(b"{}", list(ids))

    def test_answers_and_what_the_provider_reported(self):
        answers = {"pushback": {"type": "noul", "noul": 0.8}, "dependency": {"type": "noul", "noul": 0.9}}
        probabilities, reported = self.send({"model": "jev-1", "answers": answers, "usage": {"input_tokens": 9, "output_tokens": 0}}, answers)
        self.assertEqual(probabilities, {"pushback": 0.8, "dependency": 0.9})
        self.assertEqual(reported, {"request_id": "req-1", "returned_model": "jev-1", "input_tokens": 9, "output_tokens": 0})
        self.assertIsNone(self.send({"answers": answers})[1]["input_tokens"])

    def test_failures_have_safe_codes_and_keep_reported_usage(self):
        usage = {"usage": {"input_tokens": 9, "output_tokens": 1}}
        good = {"pushback": {"type": "noul", "noul": 0}}
        for answer, code, tokens in (
                ({**usage, "answers": {"pushback": {"type": "noul", "noul": True}}}, "malformed_answer", 9),
                ({**usage, "answers": {"pushback": {"error": "private", "type": "noul", "noul": 0}}}, "malformed_answer", 9),
                ({**usage, "answers": {}}, "malformed_answer", 9), ({**usage, "error": "private", "answers": good}, "provider_error", 9),
                (b"<html>private", "malformed_response", None), (b"[]", "malformed_response", None),
                (TimeoutError(), "timeout", None), (urllib.error.URLError(TimeoutError()), "timeout", None),
                (urllib.error.URLError("private"), "connection_failed", None),
                (urllib.error.HTTPError("url", 429, "private", None, None), "http_429", None)):
            with self.subTest(code=code, answer=answer), self.assertRaises(s.ClassifierError) as caught:
                self.send(answer)
            self.assertEqual((str(caught.exception), caught.exception.reported.get("input_tokens")), (code, tokens))

    def test_body_is_bounded(self):
        bucket = s.load_buckets(ROOT / "buckets")["pushback"]
        self.assertIn("pushback", json.loads(s.Jev("secret").body({"prompt": "x"}, [bucket]))["questions"])
        with self.assertRaises(s.SignalError):
            s.Jev("secret").body({}, [bucket] * 26)


if __name__ == "__main__":
    unittest.main()
