import fcntl
from contextlib import closing
import hashlib
import importlib.util
import json
import os
import pathlib
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('check', pathlib.Path(__file__).with_name('check.py'))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


def sample():
    return {'tickets': [{'ref': '33GOD-193', 'labels': []}, {'ref': '33GOD-194', 'labels': []}],
            'errors': [], 'owner_command': {'state': 'completed', 'outcome': 'success'}}


def proposal():
    return {'verdict': 'continue', 'note': 'audit running', 'roadmap': 'Review audit handback',
            'next_action': 'Review CANDYS-91 handback', 'owner_ask': ''}


def stream(sid='local-abcd', body=None, tokens=5, tools=False):
    result = {'type': 'result', 'exit_code': 0, 'session_id': sid, 'text': json.dumps(body or proposal()),
              'tokens': {'total': tokens}}
    events = ([{'type': 'tool_use', 'name': 'terminal'}] if tools else []) + [result]
    return '\n'.join(json.dumps(e) for e in events)


class GateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d = pathlib.Path(self.tmp.name)

    def test_gate_change_quiet_stale_and_cap(self):
        s = sample()
        state = {'last_hash': c.digest(s), 'last_at': 100, 'stale_count': 0}
        self.assertFalse(c.gate(s, state, 200)[0])
        self.assertTrue(c.gate(s, state, 3700)[0])
        state['stale_count'] = 10
        self.assertFalse(c.gate(s, state, 86499)[0])
        self.assertTrue(c.gate(s, state, 86500)[0])
        self.assertTrue(c.gate(s, {}, 100)[0])
        self.assertFalse(c.gate(s, {'failed_at': 100}, 101)[0])

    def test_own_echo_quiet_external_evidence_wakes(self):
        t = {'ref': '33GOD-193', 'name': 'x', 'lane': 'Todo', 'label_names': [], 'description_text': 'scope',
             'relations': [], 'sub_issues': [], 'comments': [], 'updated_at': 'x'}
        a = c.compact(t)
        t['comments'] = [{'id': 'x', 'text': '[value-crank] hello'}]
        t['updated_at'] = 'y'
        self.assertEqual(a, c.compact(t))
        t['comments'] = [{'id': 'z', 'text': '[pm] owner accepts architecture'}]
        self.assertNotEqual(a, c.compact(t))

    def test_unresolved_relation_refused(self):
        t = {'ref': '33GOD-193', 'name': 'x', 'lane': 'Todo', 'label_names': [], 'comments': [],
             'relations': [{'ref': 'BB-1', 'resolvable': False}], 'sub_issues': []}
        with self.assertRaises(ValueError):
            c.compact(t)

    def test_model_protocol(self):
        self.assertTrue(c.parse_turn(stream(), 0)['ok'])
        self.assertFalse(c.parse_turn(stream(tools=True), 0)['ok'])
        self.assertFalse(c.parse_turn(stream(body=proposal() | {'verdict': 'complete'}), 0)['ok'])
        self.assertFalse(c.parse_turn(stream(body=proposal() | {'writes': []}), 0)['ok'])
        self.assertIsNone(c.parse_turn(stream(sid=''), 0)['tokens'])
        self.assertIsNone(c.parse_turn(stream(tokens=0), 124)['tokens'])

    def test_gateway_command_read_only_and_missing_unknown(self):
        p = self.d / 'gateway.sqlite'
        with closing(sqlite3.connect(p)) as db:
            db.execute('create table executions(command_id text, profile text, state text, outcome text, failure_code text)')
            db.execute('insert into executions values(?,?,?,?,?)', (c.OWNER_COMMAND, 'candystore-pm', 'completed', 'success', None))
            db.commit()
        self.assertEqual(c.command_status(p)['outcome'], 'success')
        with closing(sqlite3.connect(p)) as db:
            db.execute('delete from executions')
            db.commit()
        with self.assertRaises(ValueError):
            c.command_status(p)

    def test_overlap_never_calls_external(self):
        with (self.d / 'run.lock').open('a+') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with patch.object(c, 'collect') as collect, patch.object(c, 'officer') as officer:
                self.assertEqual(c.execute(self.d), 0)
                collect.assert_not_called()
                officer.assert_not_called()

    def test_officer_timeout_is_fenced_until_exact_idle(self):
        def timeout(brief, directory):
            (directory / 'turn.jsonl').write_text(json.dumps({'session_id': 'local-abcd'}) + '\n')
            return {'ok': False, 'tokens': None, 'session_id': 'local-abcd'}
        with patch.object(c, 'collect', return_value=sample()), patch.object(c, 'officer', side_effect=timeout) as officer, patch.object(c, 'gateway_status', return_value={'settled': False}):
            self.assertEqual(c.execute(self.d), 1)
            self.assertEqual(c.execute(self.d), 1)
            self.assertEqual(officer.call_count, 1)
            self.assertTrue(c.read(self.d / 'state.json', {})['pending'])
        with patch.object(c, 'gateway_status', return_value={'settled': True}) as gateway, patch.object(c, 'officer') as officer:
            self.assertEqual(c.execute(self.d), 1)
            gateway.assert_called_once_with('local-abcd')
            officer.assert_not_called()
            self.assertNotIn('pending', c.read(self.d / 'state.json', {}))

    def test_success_executes_no_tools_persists_then_quiets(self):
        def pass_officer(brief, directory):
            (directory / 'turn.jsonl').write_text(stream())
            return c.parse_turn(stream(), 0)
        with patch.object(c, 'collect', return_value=sample()), patch.object(c, 'officer', side_effect=pass_officer) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}):
            self.assertEqual(c.execute(self.d), 0)
            self.assertEqual(c.execute(self.d), 0)
            self.assertEqual(officer.call_count, 1)
            self.assertEqual(c.read(self.d / 'latest.json', {})['proposal']['next_action'], 'Review CANDYS-91 handback')

    def test_unknown_source_never_turn_or_finish(self):
        with patch.object(c, 'collect', return_value={'errors': ['ROOT:UNAVAILABLE']}), patch.object(c, 'officer') as officer, patch.object(c, 'pause_self') as pause:
            self.assertEqual(c.execute(self.d), 1)
            officer.assert_not_called()
            pause.assert_not_called()

    def test_finish_rejects_missing_proofs_and_holds(self):
        s = sample()
        finish = {'scope': list(c.ROOTS), 'verdict': 'complete', 'snapshot_hash': c.digest(s),
                  'reviewer': 'parent-pm', 'operator_holds': [], 'acceptance': {}}
        c.atomic(self.d / 'independent-finish.json', finish)
        with self.assertRaises(ValueError):
            c.validate_finish(self.d, s)
        evidence = self.d / 'evidence.txt'
        evidence.write_text('independent proof')
        proof = {'path': str(evidence), 'sha256': hashlib.sha256(evidence.read_bytes()).hexdigest()}
        keys = ('architecture_and_owner_bmad', 'provenance_effort_attribution_spend', 'hindsight_value_reporting',
                'agent_lake_coverage_and_outcome_links', 'holds_classified')
        finish['acceptance'] = {k: proof for k in keys}
        c.atomic(self.d / 'independent-finish.json', finish)
        self.assertEqual(c.validate_finish(self.d, s)['reviewer'], 'parent-pm')
        s['tickets'][0]['labels'] = ['lifecycle:human']
        finish['snapshot_hash'] = c.digest(s)
        c.atomic(self.d / 'independent-finish.json', finish)
        with self.assertRaises(ValueError):
            c.validate_finish(self.d, s)

    def test_completion_pauses_only_after_validated_receipt(self):
        with patch.object(c, 'collect', return_value=sample()), patch.object(c, 'validate_finish', return_value={'reviewer': 'parent'}) as validate, patch.object(c, 'pause_self', return_value={'enabled': False}) as pause, patch.object(c, 'officer') as officer:
            self.assertEqual(c.execute(self.d), 0)
            self.assertTrue((self.d / 'completion.pending.json').exists())
            self.assertFalse(c.read(self.d / 'completion.json', {})['registration']['enabled'])
            self.assertTrue(c.read(self.d / 'state.json', {})['completed'])
            self.assertEqual(c.execute(self.d), 1)
            validate.assert_called_once()
            pause.assert_called_once()
            officer.assert_not_called()

    def test_finish_changed_snapshot_never_pauses(self):
        changed = sample() | {'extra': 'changed'}
        with patch.object(c, 'collect', side_effect=[sample(), changed]), patch.object(c, 'validate_finish', return_value={'reviewer': 'parent'}), patch.object(c, 'pause_self') as pause:
            with self.assertRaises(ValueError):
                c.execute(self.d)
            pause.assert_not_called()

    def test_pause_readback_and_invocation_id(self):
        calls = []
        def api(method, path, value=None):
            calls.append((method, path, value))
            if path == '/candybars':
                return [{'id': 'mine', 'name': c.NAME, 'tags': ['project:33GOD']}]
            return {'enabled': False}
        with patch.object(c, 'api', side_effect=api), patch.dict(os.environ, {'CANDYBAR_ID': 'mine'}):
            self.assertFalse(c.pause_self()['enabled'])
        self.assertEqual(calls[1], ('POST', '/candybars/mine/enabled', {'enabled': False}))

    def test_pause_rejects_foreign_identity(self):
        with patch.object(c, 'api', return_value=[{'id': 'other', 'name': c.NAME, 'tags': ['project:33GOD']}]) as api, patch.dict(os.environ, {'CANDYBAR_ID': 'mine'}):
            with self.assertRaises(ValueError):
                c.pause_self()
            self.assertEqual(api.call_count, 1)


if __name__ == '__main__':
    unittest.main()
