import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('check', pathlib.Path(__file__).with_name('check.py'))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class GateTests(unittest.TestCase):
    def test_quiet_and_stale(self):
        s = {'tickets': [], 'errors': []}
        state = {'last_hash': c.digest(s), 'last_at': 100, 'stale_count': 0}
        self.assertEqual(c.gate(s, state, 200), (False, 'quiet unchanged scope'))
        self.assertEqual(c.gate(s, state, 3700), (True, 'unchanged actionable scope: stale review'))
        state['stale_count'] = 10
        self.assertFalse(c.gate(s, state, 100 + 86399)[0])
        self.assertTrue(c.gate(s, state, 100 + 86400)[0])

    def test_changed_and_failed(self):
        s = {'tickets': [], 'errors': ['unavailable']}
        self.assertTrue(c.gate(s, {}, 100)[0])
        self.assertFalse(c.gate(s, {'failed_at': 100}, 101)[0])

    def test_ignores_comments_and_heartbeats(self):
        t = {'ref': '33GOD-193', 'name': 'x', 'lane': 'Todo', 'label_names': [],
             'relations': [], 'sub_issues': [], 'comments': [], 'updated_at': 'x'}
        a = c.compact(t)
        t['comments'] = [{'text': 'own echo'}]
        t['updated_at'] = 'y'
        self.assertEqual(a, c.compact(t))

    def test_unresolved_relation_not_success(self):
        t = {'ref': '33GOD-193', 'name': 'x', 'lane': 'Todo', 'label_names': [],
             'relations': [{'ref': 'BB-1', 'resolvable': False}], 'sub_issues': []}
        with self.assertRaises(ValueError):
            c.compact(t)

    def test_scheduled_mode_fails_closed_before_external_actions(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(c, 'collect') as collect, patch.object(c, 'officer') as officer:
            self.assertEqual(c.execute(pathlib.Path(directory)), 1)
            collect.assert_not_called()
            officer.assert_not_called()

    def test_missing_token_or_terminal_refused(self):
        text = '{"type":"result","exit_code":0,"session_id":"x","text":"{}"}'
        self.assertFalse(c.parse_turn(text, 0, 'marker')['ok'])
        self.assertIsNone(c.parse_turn(text, 0, 'marker')['tokens'])


if __name__ == '__main__':
    unittest.main()
