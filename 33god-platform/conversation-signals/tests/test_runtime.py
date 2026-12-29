import asyncio
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import uuid
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import runtime
import signals


def pair(turn="turn", prompt="private source text"):
    base = {"source": "urn:test", "producer": "fixture", "actor": {"type": "operator", "cli": "test"}}
    a = {**base, "id": str(uuid.uuid4()), "type": "bloodbank.conversation.turn.started", "data": {"thread_id": "t", "turn_id": turn, "prompt_text": prompt}}
    b = {**base, "id": str(uuid.uuid4()), "type": "bloodbank.conversation.turn.completed", "data": {"thread_id": "t", "turn_id": turn, "reply_text": "private reply", "outcome": "completed"}}
    return a, b


class FakeJev:
    model = "test-model"
    def __init__(self, value=.9):
        self.value, self.calls = value, 0
    def decide(self, excerpt, buckets):
        self.calls += 1
        if isinstance(self.value, Exception):
            raise self.value
        return {b["id"]: self.value for b in buckets}


class RuntimeTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.buckets = self.root / "buckets"
        shutil.copytree(ROOT / "buckets", self.buckets)
        self.jev = FakeJev()
        self.worker = self.make_worker()
        self.addCleanup(lambda: self.worker.db.close())

    def make_worker(self):
        return runtime.Worker(db_path=self.root / "state.db", buckets_dir=self.buckets,
            classifier=self.jev, stream="TEST", durable="test", project_resolver=lambda _: None)

    async def test_out_of_order_duplicate_restart_and_conflict(self):
        a, b = pair()
        _, identity = self.worker.ingest(signals.canonical(b))
        await self.worker.process_pair(identity)
        self.assertEqual(self.worker.status()["turns"], {"waiting": 1})
        self.worker.ingest(signals.canonical(a))
        await self.worker.process_pair(identity)
        await self.worker.process_pair(identity)
        self.assertEqual(self.jev.calls, 1)
        self.assertEqual(self.worker.status()["pending_outputs"], 1)
        self.worker.db.close()
        self.worker = self.make_worker()
        await self.worker.process_pair(identity)
        self.assertEqual(self.jev.calls, 1)
        changed = dict(a, producer="changed")
        self.assertEqual(self.worker.ingest(signals.canonical(changed))[0], "conflict")
        self.assertEqual(self.worker.status()["conflicts"], 1)
        self.assertEqual((self.root / "state.db").stat().st_mode & 0o777, 0o600)

    async def test_failure_retries_frozen_taxonomy(self):
        a, b = pair()
        self.worker.ingest(signals.canonical(a))
        _, identity = self.worker.ingest(signals.canonical(b))
        self.jev.value = RuntimeError("sensitive")
        with self.assertRaises(runtime.Retryable):
            await self.worker.process_pair(identity)
        self.assertEqual(self.worker.status()["turns"], {"failed": 1})
        path = self.buckets / "pushback.toml"
        path.write_text(path.read_text().replace("threshold = 0.7", "threshold = 0.95"))
        self.jev.value = .8
        await self.worker.process_pair(identity)
        self.assertEqual(self.worker.status()["results"], {"matched": 1})
        self.assertEqual(self.jev.calls, 2)

    async def test_partial_chunk_failure_keeps_successes_for_retry(self):
        template = (self.buckets / 'pushback.toml').read_text()
        for i in range(26):
            (self.buckets / f'extra{i}.toml').write_text(template.replace('id = "pushback"', f'id = "extra{i}"'))
        class PartialJev:
            model = 'test-model'
            def __init__(self): self.calls = []
            def decide(self, excerpt, buckets):
                self.calls.append([b['id'] for b in buckets])
                if len(self.calls) == 2: raise RuntimeError('private error')
                return {b['id']: .1 for b in buckets}
        classifier = PartialJev()
        self.worker.classifier = classifier
        a, b = pair()
        self.worker.ingest(signals.canonical(a))
        _, ident = self.worker.ingest(signals.canonical(b))
        with self.assertRaises(runtime.Retryable):
            await self.worker.process_pair(ident)
        self.assertEqual(self.worker.status()['results'], {'no_match': 25})
        await self.worker.process_pair(ident)
        self.assertEqual([len(call) for call in classifier.calls], [25, 2, 2])
        self.assertEqual(self.worker.status()['results'], {'no_match': 27})

    async def test_no_match_and_prior_gap(self):
        path = self.buckets / "dependency.toml"
        path.write_text(path.read_text().replace("enabled = false", "enabled = true").replace("require_prior = false", "require_prior = true"))
        a, b = pair()
        self.worker.ingest(signals.canonical(a))
        _, ident = self.worker.ingest(signals.canonical(b))
        self.jev.value = .1
        await self.worker.process_pair(ident)
        self.assertEqual(self.worker.status()["results"], {"gap": 1, "no_match": 1})

    async def test_invalid_config_does_not_freeze_or_ack_completion(self):
        a, b = pair()
        self.worker.ingest(signals.canonical(a))
        path = self.buckets / "pushback.toml"
        original = path.read_text()
        path.write_text("not valid TOML = [")
        with self.assertRaises(runtime.Retryable):
            self.worker.ingest(signals.canonical(b))
        self.assertIsNone(self.worker.db.execute("SELECT id FROM sources WHERE id=?", (b["id"],)).fetchone())
        path.write_text(original)
        self.assertEqual(self.worker.ingest(signals.canonical(b))[0], "inserted")

    async def test_prior_requires_direct_causation(self):
        a, b = pair("previous")
        self.worker.ingest(signals.canonical(a))
        self.worker.ingest(signals.canonical(b))
        c, d = pair("current")
        c["causationid"] = b["id"]
        self.worker.ingest(signals.canonical(c))
        _, ident = self.worker.ingest(signals.canonical(d))
        self.jev.value = .1
        await self.worker.process_pair(ident)
        raw = self.worker.db.execute("SELECT excerpt FROM cs_turns WHERE target=?", (d["id"],)).fetchone()[0]
        self.assertEqual(json.loads(raw)["source_event_ids"][0], b["id"])
        self.assertEqual(json.loads(raw)["prior_context_kind"], "causally_linked_completed_turn")

    async def test_project_lookup_retry_does_not_freeze_or_classify(self):
        a, b = pair()
        self.worker.project_resolver = lambda _: (_ for _ in ()).throw(runtime.Retryable('project_lookup_pending'))
        self.worker.ingest(signals.canonical(a))
        _, ident = self.worker.ingest(signals.canonical(b))
        with self.assertRaisesRegex(runtime.Retryable, 'project_lookup_pending'):
            await self.worker.process_pair(ident)
        self.assertIsNone(self.worker.db.execute('SELECT excerpt FROM cs_turns').fetchone()[0])
        self.assertEqual(self.jev.calls, 0)
        self.worker.project_resolver = lambda _: None
        await self.worker.process_pair(ident)
        self.assertEqual(self.jev.calls, 1)

    async def test_malformed_sources_rejected_without_storage(self):
        for raw in (b'{"x":NaN}', b'{"id":1,"id":2}', b'\xff', b'{"x":"\\ud800"}'):
            with self.subTest(raw=raw), self.assertRaises(signals.SignalError):
                self.worker.ingest(raw)
        self.assertEqual(self.worker.status()['sources'], 0)

    async def test_output_marks_missing_prior_and_unverified_author(self):
        a, b = pair()
        a['actor'] = {**a['actor'], 'type': 'agent_cli'}
        b['actor'] = {**b['actor'], 'type': 'agent_cli'}
        self.worker.ingest(signals.canonical(a))
        _, ident = self.worker.ingest(signals.canonical(b))
        await self.worker.process_pair(ident)
        event = json.loads(self.worker.db.execute('SELECT envelope FROM cs_outbox').fetchone()[0])
        self.assertIn('author_attribution_unverified', event['data']['gaps'])
        self.assertIn('prior_context_unavailable', event['data']['gaps'])
        self.assertTrue(event['data']['context_complete'])

    async def test_conflict_suppresses_unpublished(self):
        a, b = pair()
        self.worker.ingest(signals.canonical(a))
        _, ident = self.worker.ingest(signals.canonical(b))
        await self.worker.process_pair(ident)
        self.assertEqual(self.worker.status()['pending_outputs'], 1)
        self.worker.ingest(signals.canonical({**a, 'producer': 'other'}))
        self.assertEqual(self.worker.status()['suppressed_outputs'], 1)
        self.assertEqual(self.worker.status()['results'], {'gap': 1})

    async def test_conflict_in_prior_prompt_invalidates_dependent_candidate(self):
        a, b = pair('prior')
        self.worker.ingest(signals.canonical(a))
        self.worker.ingest(signals.canonical(b))
        c, d = pair('current')
        c['causationid'] = b['id']
        self.worker.ingest(signals.canonical(c))
        _, ident = self.worker.ingest(signals.canonical(d))
        await self.worker.process_pair(ident)
        self.worker.ingest(signals.canonical({**a, 'producer': 'other'}))
        self.assertEqual(self.worker.db.execute('SELECT status FROM cs_turns WHERE target=?', (d['id'],)).fetchone()[0], 'gap')
        self.assertEqual(self.worker.status()['suppressed_outputs'], 1)

    async def test_ineligible_prior_pair_is_not_context(self):
        a, b = pair('previous', prompt='[crank] automation')
        self.worker.ingest(signals.canonical(a))
        self.worker.ingest(signals.canonical(b))
        c, d = pair('current')
        c['causationid'] = b['id']
        self.worker.ingest(signals.canonical(c))
        _, ident = self.worker.ingest(signals.canonical(d))
        self.jev.value = .1
        await self.worker.process_pair(ident)
        excerpt = json.loads(self.worker.db.execute('SELECT excerpt FROM cs_turns WHERE target=?', (d['id'],)).fetchone()[0])
        self.assertNotIn('prior_reply', excerpt)

    async def test_input_capacity(self):
        self.worker.max_sources = 1
        a, b = pair()
        self.worker.ingest(signals.canonical(a))
        with self.assertRaises(runtime.Retryable):
            self.worker.ingest(signals.canonical(b))
        self.assertEqual(self.worker.status()["sources"], 1)
        self.assertEqual(self.worker.status()['capacity_reason'], 'source_capacity')
        self.assertEqual(self.worker.status()['max_sources'], 1)


class LookupTests(unittest.TestCase):
    def test_lookup_errors_and_authoritative_null(self):
        class Response:
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self, *args): return b'{"project":null}'
        with patch('urllib.request.urlopen', return_value=Response()):
            self.assertIsNone(runtime.project_lookup('http://example.invalid', 'id'))
        for exc in (urllib.error.URLError('offline'), urllib.error.HTTPError('url', 404, 'missing', None, None), urllib.error.HTTPError('url', 503, 'bad', None, None)):
            with patch('urllib.request.urlopen', side_effect=exc), self.assertRaisesRegex(runtime.Retryable, 'project_lookup_pending'):
                runtime.project_lookup('http://example.invalid', 'id')


class BrokerTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        try:
            import nats
        except ImportError:
            self.skipTest("nats-py unavailable")
        self.nats = nats
        common = subprocess.check_output(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], cwd=ROOT, text=True).strip()
        hooks = os.environ.get('BLOODBANK_HOOKS_DIR', str(Path(common).parent / 'bloodbank/services/agent-hooks'))
        env = patch.dict(os.environ, {'BLOODBANK_HOOKS_DIR': hooks})
        env.start()
        self.addCleanup(env.stop)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.buckets = self.root / "buckets"
        shutil.copytree(ROOT / "buckets", self.buckets)
        result = subprocess.run(["docker", "run", "-d", "--rm", "-p", "127.0.0.1::4222", "nats:2.10-alpine", "-js"], capture_output=True, text=True)
        if result.returncode:
            self.skipTest("disposable Docker NATS unavailable: " + result.stderr.strip()[:200])
        cid = result.stdout.strip()
        self.addCleanup(lambda: subprocess.run(["docker", "rm", "-f", cid], capture_output=True))
        port = subprocess.check_output(["docker", "port", cid, "4222/tcp"], text=True).strip().rsplit(":", 1)[1]
        self.nc = await nats.connect("nats://127.0.0.1:" + port, connect_timeout=5, max_reconnect_attempts=5, reconnect_time_wait=.2)
        self.js = self.nc.jetstream()
        await self.js.add_stream(name="TEST", subjects=["bloodbank.evt.conversation.>"])
        self.jev = FakeJev(.1)
        self.worker = runtime.Worker(db_path=self.root / "state.db", buckets_dir=self.buckets, classifier=self.jev,
            stream="TEST", durable="consumer", project_resolver=lambda _: None, retry_delay=.1, ack_wait=5)
        await self.worker.bind(self.js)
        self.assertEqual((await self.js.consumer_info('TEST', 'consumer')).config.max_deliver, -1)

    async def asyncTearDown(self):
        if hasattr(self, "nc"):
            await self.nc.close()
        if hasattr(self, "worker"):
            self.worker.db.close()

    async def test_multibucket_outbox_privacy_and_duplicate(self):
        path = self.buckets / "dependency.toml"
        path.write_text(path.read_text().replace("enabled = false", "enabled = true"))
        self.jev.value = .9
        a, b = pair()
        for subject, event in ((runtime.START, a), (runtime.END, b)):
            await self.js.publish(subject, signals.canonical(event))
            await self.worker.handle((await self.worker.sub.fetch(1, timeout=3))[0])
        self.assertEqual(self.worker.status()["results"], {"matched": 2})
        self.assertEqual(self.worker.status()["pending_outputs"], 0)
        records = self.worker.db.execute("SELECT envelope,published FROM cs_outbox").fetchall()
        self.assertEqual(len(records), 2)
        self.assertTrue(all(published == 1 and b"private" not in body for body, published in records))
        hooks = Path(os.environ.get('BLOODBANK_HOOKS_DIR', Path.home() / 'code/33GOD/bloodbank/services/agent-hooks'))
        sys.path.insert(0, str(hooks))
        from core.validate import validate_envelope
        for body, _ in records:
            validate_envelope(json.loads(body))
        info = await self.js.stream_info("TEST")
        self.assertEqual(info.state.messages, 4)
        await self.js.publish(runtime.END, signals.canonical(b))
        await self.worker.handle((await self.worker.sub.fetch(1, timeout=3))[0])
        self.assertEqual(self.jev.calls, 1)
        self.assertEqual((await self.js.stream_info("TEST")).state.messages, 5)

    async def test_disposable_broker_future_only_restart_and_failure(self):
        a, b = pair()
        for subject, event in ((runtime.END, b), (runtime.START, a)):
            await self.js.publish(subject, signals.canonical(event))
            message = (await self.worker.sub.fetch(1, timeout=3))[0]
            await self.worker.handle(message)
        self.assertEqual(self.jev.calls, 1)
        self.assertEqual(self.worker.status()["results"], {"no_match": 1})
        self.worker.db.close()
        self.worker = runtime.Worker(db_path=self.root / "state.db", buckets_dir=self.buckets, classifier=self.jev,
            stream="TEST", durable="consumer", project_resolver=lambda _: None, retry_delay=.1, ack_wait=5)
        await self.worker.bind(self.js)
        await self.js.publish(runtime.END, signals.canonical(b))
        await self.worker.handle((await self.worker.sub.fetch(1, timeout=3))[0])
        self.assertEqual(self.jev.calls, 1)
        a2, b2 = pair("two")
        self.jev.value = RuntimeError("fail")
        await self.js.publish(runtime.START, signals.canonical(a2))
        await self.worker.handle((await self.worker.sub.fetch(1, timeout=3))[0])
        await self.js.publish(runtime.END, signals.canonical(b2))
        await self.worker.handle((await self.worker.sub.fetch(1, timeout=3))[0])
        self.assertGreaterEqual(self.worker.status()["failures"], 1)
        self.jev.value = .1
        await self.worker.handle((await self.worker.sub.fetch(1, timeout=3))[0])
        self.assertEqual(self.worker.status()["turns"], {"done": 2})
