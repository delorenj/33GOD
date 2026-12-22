import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('desk', Path(__file__).with_name('desk.py'))
desk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(desk)


class DeskTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.state = patch.object(desk, 'STATE', Path(self.tmp.name))
        self.state.start()
        self.addCleanup(self.state.stop)

    def test_ambiguous_dispatch_is_reserved_before_send(self):
        def fail(*args, **kwargs):
            self.assertEqual(len(desk.dispatches()), 1)
            raise desk.subprocess.TimeoutExpired('bb', 40)
        with patch.object(desk.subprocess, 'run', side_effect=fail):
            first = desk.emit('pm', 'hello', 'ask', 'key')
            second = desk.emit('pm', 'hello', 'ask', 'key')
            other = desk.emit('pm', 'hello', 'ask', 'other')
        self.assertEqual(first['send_state'], 'unknown')
        self.assertIn('already sent', second['skipped'])
        self.assertIn('unresolved', other['skipped'])

    def test_pending_publication_is_not_verified_or_repeated(self):
        receipt = {'ok': True, 'state': 'pending', 'entry_url': 'https://example.test/index.html'}
        process = desk.subprocess.CompletedProcess([], 0, json.dumps(receipt) + '\n' + receipt['entry_url'], '')
        roster = {'dashboard': {'name': 'n', 'project': 'p', 'date': '2026-01-01'}}
        with patch.object(desk.subprocess, 'run', return_value=process) as run:
            self.assertIsNone(desk.publish('page', roster))
            self.assertIsNone(desk.publish('changed', roster))
            self.assertEqual(run.call_count, 1)

    def test_failed_refresh_does_not_mark_old_url_as_new_render(self):
        state = {'url': 'https://old.test', 'render_key': 'old', 'snapshot_hash': 'old'}
        desk.save_json(desk.STATE / 'desk.json', state)
        snap = {'tickets': {}, 'workstreams': [], 'errors': []}
        with patch.object(desk, 'refresh_receipts'), patch.object(desk, 'collect', return_value=snap), patch.object(desk, 'render', return_value='new'), patch.object(desk, 'publish', return_value=None):
            desk.refresh({})
        after = desk.load_json(desk.STATE / 'desk.json', {})
        self.assertEqual(after['render_key'], 'old')
        self.assertNotIn('published_at', after)

    def test_old_pass_is_rejected(self):
        path = desk.STATE / 'plan.json'
        path.write_text(json.dumps({'pass_id': 'old', 'summary': 'x'}))
        desk.save_json(desk.STATE / 'desk.json', {'analysis': {'pass_id': 'new'}})
        with patch.object(desk, 'collect') as collect:
            result = desk.apply_plan(path, {})
        self.assertTrue(result['errors'])
        collect.assert_not_called()

    def test_action_list_bounded(self):
        roster = {'workstreams': [], 'coordinator': 'pm'}
        self.assertTrue(desk.validate_plan({'summary': 'x', 'actions': [{}] * 21}, {'tickets': {}}, roster))

    def test_unrelated_board_churn_does_not_trigger_crawl(self):
        old = {'PJAN': {'PJAN-1': 'a', 'PJAN-2': 'a'}}
        self.assertFalse(desk.relevant_change(old, {'PJAN': {'PJAN-1': 'b', 'PJAN-2': 'a'}}, {'PJAN-2'}))
        self.assertTrue(desk.relevant_change(old, {'PJAN': {'PJAN-1': 'a', 'PJAN-2': 'b'}}, {'PJAN-2'}))
        self.assertTrue(desk.relevant_change(old, {'PJAN': {'PJAN-1': 'a', 'PJAN-2': 'a', 'PJAN-3': 'a'}}, set()))

    def test_lost_dispatch_expires(self):
        stale = desk.iso(desk.now() - desk.DISPATCH_EXPIRY - desk.dt.timedelta(minutes=1))
        desk.append_jsonl(desk.STATE / 'dispatch.jsonl', {'at': stale, 'agent': 'pm', 'command_id': 'x', 'purpose': 'ask'})
        with patch.object(desk, 'receipt', return_value=None):
            desk.refresh_receipts()
        self.assertEqual(desk.in_flight('pm'), [])

    def test_skipped_analysis_is_not_recorded_as_a_pass(self):
        desk.save_json(desk.STATE / 'snapshot.json', {'at': desk.iso(), 'roots': {}, 'gates': [], 'workstreams': [], 'tickets': {}})
        state = {'snapshot_hash': 'h'}
        with patch.object(desk, 'emit', return_value={'command_id': 'c', 'skipped': 'busy'}), \
             patch.object(desk, 'brief', return_value='b'):
            msg = desk.maybe_analyze({'coordinator': 'pm'}, state)
        self.assertIn('not sent', msg)
        self.assertNotIn('analysis', desk.load_json(desk.STATE / 'desk.json', {}))


if __name__ == '__main__':
    unittest.main()
