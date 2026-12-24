import copy
import gzip
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from waybill import publish

from waybill import frozen, frozen_evidence as e, query
from test_frozen import VECTORS


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        case = next(c for c in VECTORS if c['id'] == 'coordinate-present-null')
        self.manifest = case['manifest_utf8'].encode()
        self.item = case['item_utf8'].encode()
        self.coord = case['coordinate']
        self.missing = {**self.coord, 'pointer': '/envelope/not-observed'}
        self.metadata = {'version': e.VERSION, 'claims': [
            {'id': 'a', 'revision': 'r1', 'actor': 'writer', 'kind': 'assertion', 'method': 'source', 'disposition': 'present', 'evidence': [self.coord]},
            {'id': 'b', 'revision': 'r2', 'actor': 'observer', 'kind': 'observation', 'method': 'scan', 'disposition': 'present', 'evidence': [self.coord]},
            {'id': 'c', 'revision': 'r1', 'actor': 'writer', 'kind': 'assertion', 'method': 'source', 'disposition': 'missing', 'evidence': [self.missing]},
        ], 'associations': [
            {'id': 'l1', 'from_claims': ['a', 'b'], 'to_claims': ['b', 'c'], 'method': 'manual', 'disposition': 'conflicting', 'evidence': [self.coord]},
            {'id': 'l2', 'from_claims': [], 'to_claims': ['a'], 'method': 'manual', 'disposition': 'missing', 'evidence': [self.missing]},
            {'id': 'l3', 'from_claims': ['a'], 'to_claims': ['b', 'c'], 'method': 'heuristic', 'disposition': 'ambiguous', 'evidence': []},
        ], 'transforms': [
            {'id': kind, 'kind': kind, 'method': 'local', 'evidence': [self.coord], 'derived_sha256': frozen.digest(kind.encode())}
            for kind in ('redaction', 'truncation', 'withheld')
        ]}
        self.receipt = {'id': 'receipt-1', 'revision': 'v1', 'actor': 'witness', 'claim_id': 'a', 'claim_revision': 'r1', 'method': 'audit', 'evidence': [self.coord]}

    def replay(self, **kwargs):
        return query.replay_frozen(self.manifest, self.coord['manifest_sha256'], [self.item], **kwargs)

    def test_many_many_and_loss_maps_do_not_mutate_source(self):
        before = copy.deepcopy(self.metadata)
        view = self.replay(metadata=self.metadata)
        self.assertEqual(self.metadata, before)
        self.assertEqual(view['arrival'][0]['source_bytes'], self.item)
        self.assertEqual([c['outcome'] for c in view['metadata']['claims']], ['unknown'] * 3)
        self.assertEqual([l['disposition'] for l in view['links']], ['conflicting', 'missing', 'ambiguous'])
        self.assertEqual(view['links'][0]['from_claims'], ['a', 'b'])
        self.assertEqual(view['links'][0]['to_claims'], ['b', 'c'])
        self.assertEqual({x['kind'] for x in view['metadata']['transforms']}, {'redaction', 'truncation', 'withheld'})
        self.assertNotEqual(view['metadata_sha256'], self.coord['item_sha256'])
        self.assertNotIn('spend', view['metadata'])
        self.assertNotIn('lineage', view['metadata'])
        changed = copy.deepcopy(self.metadata)
        changed['transforms'][0]['derived_sha256'] = frozen.digest(b'other')
        self.assertNotEqual(view['metadata_sha256'], self.replay(metadata=changed)['metadata_sha256'])

    def test_receipt_requires_claim_revision_independence_and_verifier(self):
        for bad in (self.receipt, {**self.receipt, 'claim_revision': 'r0'},
                    {**self.receipt, 'actor': 'writer'}, {**self.receipt, 'evidence': []},
                    {**self.receipt, 'claim_id': 'b'}):
            verifier = None if bad is self.receipt else lambda *_: True
            view = self.replay(metadata=self.metadata, receipts=[bad], receipt_verifier=verifier)
            self.assertEqual([x['outcome'] for x in view['metadata']['claims']], ['unknown'] * 3)
        view = self.replay(metadata=self.metadata, receipts=[self.receipt], receipt_verifier=lambda r, c: r['id'] == 'receipt-1' and c['id'] == 'a')
        a, b, c = view['metadata']['claims']
        self.assertEqual((a['outcome'], b['outcome'], c['outcome']), ('verified', 'unknown', 'unknown'))
        self.assertEqual(a['receipts'][0]['kind'], 'independent_receipt')
        denied = self.replay(metadata=self.metadata, receipts=[self.receipt], receipt_verifier=lambda *_: False)
        self.assertEqual(denied['metadata']['claims'][0]['outcome'], 'unknown')
        orphan = self.replay(metadata=self.metadata, receipts=[{**self.receipt, 'claim_id': 'missing'}], receipt_verifier=lambda *_: True)
        self.assertEqual(orphan['metadata']['receipts'][0]['disposition'], 'unknown')
        with self.assertRaises(frozen.FrozenError):
            self.replay(metadata=self.metadata, receipts=[self.receipt, self.receipt])

    def test_bad_coordinates_types_and_false_receipt_fall_closed(self):
        for mutation in ('coordinate', 'kind', 'disposition', 'association', 'transform'):
            data = copy.deepcopy(self.metadata)
            if mutation == 'coordinate': data['claims'][0]['evidence'][0]['item_sha256'] = '0' * 64
            if mutation == 'kind': data['claims'][0]['kind'] = []
            if mutation == 'disposition': data['claims'][0]['disposition'] = {}
            if mutation == 'association': data['associations'][0]['to_claims'] = [['a']]
            if mutation == 'transform': data['transforms'][0]['derived_sha256'] = 'not-a-hash'
            with self.subTest(mutation=mutation), self.assertRaises(frozen.FrozenError):
                self.replay(metadata=data)
        def broken(*_): raise RuntimeError('offline')
        view = self.replay(metadata=self.metadata, receipts=[self.receipt], receipt_verifier=broken)
        self.assertEqual(view['metadata']['claims'][0]['outcome'], 'unknown')

    def test_pinned_cut_never_latest_and_reports_uncertainty(self):
        pin = {'workspace_key': 'plane:ws-33god', 'incarnation': '00000000-0000-0000-0000-000000000001', 'revision': 4}
        snap = {'status': 'complete', **pin, 'head_revision': None, 'roots': [], 'history': []}
        calls = []
        def reader(request):
            calls.append(request)
            return snap
        view = self.replay(authority_pin=pin, authority_reader=reader)
        self.assertEqual(calls, [{'workspace_key': pin['workspace_key'], 'incarnation': pin['incarnation'], 'at': 4}])
        self.assertEqual(view['authority']['status'], 'complete')
        self.assertEqual(view['authority']['snapshot'], snap)
        for response, status, reason in [({**snap, 'revision': 5}, 'unknown', 'pin_mismatch'),
                                         ({**snap, 'incarnation': '00000000-0000-0000-0000-000000000002'}, 'unknown', 'pin_mismatch'),
                                         ({'status': 'pending', **pin}, 'pending', 'authority_pending'),
                                         ({'status': 'unknown'}, 'unknown', 'authority_unknown'),
                                         ({**snap, 'roots': [{}]}, 'unknown', 'invalid_response')]:
            with self.subTest(response=response):
                authority = self.replay(authority_pin=pin, authority_snapshot=response)['authority']
                self.assertEqual((authority['status'], authority['reason']), (status, reason))
        with self.assertRaises(frozen.FrozenError):
            self.replay(authority_pin={**pin, 'revision': 'latest'}, authority_reader=reader)

    def test_real_output_matches_json_schema(self):
        try:
            import jsonschema
        except ImportError:
            self.skipTest('jsonschema is optional; production stays stdlib-only')
        schema = json.loads((Path(__file__).parents[1] / 'schema/frozen-evidence.v1.schema.json').read_text())
        validator = jsonschema.Draft202012Validator(schema)
        view = self.replay(metadata=self.metadata, receipts=[self.receipt], receipt_verifier=lambda *_: True)
        self.assertEqual(list(validator.iter_errors(view['metadata'])), [])
        invalid = copy.deepcopy(view['metadata'])
        invalid['claims'][0]['outcome'] = 'invented'
        self.assertTrue(list(validator.iter_errors(invalid)))

    def test_publisher_rejects_unwrapped_frozen_views_even_full(self):
        view = self.replay(metadata=self.metadata)
        with self.assertRaises(TypeError):
            json.dumps(view)
        # Both JSON-safe outputs carry their actual formats, not 33god.waybill.
        documents = [view['metadata'], json.loads(view['manifest_bytes'])]
        with tempfile.TemporaryDirectory() as temp:
            for i, document in enumerate(documents):
                for compressed in (False, True):
                    raw = json.dumps(document).encode()
                    path = Path(temp) / f'{i}-{compressed}.json'
                    path.write_bytes(gzip.compress(raw) if compressed else raw)
                    runner = Mock()
                    for full in (False, True):
                        with self.assertRaises(ValueError):
                            publish.publish(str(path), full=full, runner=runner)
                    runner.assert_not_called()

    @unittest.expectedFailure
    def test_publisher_must_reject_nested_frozen_metadata_even_full(self):
        # Existing publisher accepts a Waybill wrapper. The production guard is
        # outside this ticket's reader/schema/tests write scope.
        wrapped = {'format': '33god.waybill', 'id': 'synthetic',
                   'recorder': {'mode': 'query', 'profile': 'full'},
                   'nested': self.replay(metadata=self.metadata)['metadata']}
        runner = Mock(return_value=type('Result', (), {'returncode': 0,
            'stdout': json.dumps({'ok': True, 'entry_url': 'https://example.invalid/synthetic.waybill.json'}),
            'stderr': ''})())
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'wrapped.json'
            path.write_text(json.dumps(wrapped))
            with self.assertRaises(ValueError):
                publish.publish(str(path), full=True, runner=runner)
        runner.assert_not_called()

    def test_malformed_manifest_gap_event_is_normalized(self):
        obj = json.loads(self.manifest)
        obj['gaps'].append({'code': 'sanitized_known', 'event_id': [], 'pointer': None})
        raw = frozen.canonicalize(json.dumps(obj).encode())
        with self.assertRaises(frozen.FrozenError):
            query.replay_frozen(raw, frozen.digest(raw), [self.item])
        self.assertEqual(frozen.verify_coordinate(raw, self.item, {**self.coord, 'manifest_sha256': frozen.digest(raw)})['status'], 'invalid_manifest')


if __name__ == '__main__':
    unittest.main()
