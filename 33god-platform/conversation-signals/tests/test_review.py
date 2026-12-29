import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('signal_review', ROOT / 'review.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ReviewTests(unittest.TestCase):
    def test_metadata_only_and_operator_score_not_supplied(self):
        signal = {'data': {'signal_id': '11111111-1111-4111-8111-111111111111',
                  'bucket_id': 'pushback', 'project_id': 'infra', 'gaps': [],
                  'source_event_ids': ['source'], 'raw_prompt': 'PRIVATE', 'probability': .9}}
        with tempfile.TemporaryDirectory() as tmp:
            first = m.render({'signals': [signal], 'coverage': {'limited': True}}, tmp)
            second = m.render({'signals': [signal], 'coverage': {'limited': True}}, tmp)
            self.assertEqual(first, second)
            page = (Path(first['directory']) / 'index.html').read_text()
            manifest = json.loads((Path(first['directory']) / 'manifest.json').read_text())
            self.assertNotIn('PRIVATE', page)
            self.assertNotIn('probability', manifest['signals'][0])
            self.assertIsNone(manifest['operator_score'])
            self.assertIsNone(manifest['operator_assessment'])
            self.assertIn('Copy my assessment — does not save', page)
            self.assertIn('Nothing was saved', page)
            self.assertIn("navigator.clipboard.writeText", page)

    def test_content_is_escaped_and_revision_frozen(self):
        result = {'signals': [{'data': {'signal_id': 'id', 'bucket_id': '<script>evil</script>',
                  'project_id': 'project', 'gaps': [], 'source_event_ids': []}}], 'coverage': {}}
        with tempfile.TemporaryDirectory() as tmp:
            out = m.render(result, tmp)
            page = Path(out['directory']) / 'index.html'
            self.assertIn('&lt;script&gt;', page.read_text())
            self.assertNotIn('<script>evil', page.read_text())
            page.write_text('other bytes')
            with self.assertRaises(ValueError): m.render(result, tmp)


if __name__ == '__main__': unittest.main()
