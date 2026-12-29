import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import report
from test_outcomes import record, event


def account():
    return {'version': 1, 'summary': 'Synthetic accomplishment', 'origin': 'Synthetic source problem',
            'discussion': ['A source-backed decision, not a hidden reasoning trace.'],
            'impact': ['A bounded synthetic benefit.'], 'audience': 'public', 'audience_reviewed': True}


class ReportTest(unittest.TestCase):
    def test_report_deliverable_and_private_sources_omitted(self):
        r = record()
        r['outcome']['source_prompts'][0]['text'] = 'PRIVATE_PROMPT_SENTINEL'
        r['outcome']['source_prompts'][0]['text_sha256'] = hashlib.sha256(b'PRIVATE_PROMPT_SENTINEL').hexdigest()
        r['outcome']['source_prompts'][0]['native_ref'] = 'PRIVATE_NATIVE_SENTINEL'
        r['outcome']['source_prompts'][0]['evidence_ref']['path'] = 'PRIVATE_PATH_SENTINEL'
        files, manifest = report.build(r, account())
        self.assertEqual(set(files), {'index.html', 'report.md', 'manifest.json'})
        for raw in files.values():
            for marker in [b'PRIVATE_PROMPT_SENTINEL', b'PRIVATE_NATIVE_SENTINEL', b'PRIVATE_PATH_SENTINEL']:
                self.assertNotIn(marker, raw)
        page = files['index.html'].decode()
        for heading in ['Where it began', 'Discussion and decisions', 'Landed changes', 'Evidence and checks', 'Limitations and unresolved claims']:
            self.assertIn(heading, page)
        self.assertEqual(manifest['outcome_id'], r['outcome']['outcome_id'])
        self.assertIn('draft', manifest['recognition_state'])
        for name, identity in manifest['files'].items():
            self.assertEqual(identity['sha256'], hashlib.sha256(files[name]).hexdigest())

    def test_exact_readback_not_fabricated_by_receipt(self):
        r = record()
        client = Mock()
        client.raw.return_value = event(r)
        _, manifest = report.build(r, account(), client=client)
        self.assertIn('exact recognition readback verified', manifest['recognition_state'])
        client.raw.assert_called_once_with(r['event_id'])
        changed = copy.deepcopy(r)
        changed['outcome']['title'] = 'A different result'
        client.raw.return_value = event(changed)
        with self.assertRaises(report.outcomes.OutcomeError): report.build(r, account(), client=client)

    def test_escaping_and_audience_review(self):
        a = account()
        a['summary'] = '<script>alert(1)</script> ![image](https://example.invalid/collect)'
        files, _ = report.build(record(), a)
        self.assertNotIn(b'<script>', files['index.html'])
        self.assertNotIn(b'<img', files['index.html'])
        self.assertIn(b'&lt;script&gt;', files['index.html'])
        self.assertIn(b'- ` <script>alert(1)</script> ![image](https://example.invalid/collect) `', files['report.md'])
        for mutate in ['review', 'field', 'version', 'empty']:
            invalid = account()
            if mutate == 'review': invalid['audience_reviewed'] = False
            if mutate == 'field': invalid['raw_private_text'] = 'not allowed'
            if mutate == 'version': invalid['version'] = True
            if mutate == 'empty': invalid['discussion'] = []
            with self.subTest(mutate=mutate), self.assertRaises(report.outcomes.OutcomeError): report.build(record(), invalid)

    def test_cli_deterministic_bundle_preserves_existing_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rec = root / 'record.json'; rec.write_text(json.dumps(record()))
            narration = root / 'narrative.json'; narration.write_text(json.dumps(account()))
            output = root / 'bundle'
            argv = [sys.executable, str(ROOT / 'report.py'), str(rec), '--narrative', str(narration), '--output', str(output)]
            r = subprocess.run(argv, text=True, capture_output=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            receipt = json.loads(r.stdout)
            self.assertFalse(receipt['published'])
            self.assertIn('draft', receipt['recognition_state'])
            before = {p.name: p.read_bytes() for p in output.iterdir()}
            again = subprocess.run(argv, text=True, capture_output=True)
            self.assertNotEqual(again.returncode, 0)
            self.assertEqual(before, {p.name: p.read_bytes() for p in output.iterdir()})
            other = root / 'second'
            files, _ = report.build(record(), account()); report.write_bundle(other, files)
            self.assertEqual(before, {p.name: p.read_bytes() for p in other.iterdir()})

    def test_bundle_failure_rolls_back_only_owned_files(self):
        from unittest.mock import patch
        import os
        files, _ = report.build(record(), account())
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / 'bundle'
            original = os.rename
            count = 0
            def interrupted(source, target):
                nonlocal count
                count += 1
                if count == 2:
                    raise OSError('synthetic interruption')
                return original(source, target)
            with patch.object(report.os, 'rename', side_effect=interrupted):
                with self.assertRaises(OSError): report.write_bundle(output, files)
            self.assertFalse(output.exists())
            report.write_bundle(output, files)
            self.assertEqual(set(p.name for p in output.iterdir()), set(files))
            foreign_output = Path(tmp) / 'foreign'
            count = 0
            def with_foreign(source, target):
                nonlocal count
                count += 1
                if count == 2:
                    replacement = foreign_output / 'replacement'
                    replacement.write_text('foreign')
                    replacement.replace(foreign_output / 'index.html')
                    raise OSError('synthetic interruption')
                return original(source, target)
            with patch.object(report.os, 'rename', side_effect=with_foreign):
                with self.assertRaises(OSError): report.write_bundle(foreign_output, files)
            self.assertEqual((foreign_output / 'index.html').read_text(), 'foreign')

    def test_authoring_contract_not_list_first(self):
        procedure = (ROOT / 'add-accomplishment.md').read_text()
        self.assertIn('/add-accomplishment', procedure)
        self.assertIn('do not default to listing', procedure.lower())
        for term in ['initiating prompt', 'private evidence', 'accomplishment artifact', 'exact Candystore readback', 'terminal verified']:
            self.assertIn(term, procedure)
        self.assertIn('## Deterministic retrieval stays in the CLI', procedure)
        self.assertIn('outcomes.py list', procedure)


if __name__ == '__main__':
    unittest.main()
