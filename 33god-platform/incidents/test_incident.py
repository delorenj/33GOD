import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import uuid

spec = importlib.util.spec_from_file_location('incident', Path(__file__).with_name('incident.py'))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
IID = '11111111-1111-4111-8111-111111111111'
A = '22222222-2222-4222-8222-222222222222'
B = '33333333-3333-4333-8333-333333333333'


def fact(eid=A, action='opened', **extra):
    data = {'incident_id': IID, 'project_id': 'infra', 'occurred_at': '2026-01-01T00:00:00Z', 'summary': 'Test', 'body': 'safe', 'source_refs': []}
    data.update(extra)
    return m.envelope({'id': eid, 'time': '2026-01-01T00:00:00Z', 'action': action, 'data': data})


def incident(events): return {'incident_id': IID, 'state': 'open', 'state_event_id': A, 'conflicts': [], 'history': events}


class Tests(unittest.TestCase):
    def test_order_and_manifest(self):
        first = fact(); second = fact(B, 'recorded', previous_state_event_id=A)
        one, order = m.manifest_for(incident([second, first])); two, _ = m.manifest_for(incident([first, second]))
        self.assertEqual(one, two); self.assertEqual([x['id'] for x in order], [A, B])
        linked = fact(str(uuid.uuid4()), 'report_linked')
        self.assertEqual(one, m.manifest_for(incident([first, second, linked]))[0])

    def test_sources_and_escaping(self):
        event = fact(body='<script>alert(1)</script>', source_prompt={'kind': 'event', 'availability': 'missing', 'event_id': B, 'text': '<img src=x onerror=alert(1)>', 'private_ref': 'git:private:secret'})
        event['data']['source_refs'] = [{'kind': 'git', 'availability': 'available', 'uri': 'javascript:alert(1)'}]
        with tempfile.TemporaryDirectory() as tmp:
            digest = m.render(incident([event]), Path(tmp))
            page = (Path(tmp) / 'index.html').read_text(); md = (Path(tmp) / 'report.md').read_text(); manifest = json.loads((Path(tmp) / 'manifest.json').read_bytes())
            self.assertNotIn('<script>', page); self.assertNotIn('<img', page); self.assertNotIn('<script>', md)
            self.assertNotIn('javascript:', md); self.assertNotIn('git:private:secret', json.dumps(manifest))
            self.assertEqual(len(manifest['coverage_gaps']), 1); self.assertEqual(digest, m.sha(m.encoded(manifest)))
        self.assertIsNone(m.safe_url('https://github.com.evil.test/path'))
        self.assertIsNone(m.safe_url('https://github.com/a?token=x'))

    def test_spool_duplicate_and_replay(self):
        doc = {'id': A, 'action': 'opened', 'data': fact()['data']}
        calls = []
        def invoke(path, check=False):
            calls.append((check, path.read_bytes()))
            if not check and len([c for c in calls if not c[0]]) == 1: raise ValueError('offline')
            return 'ok'
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'INCIDENT_STATE_DIR': tmp}), patch.object(m, 'invoke', side_effect=invoke):
            with self.assertRaises(ValueError): m.record(doc, True)
            result = m.record(doc, True); m.replay(A)
            sent = [raw for check, raw in calls if not check]
            self.assertEqual(sent[0], sent[1]); self.assertEqual(sent[1], sent[2]); self.assertEqual(result['id'], A)
            changed = dict(doc, data={**doc['data'], 'body': 'changed'})
            with self.assertRaises(ValueError): m.record(changed, True)

    def test_publication_states(self):
        self.assertEqual(m.link_publication(incident([]), Path('.'), 'abc', {'ok': True, 'state': 'pending', 'command_id': 'c'})['state'], 'pending')
        self.assertEqual(m.link_publication(incident([]), Path('.'), 'abc', {'ok': True, 'state': 'superseded'})['state'], 'unverified')
        self.assertEqual(m.link_publication(incident([]), Path('.'), 'abc', {'ok': True, 'state': 'published', 'event_ids': []})['state'], 'awaiting_publication_event')
        self.assertEqual(m.publisher_receipt('{"ok":true,"entry_url":"https://s3.delo.sh/a"}\nhttps://s3.delo.sh/a\n')['ok'], True)
        with self.assertRaises(ValueError): m.publisher_receipt('{"ok":true,"entry_url":"https://s3.delo.sh/a"}\nhttps://s3.delo.sh/b')
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'INCIDENT_STATE_DIR': tmp}), patch.object(m.subprocess, 'run') as run:
            run.return_value.returncode = 1; run.return_value.stderr = 'failed'
            with self.assertRaises(ValueError): m.publish(incident([]), Path(tmp), 'd')

    def test_terminal_publication_proves_files_before_link(self):
        from io import BytesIO
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp); model = incident([fact()]); digest = m.render(model, output)
            url = 'https://s3.delo.sh/projects/infra/report/index.html'
            artifact = {'artifact_id': B, 'name': 'incident-' + IID + '-' + digest, 'entry_url': url,
                        'files': [{'path': name, 'sha256': m.sha((output / name).read_bytes())} for name in ('index.html', 'manifest.json', 'report.md')]}
            event = {'id': B, 'type': 'bloodbank.project.artifact.published', 'time': '2026-01-01T00:00:00Z', 'data': {'artifact': artifact}}
            receipt = {'ok': True, 'state': 'published', 'event_ids': [B], 'entry_url': url}
            def read_url(uri, timeout): return BytesIO((output / uri.rsplit('/', 1)[-1]).read_bytes())
            with patch.object(m, 'api', return_value=event), patch.object(m, 'urlopen', side_effect=read_url), patch.object(m, 'record', return_value={'state': 'acknowledged'}) as record:
                self.assertEqual(m.link_publication(model, output, digest, receipt)['state'], 'acknowledged')
                self.assertEqual(record.call_args.args[0]['data']['publication_event_id'], B)
            artifact['files'][0]['sha256'] = '0' * 64
            with patch.object(m, 'api', return_value=event), patch.object(m, 'urlopen', side_effect=read_url), self.assertRaises(ValueError): m.link_publication(model, output, digest, receipt)

    def test_pagination(self):
        f1, f2 = fact(), fact(B, 'recorded')
        pages = [dict(incident([f1]), history_total=2, offset=0, has_more=True), dict(incident([f2]), history_total=2, offset=1, has_more=False)]
        with patch.object(m, 'api', side_effect=pages): self.assertEqual(len(m.get_incident(IID)['history']), 2)
        pages[1]['state'] = 'resolved'
        with patch.object(m, 'api', side_effect=pages), self.assertRaises(ValueError): m.get_incident(IID)

    def test_resolve_requires_applied_action(self):
        action = fact(B, 'recorded', entry_kind='action', result='failed')
        with patch.object(m, 'get_incident', return_value=incident([fact(), action])):
            with self.assertRaises(ValueError): m.resolve(IID, B, False)
        action['data']['result'] = 'applied'
        with patch.object(m, 'get_incident', return_value=incident([fact(), action])), patch.object(m, 'record', return_value={'state': 'validated'}) as rec:
            m.resolve(IID, B, False); self.assertEqual(rec.call_args.args[0]['data']['action_event_id'], B)


if __name__ == '__main__': unittest.main()
