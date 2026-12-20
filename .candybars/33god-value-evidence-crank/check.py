#!/usr/bin/env python3
"""Scoped Candybar progress executive; no private scheduler."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time
import uuid

DESK = Path(__file__).resolve().parent
ROOT = DESK.parent.parent
RUNTIME = DESK / 'runtime'
ROOTS = ('33GOD-193', '33GOD-194')
MAX_LINKS = 24


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.new')
    with tmp.open('w') as out:
        out.write(json.dumps(data, indent=2, sort_keys=True) + '\n')
        out.flush()
        os.fsync(out.fileno())
    os.replace(tmp, path)


def read(path, default):
    if not path.exists():
        return default
    value = json.loads(path.read_text())
    if not isinstance(value, dict):
        raise ValueError('invalid state')
    return value


def px(ref):
    p = subprocess.run(['px', 'show', ref, '--json'], cwd=ROOT, text=True,
                       capture_output=True, timeout=45)
    data = json.loads(p.stdout)
    if p.returncode or data.get('ok') is not True or data.get('ticket', {}).get('ref') != ref:
        raise ValueError('unreadable ticket ' + ref)
    return data['ticket']


def compact(t):
    for key in ('ref', 'name', 'lane', 'label_names', 'relations', 'sub_issues'):
        if key not in t:
            raise ValueError('missing ' + key)
    relations = []
    for r in t['relations']:
        if r.get('resolvable') is not True or not re.fullmatch(r'[A-Z0-9]+-[0-9]+', r.get('ref', '')):
            raise ValueError('unresolved relation')
        relations.append({k: r.get(k) for k in ('ref', 'type', 'state_name')})
    children = []
    for c in t['sub_issues']:
        ref = c.get('ref')
        if not isinstance(ref, str) or not re.fullmatch(r'[A-Z0-9]+-[0-9]+', ref):
            raise ValueError('unresolved child')
        children.append(ref)
    return {'ref': t['ref'], 'name': t['name'], 'lane': t['lane'],
            'labels': sorted(t['label_names']), 'assignees': sorted(t.get('assignee_names', [])),
            'description_hash': digest(t.get('description_text')), 'relations': sorted(relations, key=canonical),
            'children': sorted(children)}


def collect():
    tickets, errors = {}, []
    for ref in ROOTS:
        try:
            tickets[ref] = compact(px(ref))
        except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
            errors.append(ref + ':UNAVAILABLE')
    linked = set()
    for ticket in tickets.values():
        linked.update(r['ref'] for r in ticket['relations'])
        linked.update(ticket['children'])
    linked.difference_update(ROOTS)
    if len(linked) > MAX_LINKS:
        errors.append('LINK_BOUND_EXCEEDED')
    else:
        for ref in sorted(linked):
            try:
                tickets[ref] = compact(px(ref))
            except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
                errors.append(ref + ':UNAVAILABLE')
    return {'tickets': sorted(tickets.values(), key=lambda t: t['ref']), 'errors': sorted(errors)}


def gate(snapshot, state, now):
    h = digest(snapshot)
    if state.get('failed_at') and now - state['failed_at'] < 1800:
        return False, 'failed officer cooldown'
    if state.get('last_hash') != h:
        return True, 'scoped metadata changed'
    delay = min(86400, 3600 * 2 ** min(state.get('stale_count', 0), 5))
    if now - state.get('last_at', 0) >= delay:
        return True, 'unchanged actionable scope: stale review'
    return False, 'quiet unchanged scope'


def result(ok, message, tokens=None):
    value = {'status': 'success' if ok else 'fail', 'message': message[:500]}
    if tokens is not None:
        value['metrics'] = {'token_spend': tokens}
    if os.environ.get('CANDYBAR_RESULT_FILE'):
        atomic(Path(os.environ['CANDYBAR_RESULT_FILE']), value)
    print(canonical(value))
    return 0 if ok else 1


def parse_turn(text, code, marker):
    events = []
    for line in text.splitlines():
        try:
            event = json.loads(line)
            if isinstance(event, dict):
                events.append(event)
        except ValueError:
            pass
    results = [e for e in events if e.get('type') == 'result']
    r = results[0] if len(results) == 1 else {}
    n = r.get('tokens', {}).get('total')
    tokens = n if isinstance(n, int) and not isinstance(n, bool) and n >= 0 and r.get('session_id') else None
    tool = any(e.get('type') == 'tool_use' and e.get('name') == 'terminal' for e in events)
    observed = any(e.get('type') == 'tool_result' and e.get('name') == 'terminal'
                   and not e.get('is_error') and marker in e.get('output', '') for e in events)
    try:
        verdict = json.loads(r.get('text', ''))
    except (TypeError, ValueError):
        verdict = {}
    ok = (code == 0 and r.get('exit_code') == 0 and bool(r.get('session_id')) and tool
          and observed and tokens is not None and verdict.get('verdict') in ('continue', 'unknown', 'complete'))
    return {'ok': bool(ok), 'tokens': tokens, 'session_id': r.get('session_id'),
            'terminal_evidenced': tool and observed, 'verdict': verdict, 'exit': code}


def officer(brief, directory, marker):
    env = {k: v for k, v in os.environ.items() if not k.startswith('CANDYBAR_')}
    cmd = ['hermes', '-p', '33god-pm', 'chat', '-Q', '--query-file', '-', '-t',
           'terminal,file,no_mcp', '--max-turns', '4', '--reasoning',
           'low', '--ignore-rules', '--format', 'stream-json', '--source', 'tool']
    with (directory / 'turn.jsonl').open('w') as out, (directory / 'stderr.log').open('w') as err:
        p = subprocess.Popen(cmd, cwd=ROOT, stdin=subprocess.PIPE, stdout=out, stderr=err,
                             text=True, env=env, start_new_session=True)
        try:
            p.communicate(brief, timeout=180)
            code = p.returncode
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL)
            p.communicate()
            code = 124
    return parse_turn((directory / 'turn.jsonl').read_text(), code, marker)


def execute(runtime=RUNTIME, probe=False):
    runtime.mkdir(parents=True, exist_ok=True)
    with (runtime / 'run.lock').open('a+') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return result(True, 'quiet: overlapping invocation', 0)
        if not probe:
            return result(False, 'NOT READY: mutation enforcement and independent completion protocol require implementation and review', 0)
        statepath = runtime / 'state.json'
        state = read(statepath, {})
        if state.get('pending'):
            return result(False, 'UNKNOWN: previous turn may still run; reconcile exact session before retry', 0)
        snapshot = collect() if not probe else {'tickets': [], 'errors': []}
        now = time.time()
        wake, reason = gate(snapshot, state, now)
        if not wake and not probe:
            return result(not snapshot['errors'], reason + ('; sources UNKNOWN' if snapshot['errors'] else ''), 0)
        runid = uuid.uuid4().hex
        directory = runtime / 'runs' / runid
        directory.mkdir(parents=True)
        marker = 'VALUE_SAMPLE_VERIFIED_' + runid
        atomic(directory / 'sample.json', {'snapshot': snapshot, 'hash': digest(snapshot), 'marker': marker})
        state['pending'] = runid
        atomic(statepath, state)
        instruction = ('READ-ONLY PROBE: do not send, dispatch, write, change board, schedule or files. '
                       'Run exactly the terminal verification command below, then return JSON with verdict unknown, note and roadmap.'
                       if probe else (DESK / 'contract.md').read_text())
        verify = [sys.executable, '-I', str(DESK / 'check.py'), 'evidence', str(directory / 'sample.json')]
        brief = instruction + '\nDriver facts: ' + canonical({'reason': reason, 'snapshot': snapshot,
                 'verify_command': verify, 'roadmap': state.get('roadmap', ''), 'run': runid})
        (directory / 'brief.md').write_text(brief)
        try:
            turn = officer(brief, directory, marker)
        except OSError as exc:
            turn = {'ok': False, 'tokens': None, 'error': type(exc).__name__}
        atomic(directory / 'receipt.json', turn)
        if not turn['ok']:
            state['failed_at'] = now
            atomic(statepath, state)
            return result(False, 'UNKNOWN: officer failed or terminal/result unproven; pending retained', turn.get('tokens'))
        state.pop('pending', None)
        state.pop('failed_at', None)
        oldhash = state.get('last_hash')
        state.update(last_hash=digest(snapshot), last_at=now,
                     stale_count=state.get('stale_count', 0) + 1 if oldhash == digest(snapshot) else 0)
        verdict = turn['verdict']
        roadmap = verdict.get('roadmap', '')
        if not isinstance(roadmap, str) or len(roadmap.splitlines()) >= 40:
            roadmap = state.get('roadmap', '')
        state['roadmap'] = roadmap[:6000]
        atomic(statepath, state)
        if verdict.get('verdict') == 'complete':
            return result(False, 'completion deferred: independent acceptance and pause verification not implemented', turn['tokens'])
        return result(not snapshot['errors'], ('probe' if probe else 'PM pass') + ': terminal evidenced; ' + str(verdict.get('note', ''))[:200], turn['tokens'])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=('run', 'probe', 'snapshot', 'evidence'))
    parser.add_argument('path', nargs='?', type=Path)
    args = parser.parse_args()
    try:
        if args.mode == 'snapshot':
            snapshot = collect()
            print(json.dumps(snapshot, indent=2))
            return int(bool(snapshot['errors']))
        if args.mode == 'evidence':
            path = args.path.resolve()
            if not path.is_relative_to(RUNTIME.resolve()):
                raise ValueError('outside runtime')
            sample = read(path, {})
            if sample.get('hash') != digest(sample.get('snapshot')):
                raise ValueError('sample hash mismatch')
            print(sample['marker'])
            return 0
        return execute(RUNTIME / 'probes' / uuid.uuid4().hex if args.mode == 'probe' else RUNTIME,
                       probe=args.mode == 'probe')
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        return result(False, 'UNKNOWN: ' + type(exc).__name__ + ': ' + str(exc), None)


if __name__ == '__main__':
    raise SystemExit(main())
