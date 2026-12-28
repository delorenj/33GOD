import copy
import hashlib
import importlib.util
import json
import io
from contextlib import redirect_stdout
from unittest import mock
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import unittest

spec = importlib.util.spec_from_file_location('outcomes', Path(__file__).resolve().parents[1] / 'outcomes.py')
o = importlib.util.module_from_spec(spec)
spec.loader.exec_module(o)


def uid(n):
    return f'00000000-0000-4000-8000-{n:012d}'


def record(n=1, outcome=1, when='2026-03-08T05:00:00Z'):
    text = 'Synthetic example.invalid prompt'
    return {'event_id': uid(n), 'correlation_id': uid(100), 'causation_id': uid(101), 'outcome': {
        'record_kind': 'system_outcome_recognition', 'format_version': 1, 'outcome_id': uid(outcome + 1000),
        'recognition_event_id': uid(101), 'title': 'Synthetic outcome', 'recognized_at': when,
        'operator_assessment': 'Useful', 'affected_projects': ['example-a', 'example-b'],
        'source_prompts': [{'native_ref': 'example.invalid/message', 'event_id': uid(101), 'role': 'operator', 'source_time': '2026-03-08T05:00:00Z', 'availability': 'private', 'evidence_ref': {'repo': 'example.invalid/repo', 'commit': 'a' * 40, 'path': 'source.md'}, 'text': text, 'text_classification': 'synthetic', 'text_sha256': hashlib.sha256(text.encode()).hexdigest()}],
        'decisions': ['example.invalid/decision'], 'changes': ['example.invalid/change'],
        'results': ['Observed synthetic result'], 'unknowns': ['Causation unproven'], 'completed_at': None}}


def event(r):
    return {'id': r['event_id'], 'type': o.TYPE, 'producer': o.PRODUCER, 'correlationid': r['correlation_id'], 'causationid': r['causation_id'], 'data': o.payload(r)}


class FakeClient:
    def __init__(self, rows=(), fail=False):
        self.rows = list(rows)
        self.fail = fail
        self.calls = []
        self.raws = {}

    def get(self, path, params):
        self.calls.append(params)
        if self.fail:
            raise o.OutcomeError('unavailable')
        offset = params['offset']
        return {'events': self.rows[offset:offset + params['limit']]}

    def raw(self, eid, missing_ok=False):
        return self.raws.get(eid)


class OutcomesTest(unittest.TestCase):
    def test_dst_and_half_open_midnight(self):
        a, b = o.day_bounds('2026-03-08', 'America/New_York')
        self.assertEqual((b - a).total_seconds(), 23 * 3600)
        a, b = o.day_bounds('2026-11-01', 'America/New_York')
        self.assertEqual((b - a).total_seconds(), 25 * 3600)
        rows = [event(record(1, 1, '2026-03-08T05:00:00Z')), event(record(2, 2, '2026-03-09T04:00:00Z'))]
        got = o.list_outcomes(FakeClient(rows), '2026-03-08', 'America/New_York')
        self.assertEqual([r['event_id'] for r in got['outcomes']], [uid(1)])

    def test_late_recording_project_and_dedupe(self):
        r = record()
        client = FakeClient([event(r), event(r)])
        got = o.list_outcomes(client, '2026-03-08', 'America/New_York', 'example-b', now=datetime(2026, 4, 1, tzinfo=timezone.utc))
        self.assertEqual(len(got['outcomes']), 1)
        self.assertEqual(client.calls[0]['from'], '1970-01-01T00:00:00Z')
        self.assertEqual(client.calls[0]['producer'], o.PRODUCER)
        self.assertEqual(client.calls[0]['total'], 0)

    def test_invalid_records_and_hash(self):
        for mutate in ('hash', 'naive', 'uuid', 'nan', 'self', 'missing'):
            r = record()
            if mutate == 'hash': r['outcome']['source_prompts'][0]['text'] += '!'
            if mutate == 'naive': r['outcome']['recognized_at'] = '2026-03-08T12:00:00'
            if mutate == 'uuid': r['event_id'] = '../bad'
            if mutate == 'nan': r['outcome']['bad'] = float('nan')
            if mutate == 'self': r['outcome']['supersedes'] = r['event_id']
            if mutate == 'missing': del r['outcome']['changes']
            with self.subTest(mutate=mutate), self.assertRaises(o.OutcomeError): o.validate(r)
        with self.assertRaises(o.OutcomeError): o.day_bounds('today', 'Invalid/Zone')
        with self.assertRaises(o.OutcomeError): o.strict_json('{"x":NaN}')

    def test_metadata_only_and_fold_before_filter(self):
        a, b = record(1), record(2, when='2026-03-09T05:00:00Z')
        prompt = a['outcome']['source_prompts'][0]
        del prompt['text']
        del prompt['text_classification']
        o.validate(a)
        b['outcome']['supersedes'] = a['event_id']
        got = o.list_outcomes(FakeClient([event(a), event(b)]), '2026-03-08', 'America/New_York')
        self.assertEqual(got['outcomes'], [])
        self.assertEqual(got['conflicts'], [])

    def test_pagination_cap_failure_and_malformed(self):
        rows = [event(record(i, i)) for i in range(1, 5)]
        got, coverage = o.fetch_all(FakeClient(rows), page_size=2, max_pages=2)
        self.assertTrue(coverage['truncated'])
        self.assertEqual(len(got), 4)
        with self.assertRaises(o.OutcomeError): o.fetch_all(FakeClient(fail=True))
        rows[0]['data']['outcome']['title'] = ''
        with self.assertRaises(o.OutcomeError): o.fetch_all(FakeClient(rows))

    def test_supersession_conflict_and_cycle(self):
        a, b, c = record(1), record(2), record(3)
        b['outcome']['supersedes'] = a['event_id']
        winners, conflicts = o.resolve([a, b])
        self.assertEqual([r['event_id'] for r in winners], [b['event_id']])
        self.assertFalse(conflicts)
        c['outcome']['supersedes'] = a['event_id']
        self.assertTrue(o.resolve([a, b, c])[1])
        a['outcome']['supersedes'] = b['event_id']
        self.assertTrue(o.resolve([a, b])[1])
        self.assertTrue(o.resolve([b])[1])

    def test_dry_run_and_publish_readback_and_retry(self):
        r = record()
        client = FakeClient()
        calls = []
        def run(args, **kwargs):
            calls.append((args, kwargs))
            return subprocess.CompletedProcess(args, 0, b'{}', b'')
        self.assertEqual(o.record_outcome(r, client, runner=run)['status'], 'dry_run_validated')
        self.assertIn('--check', calls[-1][0])
        self.assertEqual(o.record_outcome(r, client, True, runner=run)['status'], 'published_projection_pending')
        client.raws[r['event_id']] = event(r)
        self.assertEqual(o.record_outcome(r, client, True, runner=run)['status'], 'already_recorded')
        mismatch = copy.deepcopy(r)
        mismatch['outcome']['title'] = 'other'
        with self.assertRaises(o.OutcomeError): o.record_outcome(mismatch, client, True, runner=run)
        client.raws.clear()
        def publish(args, **kwargs):
            client.raws[r['event_id']] = event(r)
            return subprocess.CompletedProcess(args, 0, b'{}', b'')
        self.assertEqual(o.record_outcome(r, client, True, runner=publish)['status'], 'recorded')
        def fail(args, **kwargs): return subprocess.CompletedProcess(args, 1, b'', b'failure')
        client.raws.clear()
        with self.assertRaises(o.OutcomeError): o.record_outcome(r, client, True, runner=fail)

    def test_closed_shapes_before_publisher(self):
        mutations = [
            lambda r: r.update(extra='ignored'),
            lambda r: r['outcome'].update(raw_prompt='private'),
            lambda r: r['outcome']['source_prompts'][0].update(reasoning='private'),
            lambda r: r['outcome']['source_prompts'][0]['evidence_ref'].update(extra='private'),
            lambda r: r['outcome']['source_prompts'][0]['evidence_ref'].update(path='file?token=secret'),
            lambda r: r['outcome']['source_prompts'][0].update(native_ref='message#secret'),
            lambda r: r['outcome']['source_prompts'][0]['evidence_ref'].update(commit='short'),
            lambda r: r['outcome'].update(completed_at='2026-03-08T05:00:00'),
            lambda r: r['outcome'].update(completion_on='2026-02-30'),
            lambda r: r['outcome']['source_prompts'][0].update(event_id=uid(102)),
            lambda r: r['outcome']['source_prompts'][0].update(role='design'),
        ]
        for mutate in mutations:
            r = record()
            mutate(r)
            runner = mock.Mock()
            with self.subTest(mutate=mutate), self.assertRaises(o.OutcomeError):
                o.record_outcome(r, FakeClient(), True, runner=runner)
            runner.assert_not_called()

    def test_raw_causation_required_but_preview_may_omit(self):
        r = record()
        ev = event(r)
        del ev['causationid']
        self.assertEqual(o.record_from_event(ev, preview=True), r)
        with self.assertRaises(o.OutcomeError): o.record_from_event(ev)
        ev['causationid'] = uid(102)
        with self.assertRaises(o.OutcomeError): o.record_from_event(ev)

    def test_multi_page_uncertainty_and_boundary_tie(self):
        a, b, c = [event(record(i, i)) for i in range(1, 4)]
        for ev in (a, b, c): ev['time'] = '2026-03-08T05:00:00Z'
        _, cov = o.fetch_all(FakeClient([a, b, c]), page_size=2)
        self.assertTrue(cov['coverage_uncertain'])
        self.assertIn('equal timestamps across page boundary', cov['uncertainty_reasons'])
        _, cov = o.fetch_all(FakeClient([a, b, b]), page_size=2)
        self.assertIn('duplicate event overlap', cov['uncertainty_reasons'])
        _, cov = o.fetch_all(FakeClient([a]), page_size=2)
        self.assertFalse(cov['coverage_uncertain'])
        self.assertIn('online retained', cov['scope'])

    def test_cli_human_json_and_uncertain_exit(self):
        r = record()
        client = FakeClient([event(r)])
        with mock.patch.object(o, 'Client', return_value=client), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(o.main(['list', '--date', '2026-03-08', '--timezone', 'America/New_York']), 0)
        self.assertIn('recorded recognitions: 1', out.getvalue())
        self.assertNotIn('Synthetic example.invalid prompt', out.getvalue())
        with mock.patch.object(o, 'Client', return_value=client), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(o.main(['list', '--date', '2026-03-08', '--timezone', 'America/New_York', '--json']), 0)
        self.assertEqual(len(json.loads(out.getvalue())['outcomes']), 1)
        client.raws[r['event_id']] = event(r)
        with mock.patch.object(o, 'Client', return_value=client), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(o.main(['show', r['event_id']]), 0)
        self.assertNotIn('Synthetic example.invalid prompt', out.getvalue())
        self.assertNotIn('example.invalid/repo', out.getvalue())
        result = o.list_outcomes(client, '2026-03-08', 'America/New_York')
        result['coverage']['coverage_uncertain'] = True
        with mock.patch.object(o, 'list_outcomes', return_value=result), redirect_stdout(io.StringIO()):
            self.assertEqual(o.main(['list', '--date', '2026-03-08', '--timezone', 'America/New_York']), 2)

    def test_publisher_timeout_is_bounded_and_uncertain(self):
        r = record()
        def timeout(args, **kwargs):
            self.assertEqual(kwargs['timeout'], 30)
            raise subprocess.TimeoutExpired(args, 30)
        with self.assertRaisesRegex(o.OutcomeError, 'publication is uncertain'):
            o.record_outcome(r, FakeClient(), True, runner=timeout)
        with self.assertRaisesRegex(o.OutcomeError, 'validation timed out'):
            o.record_outcome(r, FakeClient(), runner=timeout)

    def test_unavailable_readback_is_not_success(self):
        r = record()
        class Unavailable(FakeClient):
            def raw(self, eid, missing_ok=False):
                if hasattr(self, 'called'): raise o.OutcomeError('offline')
                self.called = True
                return None
        with self.assertRaisesRegex(o.OutcomeError, 'readback'):
            o.record_outcome(r, Unavailable(), True, runner=lambda *a, **kw: subprocess.CompletedProcess(a, 0, b'', b''))


if __name__ == '__main__': unittest.main()
