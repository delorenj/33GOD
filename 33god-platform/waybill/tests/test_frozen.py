import json
import unittest
from pathlib import Path

from waybill import frozen as f
from waybill import query

VECTORS = json.loads((Path(__file__).parent / 'fixtures/candystore-snapshot-vectors-r2.json').read_text())['cases']


class FrozenVectors(unittest.TestCase):
    def test_vectors(self):
        for case in VECTORS:
            with self.subTest(case=case['id']):
                op = case['op']
                if op == 'canonicalize':
                    raw = bytes.fromhex(case['input_hex']) if 'input_hex' in case else case['input_json_text'].encode()
                    expected = case['expected']
                    if 'error' in expected:
                        with self.assertRaisesRegex(f.FrozenError, '^' + expected['error'] + '$'):
                            f.canonicalize(raw)
                    else:
                        actual = f.canonicalize(raw)
                        p = expected.get('pattern')
                        text = p['prefix'] + p['repeat'] * p['count'] + p['suffix'] if p else expected['utf8']
                        self.assertEqual(actual, text.encode())
                        self.assertEqual(f.digest(actual), expected['sha256'])
                elif op == 'resolve_pointer':
                    self.assertEqual(f.pointer(f.parse(case['source_json_text'].encode()), case['pointer']), case['expected'])
                elif op == 'sort_gaps':
                    gaps = sorted(case['gaps'], key=f.gap_key)
                    out = f.canonicalize(json.dumps(gaps).encode())
                    self.assertEqual(out.decode(), case['expected_utf8'])
                    self.assertEqual(f.digest(out), case['sha256'])
                elif op == 'verify_coordinate':
                    self.assertEqual(f.verify_coordinate(case['manifest_utf8'].encode(), case['item_utf8'].encode(), case['coordinate']), case['expected'])
                elif op == 'check_limit':
                    self.assertEqual(f.LIMITS[case['metric']], case['limit'])
                    try:
                        f.check_limit(case['metric'], case['value'])
                        status = 'ok'
                    except f.FrozenError as exc:
                        status = str(exc)
                    self.assertEqual(status, case['expected']['status'])
                else:
                    self.fail(op)

    def test_string_preflight_exact_bound_and_surrogates(self):
        self.assertEqual(len(f.canonicalize(b'"' + b'a' * 1048576 + b'"')), 1048578)
        for raw, error in [(b'"' + b'\\u0061' * 1048577 + b'"', 'resource_limit'),
                           (b'"\\ud800"', 'invalid_unicode'), (b'"\\udc00"', 'invalid_unicode')]:
            with self.subTest(error=error), self.assertRaisesRegex(f.FrozenError, error):
                f.canonicalize(raw, limit=7000000)

    def test_parser_rejects_malformed_and_real_bounds(self):
        for raw, error in [(b'[1,]', 'invalid_json'), (b'{"a":1,}', 'invalid_json'),
                           (b'[' * 65 + b'0' + b']' * 65, 'resource_limit'),
                           (b'[' + b'0,' * 65536 + b'0]', 'resource_limit'),
                           (b'"' + b'a' * 1048577 + b'"', 'resource_limit')]:
            with self.subTest(error=error), self.assertRaisesRegex(f.FrozenError, error):
                f.canonicalize(raw)

    def test_full_bundle_and_corruption(self):
        case = next(c for c in VECTORS if c['id'] == 'coordinate-present-null')
        m, item, coord = case['manifest_utf8'].encode(), case['item_utf8'].encode(), case['coordinate']
        view = query.replay_frozen(m, coord['manifest_sha256'], [item])
        self.assertEqual(view['manifest_bytes'], m)
        self.assertEqual(view['arrival'][0]['source_bytes'], item)
        self.assertEqual(view['arrival'][0]['coordinate'], {**coord, 'pointer': ''})
        self.assertEqual(view['outcome'], 'unknown')
        self.assertEqual(view['custody'], 'unverified')
        self.assertEqual(view['authority']['status'], 'unknown')
        self.assertEqual(view['occurrence'], [coord['event_id']])
        self.assertEqual(f.verify_coordinate(m, item, coord), {'status': 'present-null'})
        for bad in ([item + b' '], [], [b'{}']):
            with self.assertRaises(f.FrozenError):
                query.replay_frozen(m, coord['manifest_sha256'], bad)
        with self.assertRaises(f.FrozenError):
            query.replay_frozen(m + b' ', coord['manifest_sha256'], [item])

    def test_coordinate_status_order_and_pointer(self):
        case = next(c for c in VECTORS if c['id'] == 'coordinate-present-null')
        m, item, coord = case['manifest_utf8'].encode(), case['item_utf8'].encode(), case['coordinate']
        for replacement, status in [({'source_namespace': '00000000-0000-0000-0000-000000000099'}, 'namespace_mismatch'),
                                    ({'event_id': '00000000-0000-0000-0000-000000000099'}, 'item_not_member'),
                                    ({'item_sha256': '0' * 64}, 'item_mismatch'),
                                    ({'pointer': '/missing/~2'}, 'invalid-pointer'),
                                    ({'pointer': '/missing'}, 'missing')]:
            self.assertEqual(f.verify_coordinate(m, item, {**coord, **replacement})['status'], status)

    def test_coordinate_pointer_unicode_and_byte_boundaries(self):
        case = next(c for c in VECTORS if c['id'] == 'coordinate-present-null')
        manifest, item, coord = case['manifest_utf8'].encode(), case['item_utf8'].encode(), case['coordinate']
        limit = f.LIMITS['decoded_string_or_key_utf8_bytes']
        checks = [('', 'present-value'), (coord['pointer'], 'present-null'),
                  ('/no-such-field', 'missing'), ('not-a-pointer', 'invalid-pointer'),
                  ('/missing/~2', 'invalid-pointer'),
                  ('/' + 'a' * (limit - 1), 'missing'),
                  ('/' + 'é' * ((limit - 1) // 2) + 'a', 'missing'),
                  ('/' + 'a' * limit, 'invalid_coordinate'),
                  ('/' + 'é' * (limit // 2), 'invalid_coordinate'),
                  ('/\ud800', 'invalid_coordinate'), ('/\udfff', 'invalid_coordinate')]
        for path, expected in checks:
            with self.subTest(expected=expected, length=len(path)):
                self.assertEqual(f.verify_coordinate(manifest, item, {**coord, 'pointer': path})['status'], expected)
                if expected == 'invalid_coordinate':
                    self.assertEqual(f.pointer({}, path), {'status': expected})
                    self.assertEqual(f.verify_coordinate(b'bad', item, {**coord, 'pointer': path}), {'status': expected})

    def test_arrival_occurrence_and_immutable_source(self):
        case = next(c for c in VECTORS if c['id'] == 'coordinate-present-null')
        manifest = json.loads(case['manifest_utf8'])
        first = json.loads(case['item_utf8'])
        second = json.loads(case['item_utf8'])
        first['occurred_at'] = '2026-12-24T02:00:00.000000Z'
        second['event_id'] = '00000000-0000-0000-0000-000000000004'
        second['received_at'] = first['received_at']
        second['sanitized'] = True
        second['envelope'] = {'parent': first['event_id'], 'redacted': True, 'truncated': True}
        frames = [f.canonicalize(json.dumps(x).encode()) for x in (first, second)]
        manifest['items'] = [{'event_id': x['event_id'], 'item_sha256': f.digest(raw)} for x, raw in zip((first, second), frames)]
        manifest['gaps'].append({'code': 'sanitized_known', 'event_id': second['event_id'], 'pointer': None})
        manifest['gaps'].sort(key=lambda g: (g['code'], g['event_id'] or ''))
        raw = f.canonicalize(json.dumps(manifest).encode())
        view = query.replay_frozen(raw, f.digest(raw), frames)
        self.assertEqual([e['coordinate']['event_id'] for e in view['arrival']], [first['event_id'], second['event_id']])
        self.assertEqual(view['occurrence'], [second['event_id'], first['event_id']])
        self.assertEqual(view['links'], [])
        self.assertEqual(view['arrival'][1]['source_bytes'], frames[1])
        c = {**view['arrival'][1]['coordinate'], 'pointer': '/envelope/redacted'}
        self.assertEqual(f.verify_coordinate(raw, frames[1], c), {'status': 'present-value', 'value_json_text': 'true'})
        with self.assertRaises(f.FrozenError):
            query.replay_frozen(raw, f.digest(raw), frames[::-1])

    def test_noncanonical_and_type_fail_closed(self):
        case = next(c for c in VECTORS if c['id'] == 'coordinate-present-null')
        original, item, coord = case['manifest_utf8'].encode(), case['item_utf8'].encode(), case['coordinate']
        obj = json.loads(original)
        for key, bad in [('items', {}), ('gaps', None), ('source_namespace', []), ('selection', []), ('snapshot_boundary', None)]:
            m = dict(obj)
            m[key] = bad
            raw = f.canonicalize(json.dumps(m).encode())
            self.assertEqual(f.verify_coordinate(raw, item, {**coord, 'manifest_sha256': f.digest(raw)})['status'], 'invalid_manifest')
        noncanonical = original + b' '
        self.assertEqual(f.verify_coordinate(noncanonical, item, {**coord, 'manifest_sha256': f.digest(noncanonical)})['status'], 'invalid_manifest')


if __name__ == '__main__':
    unittest.main()
