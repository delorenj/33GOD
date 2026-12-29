import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

path = Path(__file__).resolve().parents[1] / 'pushback.py'
spec = importlib.util.spec_from_file_location('pushback', path)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
E = '11111111-1111-4111-8111-111111111111'
E2 = '22222222-2222-4222-8222-222222222222'
C = '33333333-3333-4333-8333-333333333333'
D = '44444444-4444-4444-8444-444444444444'
O = '55555555-5555-4555-8555-555555555555'


def example():
    return {'event_id': E, 'correlation_id': C, 'causation_id': O, 'pushback': {
        'record_kind': m.KIND, 'format_version': 1, 'case_id': C, 'decision_id': D,
        'project': 'example', 'decision': 'Adopt correction', 'disposition': 'accepted',
        'criterion': 'Operator constraint', 'assessor': 'agent', 'assessment': 'Fits constraint',
        'before': 'Before', 'objection': 'Objection', 'after': 'After',
        'sources': [{'kind': 'event', 'role': 'objection', 'reference': 'conversation-turn', 'event_id': O, 'event_type': 'bloodbank.conversation.turn.started', 'availability': 'retained', 'author_basis': 'attended operator prompt'},
                    {'kind': 'provided_conversation', 'role': 'before', 'reference': 'inherited conversation', 'availability': 'snapshot only'}],
        'actions': ['plan committed'], 'gaps': ['before has no source event']}}


def event(r):
    return {'id': r['event_id'], 'type': m.TYPE, 'producer': m.PRODUCER, 'service': m.PRODUCER, 'source': 'service://operator-pushback', 'actor': {'type': 'service', 'agent_id': 'bloodbank.service.operator-pushback'}, 'correlationid': r['correlation_id'], 'causationid': r['causation_id'], 'data': m.payload(r)}


class Client:
    def __init__(self):
        self.events = {O: {'id': O, 'type': 'bloodbank.conversation.turn.started', 'data': {'prompt_text': 'Objection'}}}
    def raw(self, eid, missing_ok=False):
        if eid in self.events:
            return self.events[eid]
        if missing_ok:
            return None
        raise m.Error('not found')
    def get(self, path, params):
        return {'events': [{'id': e['id']} for e in self.events.values() if e.get('producer') == params['producer']]}


class PushbackTests(unittest.TestCase):
    def test_validation_and_gap(self):
        r = example()
        self.assertEqual(m.validate(r), r)
        self.assertIsNone(r['pushback']['sources'][1].get('event_id'))
        r['pushback']['sources'][0]['event_id'] = E2
        with self.assertRaises(m.Error): m.validate(r)

    def test_preview_and_record_retry_conflict(self):
        r, c = example(), Client()
        def runner(args, **kwargs):
            if '--check' not in args: c.events[E] = event(r)
            return subprocess.CompletedProcess(args, 0, b'{}', b'')
        self.assertEqual(m.record_action(r, c, False, runner)['status'], 'dry_run_validated')
        self.assertNotIn(E, c.events)
        self.assertEqual(m.record_action(r, c, True, runner)['status'], 'recorded')
        self.assertEqual(m.record_action(r, c, True, runner)['status'], 'already_recorded')
        changed = copy.deepcopy(r); changed['pushback']['assessment'] = 'different'
        with self.assertRaises(m.Error): m.record_action(changed, c, True, runner)

    def test_reassessment_and_conflicts(self):
        r, c = example(), Client(); c.events[E] = event(r)
        r2 = copy.deepcopy(r); r2['event_id'] = E2
        with self.assertRaises(m.Error): m.record_action(r2, c, True, lambda *a, **k: None)
        r2['pushback']['supersedes'] = E
        def runner(args, **kw):
            c.events[E2] = event(r2)
            return subprocess.CompletedProcess(args, 0, b'', b'')
        self.assertEqual(m.record_action(r2, c, True, runner)['status'], 'recorded')
        self.assertEqual([x['event_id'] for x in m.trace(c, E2)], [E2, E])
        heads, conflicts = m.resolve([r, r2]); self.assertEqual(heads, [r2]); self.assertFalse(conflicts)
        fork = copy.deepcopy(r2); fork['event_id'] = O
        self.assertTrue(m.resolve([r, r2, fork])[1])
        r2['pushback']['supersedes'] = C
        self.assertTrue(m.resolve([r, r2])[1])

    def test_missing_source_and_pending(self):
        r, c = example(), Client(); del c.events[O]
        with self.assertRaises(m.Error): m.record_action(r, c, True)
        c.events[O] = {'id': O, 'type': 'bloodbank.conversation.turn.started', 'data': {'prompt_text': 'Objection'}}
        def runner(*a, **kw): return subprocess.CompletedProcess(a, 0, b'', b'')
        self.assertEqual(m.record_action(r, c, True, runner)['status'], 'published_projection_pending')

    def test_render_immutable_and_escape(self):
        r = example(); r['pushback']['objection'] = '<script>alert(1)</script>'
        c = Client(); c.events[E] = event(r)
        manifest = m.snapshot(c, E)
        with tempfile.TemporaryDirectory() as tmp:
            first = m.render(manifest, tmp); second = m.render(manifest, tmp)
            self.assertEqual(first, second)
            root = Path(first['directory'])
            self.assertNotIn('<script>', (root / 'report.html').read_text())
            self.assertIn('&lt;script&gt;', (root / 'report.html').read_text())
            self.assertEqual(json.loads((root / 'manifest.json').read_text()), manifest)
            self.assertEqual(manifest['metrics']['status'], 'unavailable')
            (root / 'report.md').write_text('changed')
            with self.assertRaises(m.Error): m.render(manifest, tmp)

    def test_report_sections_viewport_and_safe_links(self):
        from html.parser import HTMLParser
        r = example(); r['pushback']['before'] = '[bad](javascript:alert(1)) <img src=x onerror=alert(1)>'
        r['pushback']['sources'][0]['reference'] = 'javascript:alert(1)'
        prior = copy.deepcopy(r); prior['event_id'] = E2; prior['pushback']['assessment'] = 'Earlier assessment'
        r['pushback']['supersedes'] = E2
        c = Client(); c.events[E] = event(r); c.events[E2] = event(prior)
        with tempfile.TemporaryDirectory() as tmp:
            result = m.render(m.snapshot(c, E), tmp); root = Path(result['directory'])
            page = (root / 'report.html').read_text(); md = (root / 'report.md').read_text()
            for name in ('Before: the recommendation', 'Operator objection', 'Assessment and criterion', 'After: the decision', 'Applied actions', 'Provenance references', 'Gaps and limitations', 'Metrics unavailable', 'History of reassessments'):
                self.assertIn(name, page); self.assertIn(name, md)
            self.assertIn('name="viewport"', page); self.assertIn('Earlier assessment', page)
            self.assertNotIn('<img src=x', page); self.assertNotIn('[bad](javascript:', md)
            class Links(HTMLParser):
                def __init__(self): super().__init__(); self.hrefs = []
                def handle_starttag(self, tag, attrs):
                    if tag == 'a': self.hrefs.extend(v for k, v in attrs if k == 'href')
            parser = Links(); parser.feed(page)
            self.assertEqual(parser.hrefs, ['manifest.json'])

    def test_report_link_independent_and_exact(self):
        import hashlib
        r = example(); c = Client(); c.events[E] = event(r)
        manifest = m.canonical(m.snapshot(c, E)).encode(); digest = hashlib.sha256(manifest).hexdigest()
        markdown, page = m.report_content(json.loads(manifest), digest)
        html_digest = hashlib.sha256(page.encode()).hexdigest()
        markdown_digest = hashlib.sha256(markdown.encode()).hexdigest()
        url = 'https://s3.delo.sh/projects/example/2026-12-28/report/report.html'
        c.events[E2] = {'id': E2, 'type': 'bloodbank.project.artifact.published', 'data': {'project': {'slug': 'example'}, 'artifact': {'host': 'minio-projects', 'entry_url': url, 'files': [{'path': 'manifest.json', 'sha256': digest}, {'path': 'report.html', 'sha256': html_digest}, {'path': 'report.md', 'sha256': markdown_digest}]}}}
        receipt = {'ok': True, 'state': 'published', 'event_ids': [E2], 'entry_url': url}
        def runner(args, **kwargs):
            self.assertIn('--check', args)
            self.assertEqual(json.loads(kwargs['input'])['record_kind'], m.REPORT_KIND)
            return subprocess.CompletedProcess(args, 0, b'', b'')
        result = m.link_report(c, E, receipt, manifest, False, runner)
        self.assertEqual(result['status'], 'dry_run_validated')
        self.assertEqual(m.link_report(c, E, receipt, manifest, False)['status'], 'dry_run_validated')
        # New defaults must not change verification of the previously frozen v1.
        with patch.object(m, 'LATEST_TEMPLATE_VERSION', 2), patch.dict(m.RENDERERS, {2: lambda *_: ('new markdown', 'new html')}):
            self.assertEqual(m.snapshot(c, E)['template_version'], 2)
            self.assertEqual(m.link_report(c, E, receipt, manifest, False, runner)['status'], 'dry_run_validated')
            with tempfile.TemporaryDirectory() as tmp:
                rendered = m.render(json.loads(manifest), tmp)
                self.assertEqual((Path(rendered['directory']) / 'report.html').read_text(), page)
        with tempfile.TemporaryDirectory() as tmp:
            bad = json.loads(manifest); bad['template_version'] = 999
            with self.assertRaises(m.Error): m.render(bad, tmp)
            with self.assertRaises(m.Error): m.link_report(c, E, receipt, m.canonical(bad).encode(), False, runner)
            del bad['template_version']
            with self.assertRaises(m.Error): m.render(bad, tmp)
        c.events[E2]['data']['artifact']['files'][2]['sha256'] = '0' * 64
        with self.assertRaises(m.Error): m.link_report(c, E, receipt, manifest, False, runner)
        c.events[E2]['data']['artifact']['files'][2]['sha256'] = markdown_digest
        self.assertEqual(result['report_link']['assessment_event_id'], E)
        def apply_runner(args, **kwargs):
            body = json.loads(kwargs['input']); eid = args[args.index('--id') + 1]
            c.events[eid] = {'id': eid, 'type': m.TYPE, 'producer': m.REPORT_PRODUCER, 'service': m.REPORT_PRODUCER, 'source': 'service://operator-pushback-reports', 'actor': {'type': 'service', 'agent_id': 'bloodbank.service.operator-pushback-reports'}, 'correlationid': C, 'causationid': E2, 'data': body}
            return subprocess.CompletedProcess(args, 0, b'', b'')
        self.assertEqual(m.link_report(c, E, receipt, manifest, True, apply_runner)['status'], 'recorded')
        self.assertEqual(m.link_report(c, E, receipt, manifest, True, apply_runner)['status'], 'already_recorded')
        links, _ = m.fetch_all(c, m.REPORT_PRODUCER, m.report_link_from_event)
        self.assertEqual(links[0]['data']['report_link']['entry_url'], url)
        self.assertEqual(m.read_event(c, E), r)
        receipt['entry_url'] = 'javascript:alert(1)'
        with self.assertRaises(m.Error): m.link_report(c, E, receipt, manifest, False, runner)
        receipt['entry_url'] = url; c.events[E2]['data']['artifact']['files'][1]['sha256'] = '0' * 64
        with self.assertRaises(m.Error): m.link_report(c, E, receipt, manifest, False, runner)

    def test_pagination_and_duplicate_decision(self):
        r, c = example(), Client(); c.events[E] = event(r)
        other = copy.deepcopy(r); other['event_id'] = E2; other['pushback']['case_id'] = E2
        with self.assertRaises(m.Error): m.record_action(other, c, True)
        with patch.object(m, 'PAGE_SIZE', 1), patch.object(m, 'MAX_PAGES', 1):
            records, coverage = m.fetch_all(c)
        self.assertEqual(len(records), 1)
        self.assertIn('page limit reached; results truncated', coverage['warnings'])

    def test_reject_spoofed_issuer_and_objection(self):
        r, c = example(), Client(); forged = event(r); forged['actor']['type'] = 'operator'
        with self.assertRaises(m.Error): m.from_event(forged)
        c.events[O]['data']['prompt_text'] = 'different'
        with self.assertRaises(m.Error): m.record_action(r, c, True)

    def test_actual_owner_offline_check(self):
        r = example(); c = Client()
        result = m.record_action(r, c, False)
        self.assertEqual(result['status'], 'dry_run_validated')

    def test_cli_list_filters(self):
        r = example(); c = Client(); c.events[E] = event(r)
        with patch.object(m, 'Client', return_value=c), patch('sys.stdout', new_callable=__import__('io').StringIO) as out:
            self.assertEqual(m.main(['list', '--project', 'example', '--source-event', O, '--assessor', 'agent', '--decision-id', D, '--disposition', 'accepted']), 0)
            self.assertEqual(len(json.loads(out.getvalue())['cases']), 1)
        with patch.object(m, 'Client', return_value=c), patch('sys.stdout', new_callable=__import__('io').StringIO) as out:
            m.main(['list', '--project', 'other'])
            self.assertEqual(json.loads(out.getvalue())['cases'], [])


if __name__ == '__main__': unittest.main()
