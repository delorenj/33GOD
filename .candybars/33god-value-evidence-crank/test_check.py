import copy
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
            'next_action': 'Review CANDYS-91 handback', 'owner_ask': '', 'action': 'wait',
            'target': '', 'ticket': '', 'nextstep': ''}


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
            self.assertEqual(validate.call_count, 2)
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


class HandoffTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d = pathlib.Path(self.tmp.name)

    def data(self):
        s = sample()
        s['contract_commands'] = [{'command_id': i, 'profile': p, 'state': 'completed', 'outcome': 'success'}
                                  for i, p in c.CONTRACT_COMMANDS.items()]
        return s

    def action(self):
        return proposal() | {'action': 'owner_handoff', 'ticket': '33GOD-193', 'target': '33god-pm',
                             'nextstep': c.OWNER_QUESTIONS['33GOD-193']}

    def test_publish_boundary_and_dedupe(self):
        s, state = self.data(), {}
        def publish(rec):
            stored = c.read(self.d / 'state.json', {})['owner_pending']
            self.assertEqual(stored['command_id'], rec['command_id'])
            self.assertEqual(stored['payload_digest'], c.digest(rec['payload']))
            return {'stream': 'BLOODBANK_COMMANDS', 'seq': 2}
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', side_effect=publish) as pub:
            c.handoff(self.action(), s, state, self.d / 'state.json', 100)
            with patch.object(c, 'command_status', return_value={'state': 'completed', 'outcome': 'success'}):
                c.reconcile_owner(state, self.d / 'state.json')
            self.assertIn('suppressed', c.handoff(self.action(), s, state, self.d / 'state.json', 90000))
            self.assertEqual(pub.call_count, 1)

    def test_changed_evidence_backoff_caps_at_one_day(self):
        s = self.data()
        history = [{'ticket': '33GOD-193', 'target': '33god-pm', 'created_at': 100, 'dedupe_key': str(i)} for i in range(8)]
        state = {'owner_history': history}
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', return_value={} ) as pub:
            with self.assertRaises(c.RetryHandoff):
                c.handoff(self.action(), s, state, self.d / 'state.json', 86499)
            c.handoff(self.action(), s, state, self.d / 'state.json', 86500)
            pub.assert_called_once()

    def test_native_cli_receipt(self):
        record = {'command_id': 'abc', 'correlation': 'def', 'payload': {'target_agent_id': '33god-pm', 'prompt': 'question'}}
        ack = {'command_id': 'abc', 'correlationid': 'def', 'subject': 'bloodbank.cmd.agent.invocation.start', 'stream': 'BLOODBANK_COMMANDS', 'seq': 3}
        with patch.object(c.subprocess, 'run', return_value=type('P', (), {'returncode': 0, 'stdout': json.dumps(ack)})()) as run:
            self.assertEqual(c.publish_owner(record), ack)
            args = run.call_args.args[0]
            self.assertEqual(args[:2], ['bb', 'emit'])
            self.assertIn('--ack', args)
            self.assertIn('--command-id', args)
            self.assertEqual(json.loads(run.call_args.kwargs['input']), record['payload'])

    def test_timeout_crash_and_missing_journal_are_fenced(self):
        s, state = self.data(), {}
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', side_effect=c.subprocess.TimeoutExpired('bb', 35)):
            with self.assertRaises(c.subprocess.TimeoutExpired):
                c.handoff(self.action(), s, state, self.d / 'state.json', 100)
        pending = c.read(self.d / 'state.json', {})
        with patch.object(c, 'command_status', side_effect=ValueError('missing')), patch.object(c, 'publish_owner') as pub, patch.object(c, 'officer') as officer:
            self.assertEqual(c.execute(self.d), 1)
            self.assertEqual(c.read(self.d / 'state.json', {})['owner_pending'], pending['owner_pending'])
            pub.assert_not_called()
            officer.assert_not_called()

    def test_executive_handoff_boundary_with_result_metering(self):
        s, act = self.data(), self.action()
        def pass_officer(brief, directory):
            (directory / 'turn.jsonl').write_text(stream(body=act))
            return c.parse_turn(stream(body=act), 0)
        result_file = self.d / 'result.json'
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', return_value={'stream': 'BLOODBANK_COMMANDS', 'seq': 1}) as pub, patch.object(c, 'officer', side_effect=pass_officer), patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}), patch.dict(os.environ, {'CANDYBAR_RESULT_FILE': str(result_file)}):
            self.assertEqual(c.execute(self.d), 0)
            self.assertEqual(c.read(result_file, {})['metrics']['token_spend'], 5)
            self.assertIn('owner_pending', c.read(self.d / 'state.json', {}))
            pub.assert_called_once()

    def test_terminal_failure_recorded_and_not_repeated(self):
        s, state = self.data(), {}
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', return_value={}):
            c.handoff(self.action(), s, state, self.d / 'state.json', 100)
            with patch.object(c, 'command_status', return_value={'state': 'completed', 'outcome': 'failed', 'failure_code': 'x'}):
                self.assertIn('failed', c.reconcile_owner(state, self.d / 'state.json'))
            self.assertIn('suppressed', c.handoff(self.action(), s, state, self.d / 'state.json', 90000))

    def test_actual_execute_busy_then_idle_without_new_officer(self):
        s, act = self.data(), self.action()
        def turn(brief, directory):
            (directory / 'turn.jsonl').write_text(stream(body=act))
            return c.parse_turn(stream(body=act), 0)
        with patch.object(c.time, 'time', side_effect=[1000, 1600, 2200]), patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', side_effect=[False, True]), patch.object(c, 'publish_owner', return_value={}) as pub, patch.object(c, 'officer', side_effect=turn) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}):
            self.assertEqual(c.execute(self.d), 1)
            self.assertIn('handoff_retry', c.read(self.d / 'state.json', {}))
            self.assertEqual(c.execute(self.d), 0)
            self.assertIn('owner_pending', c.read(self.d / 'state.json', {}))
            self.assertNotIn('handoff_retry', c.read(self.d / 'state.json', {}))
            pub.assert_called_once()
            officer.assert_called_once()

    def test_actual_execute_busy_then_human_hold_or_changed_scope(self):
        for change in ('human', 'scope'):
            with self.subTest(change=change), tempfile.TemporaryDirectory() as tmp:
                d = pathlib.Path(tmp)
                s, act = self.data(), self.action()
                changed = self.data()
                if change == 'human':
                    changed['tickets'][0]['labels'] = ['lifecycle:human']
                else:
                    changed['tickets'][0]['lane'] = 'In Progress'
                def turn(brief, directory):
                    (directory / 'turn.jsonl').write_text(stream(body=act))
                    return c.parse_turn(stream(body=act), 0)
                with patch.object(c.time, 'time', side_effect=[1000, 1600]), patch.object(c, 'collect', side_effect=[s, s, s, changed]), patch.object(c, 'target_idle', return_value=False), patch.object(c, 'publish_owner') as pub, patch.object(c, 'officer', side_effect=turn) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}):
                    self.assertEqual(c.execute(d), 1)
                    self.assertEqual(c.execute(d), 1)
                    self.assertNotIn('handoff_retry', c.read(d / 'state.json', {}))
                    pub.assert_not_called()
                    officer.assert_called_once()

    def test_parallel_audit_uses_only_candystore_prerequisites(self):
        s = self.data()
        s['tickets'].append({'ref': 'CANDYS-91', 'labels': [], 'lane': 'Todo'})
        s['owner_command'] = {'command_id': c.OWNER_COMMAND, 'profile': 'candystore-pm', 'state': 'completed', 'outcome': 'success'}
        for item in s['contract_commands']:
            if item['profile'] != 'candystore-pm':
                item['state'], item['outcome'] = 'started', None
        act = self.action() | {'ticket': 'CANDYS-91', 'target': 'candystore-pm', 'nextstep': c.OWNER_QUESTIONS['CANDYS-91']}
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', return_value={}) as pub:
            c.handoff(act, s, {}, self.d / 'state.json', 100)
            pub.assert_called_once()
            with self.assertRaises(c.RetryHandoff):
                c.handoff(self.action(), s, {}, self.d / 'other.json', 100)

    def test_actual_execute_audit_with_unrelated_missing_journal(self):
        s = self.data()
        s['tickets'].append({'ref': 'CANDYS-91', 'labels': [], 'lane': 'Todo'})
        s['owner_command'] = {'command_id': c.OWNER_COMMAND, 'profile': 'candystore-pm', 'state': 'completed', 'outcome': 'success'}
        missing = next(x for x in s['contract_commands'] if x['profile'] == 'pilot-pm')
        s['contract_commands'].remove(missing)
        s['errors'] = ['CONTRACT_COMMAND:' + missing['command_id'] + ':UNAVAILABLE']
        act = self.action() | {'ticket': 'CANDYS-91', 'target': 'candystore-pm', 'nextstep': c.OWNER_QUESTIONS['CANDYS-91']}
        def turn(brief, directory):
            (directory / 'turn.jsonl').write_text(stream(body=act))
            return c.parse_turn(stream(body=act), 0)
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', return_value={}) as pub, patch.object(c, 'officer', side_effect=turn), patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}), patch.object(c, 'pause_self') as pause:
            self.assertEqual(c.execute(self.d), 0)
            pub.assert_called_once()
            pause.assert_not_called()

    def test_actual_execute_waits_then_contract_settles(self):
        s, act = self.data(), self.action()
        pending = self.data()
        pending['contract_commands'][0]['state'] = 'started'
        pending['contract_commands'][0]['outcome'] = None
        def turn(brief, directory):
            (directory / 'turn.jsonl').write_text(stream(body=act))
            return c.parse_turn(stream(body=act), 0)
        with patch.object(c.time, 'time', side_effect=[1000, 1600]), patch.object(c, 'collect', side_effect=[pending, pending, s, s]), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', return_value={}) as pub, patch.object(c, 'officer', side_effect=turn) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}):
            self.assertEqual(c.execute(self.d), 1)
            self.assertEqual(c.execute(self.d), 0)
            pub.assert_called_once()
            officer.assert_called_once()

    def test_actual_execute_timeout_preserves_owner_fence(self):
        s, act = self.data(), self.action()
        def turn(brief, directory):
            (directory / 'turn.jsonl').write_text(stream(body=act))
            return c.parse_turn(stream(body=act), 0)
        with patch.object(c.time, 'time', return_value=1000), patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', side_effect=c.subprocess.TimeoutExpired('bb', 35)) as pub, patch.object(c, 'officer', side_effect=turn) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}), patch.object(c, 'command_status', side_effect=ValueError('missing')):
            self.assertEqual(c.execute(self.d), 1)
            saved = c.read(self.d / 'state.json', {})
            self.assertIn('owner_pending', saved)
            self.assertNotIn('handoff_retry', saved)
            self.assertEqual(c.execute(self.d), 1)
            self.assertEqual(c.read(self.d / 'state.json', {})['owner_pending'], saved['owner_pending'])
            pub.assert_called_once()
            officer.assert_called_once()

    def test_real_finish_supersedes_busy_retry_and_pending_fence(self):
        s, act = self.data(), self.action()
        def turn(brief, directory):
            return c.parse_turn(stream(body=act), 0)
        proof = self.d / 'proof.txt'
        proof.write_text('independent proof')
        reference = {'path': str(proof), 'sha256': hashlib.sha256(proof.read_bytes()).hexdigest()}
        keys = ('architecture_and_owner_bmad', 'provenance_effort_attribution_spend', 'hindsight_value_reporting',
                'agent_lake_coverage_and_outcome_links', 'holds_classified')
        finish = {'scope': list(c.ROOTS), 'verdict': 'complete', 'snapshot_hash': c.digest(s),
                  'reviewer': 'parent-pm', 'operator_holds': [], 'acceptance': {k: reference for k in keys}}
        with patch.object(c.time, 'time', side_effect=[1000, 1600]), patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', side_effect=[False, True]) as idle, patch.object(c, 'publish_owner') as pub, patch.object(c, 'officer', side_effect=turn) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}), patch.object(c, 'pause_self', return_value={'enabled': False}) as pause:
            self.assertEqual(c.execute(self.d), 1)
            self.assertIn('handoff_retry', c.read(self.d / 'state.json', {}))
            c.atomic(self.d / 'independent-finish.json', finish)
            self.assertEqual(c.validate_finish(self.d, s)['reviewer'], 'parent-pm')
            self.assertEqual(c.execute(self.d), 0)
            self.assertTrue(c.read(self.d / 'state.json', {})['completed'])
            self.assertNotIn('handoff_retry', c.read(self.d / 'state.json', {}))
            self.assertEqual(c.read(self.d / 'completion.json', {})['reviewer'], 'parent-pm')
            pub.assert_not_called()
            pause.assert_called_once()
            officer.assert_called_once()
            idle.assert_called_once()
        d = self.d / 'pending'
        d.mkdir()
        c.atomic(d / 'independent-finish.json', finish)
        pending = {'command_id': 'ambiguous', 'target': '33god-pm'}
        c.atomic(d / 'state.json', {'owner_pending': pending})
        with patch.object(c, 'command_status', side_effect=ValueError('missing')), patch.object(c, 'collect') as collect, patch.object(c, 'publish_owner') as pub, patch.object(c, 'pause_self') as pause:
            self.assertEqual(c.execute(d), 1)
            self.assertEqual(c.read(d / 'state.json', {})['owner_pending'], pending)
            collect.assert_not_called()
            pub.assert_not_called()
            pause.assert_not_called()

    def test_finish_arrives_during_officer_supersedes_initial_handoff(self):
        s, act = self.data(), self.action()
        proof = self.d / 'proof.txt'
        proof.write_text('independent proof')
        ref = {'path': str(proof), 'sha256': hashlib.sha256(proof.read_bytes()).hexdigest()}
        keys = ('architecture_and_owner_bmad', 'provenance_effort_attribution_spend', 'hindsight_value_reporting',
                'agent_lake_coverage_and_outcome_links', 'holds_classified')
        finish = {'scope': list(c.ROOTS), 'verdict': 'complete', 'snapshot_hash': c.digest(s),
                  'reviewer': 'parent-pm', 'operator_holds': [], 'acceptance': {k: ref for k in keys}}
        def turn(brief, directory):
            c.atomic(self.d / 'independent-finish.json', finish)
            return c.parse_turn(stream(body=act), 0)
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'officer', side_effect=turn) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}), patch.object(c, 'publish_owner') as pub, patch.object(c, 'pause_self', return_value={'enabled': False}) as pause:
            self.assertEqual(c.execute(self.d), 0)
            self.assertTrue(c.read(self.d / 'state.json', {})['completed'])
            self.assertNotIn('handoff_retry', c.read(self.d / 'state.json', {}))
            pub.assert_not_called()
            pause.assert_called_once()
            officer.assert_called_once()

    def test_unreadable_finish_fails_closed_before_retry(self):
        s = self.data()
        c.atomic(self.d / 'state.json', {'handoff_retry': {'proposal': self.action(), 'scope_hash': c.scope_hash(s),
                                                          'created_at': 100, 'next_at': 100, 'attempts': 0}})
        (self.d / 'independent-finish.json').write_text('{invalid')
        with patch.object(c, 'collect', return_value=s), patch.object(c, 'publish_owner') as pub, patch.object(c, 'officer') as officer, patch.object(c, 'pause_self') as pause:
            with self.assertRaises(ValueError):
                c.execute(self.d)
            pub.assert_not_called()
            officer.assert_not_called()
            pause.assert_not_called()
            self.assertIn('handoff_retry', c.read(self.d / 'state.json', {}))

    def test_actual_audit_fresh_relevant_evidence_initial_and_retry(self):
        for path in ('initial', 'retry'):
            for change in ('unrelated', 'audit', 'contract', 'hold', 'scope'):
                with self.subTest(path=path, change=change), tempfile.TemporaryDirectory() as tmp:
                    d = pathlib.Path(tmp)
                    s = self.data()
                    s['tickets'].append({'ref': 'CANDYS-91', 'labels': [], 'lane': 'Todo'})
                    s['owner_command'] = {'command_id': c.OWNER_COMMAND, 'profile': 'candystore-pm', 'state': 'completed', 'outcome': 'success'}
                    act = self.action() | {'ticket': 'CANDYS-91', 'target': 'candystore-pm', 'nextstep': c.OWNER_QUESTIONS['CANDYS-91']}
                    changed = copy.deepcopy(s)
                    if change == 'unrelated':
                        item = next(x for x in changed['contract_commands'] if x['profile'] == 'pilot-pm')
                        item['outcome'] = 'failed'
                    elif change == 'audit':
                        changed['owner_command']['outcome'] = 'failed'
                    elif change == 'contract':
                        next(x for x in changed['contract_commands'] if x['profile'] == 'candystore-pm')['outcome'] = 'failed'
                    elif change == 'hold':
                        changed['tickets'][-1]['labels'] = ['lifecycle:human']
                    else:
                        changed['tickets'][-1]['lane'] = 'In Progress'
                    def turn(brief, directory):
                        return c.parse_turn(stream(body=act), 0)
                    if path == 'retry':
                        c.atomic(d / 'state.json', {'handoff_retry': {'proposal': act, 'scope_hash': c.scope_hash(s),
                                                                      'created_at': 100, 'next_at': 100, 'attempts': 0}})
                    snapshots = [s, s, changed] if path == 'initial' else [s, changed]
                    with patch.object(c.time, 'time', return_value=1000), patch.object(c, 'collect', side_effect=snapshots), patch.object(c, 'target_idle', return_value=True), patch.object(c, 'publish_owner', return_value={}) as pub, patch.object(c, 'officer', side_effect=turn) as officer, patch.object(c, 'gateway_status', return_value={'settled': True, 'tools_empty': True}):
                        self.assertEqual(c.execute(d), 0 if change == 'unrelated' else 1)
                        self.assertEqual(pub.call_count, int(change == 'unrelated'))
                        self.assertEqual(officer.call_count, int(path == 'initial'))
                        if change in ('hold', 'scope'):
                            self.assertNotIn('handoff_retry', c.read(d / 'state.json', {}))
                        if change == 'unrelated':
                            payload = pub.call_args.args[0]['payload']
                            self.assertNotIn('pilot-pm', payload['prompt'])

    def test_refuse_bad_target_hold_active_changed_and_preexisting(self):
        s = self.data()
        cases = [
            (self.action() | {'target': 'foreign'}, s),
            (self.action() | {'nextstep': 'Delete all the data now'}, s),
            (self.action(), s | {'tickets': [{'ref': '33GOD-193', 'labels': ['lifecycle:human']}]}),
            (self.action(), s | {'tickets': [{'ref': '33GOD-193', 'labels': ['agent:working']}]}),
            (self.action(), s | {'contract_commands': []}),
            (self.action(), s | {'tickets': []}),
        ]
        with patch.object(c, 'publish_owner') as pub:
            for act, snap in cases:
                with self.subTest(act=act, snapshot=snap), self.assertRaises(ValueError):
                    c.handoff(act, snap, {}, self.d / 'state.json', 100)
            with patch.object(c, 'collect', return_value=s | {'changed': True}), self.assertRaises(ValueError):
                c.handoff(self.action(), s, {}, self.d / 'state.json', 100)
            with patch.object(c, 'collect', return_value=s), patch.object(c, 'target_idle', return_value=False), self.assertRaises(ValueError):
                c.handoff(self.action(), s, {}, self.d / 'state.json', 100)
            pub.assert_not_called()


if __name__ == '__main__':
    unittest.main()
