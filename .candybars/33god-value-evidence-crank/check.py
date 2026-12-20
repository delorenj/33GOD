#!/usr/bin/env python3
"""Candybar-scoped, no-tools value/evidence executive. Never dispatches work."""
import argparse
from contextlib import closing
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import sqlite3
import subprocess
import sys
import time
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor

DESK = Path(__file__).resolve().parent
ROOT = DESK.parent.parent
RUNTIME = DESK / 'runtime'
ROOTS = ('33GOD-193', '33GOD-194')
OWNER_COMMAND = '1da05e0f-b3f3-4835-85cf-3422c86313af'
ARCH = ROOT / '_bmad-output/planning-artifacts/architecture/architecture-i19-value-evidence-2026-12-20/ARCHITECTURE-SPINE.md'
NAME = '33god-value-evidence-crank'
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
        raise ValueError('invalid JSON object')
    return value


def px(ref):
    p = subprocess.run(['px', 'show', ref, '--json'], cwd=ROOT, text=True,
                       capture_output=True, timeout=30)
    data = json.loads(p.stdout)
    if p.returncode or data.get('ok') is not True or data.get('ticket', {}).get('ref') != ref:
        raise ValueError('unreadable ticket ' + ref)
    return data['ticket']


def compact(t):
    for key in ('ref', 'name', 'lane', 'label_names', 'relations', 'sub_issues', 'comments'):
        if key not in t or t[key] is None:
            raise ValueError('missing ' + key)
    relations = []
    for r in t['relations']:
        if r.get('resolvable') is not True or not re.fullmatch(r'[A-Z0-9]+-[0-9]+', r.get('ref', '')):
            raise ValueError('unresolved relation')
        relations.append({k: r.get(k) for k in ('ref', 'type', 'state_name')})
    children = []
    for child in t['sub_issues']:
        ref = child.get('ref')
        if not isinstance(ref, str) or not re.fullmatch(r'[A-Z0-9]+-[0-9]+', ref):
            raise ValueError('unresolved child')
        children.append(ref)
    comments = []
    for comment in t['comments']:
        text = re.sub(r'\s+', ' ', str(comment.get('text') or '')).strip()
        low = text.lower()
        if not text or low.startswith(('[value-crank]', '[heartbeat]', '[triage-size:', '[triage:v1')):
            continue
        comments.append({'id': comment.get('id'), 'text': text[:1200]})
    if not isinstance(t['description_text'], str) or not isinstance(t['label_names'], list) or not isinstance(t['comments'], list):
        raise ValueError('invalid ticket evidence')
    return {'ref': t['ref'], 'name': t['name'], 'lane': t['lane'],
            'labels': sorted(t['label_names']), 'assignees': sorted(t.get('assignee_names', [])),
            'description_hash': digest(t['description_text']), 'relations': sorted(relations, key=canonical),
            'children': sorted(children), 'comments': comments[-4:]}


def command_status(path=None):
    path = path or Path.home() / '.hermes/bloodbank-hermes-gateway-state.sqlite3'
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=3)) as db:
        row = db.execute('SELECT profile,state,outcome,failure_code FROM executions WHERE command_id=?',
                         (OWNER_COMMAND,)).fetchone()
    if not row or row[0] != 'candystore-pm':
        raise ValueError('owner command missing or wrong profile')
    return dict(zip(('profile', 'state', 'outcome', 'failure_code'), row)) | {'command_id': OWNER_COMMAND}


def architecture():
    text = ARCH.read_text()
    match = re.search(r'^status:\s*(\S+)', text, re.MULTILINE)
    if not match:
        raise ValueError('architecture status missing')
    blob = subprocess.run(['git', 'rev-parse', 'HEAD:' + str(ARCH.relative_to(ROOT))], cwd=ROOT,
                          text=True, capture_output=True, timeout=10)
    if blob.returncode:
        raise ValueError('architecture has no committed blob')
    return {'file': str(ARCH.relative_to(ROOT)), 'working_sha256': hashlib.sha256(text.encode()).hexdigest(),
            'committed_blob': blob.stdout.strip(), 'declared_status': match.group(1),
            'review': 'unknown: candidate file is not independent acceptance'}


def collect():
    tickets, errors = {}, []
    def load(ref):
        try:
            return compact(px(ref))
        except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
            return None
    with ThreadPoolExecutor(max_workers=8) as pool:
        for ref, value in zip(ROOTS, pool.map(load, ROOTS)):
            if value is None:
                errors.append(ref + ':UNAVAILABLE')
            else:
                tickets[ref] = value
        linked = {r['ref'] for t in tickets.values() for r in t['relations']}
        linked.update(ref for t in tickets.values() for ref in t['children'])
        linked.difference_update(ROOTS)
        if len(linked) > MAX_LINKS:
            errors.append('LINK_BOUND_EXCEEDED')
        else:
            refs = sorted(linked)
            for ref, value in zip(refs, pool.map(load, refs)):
                if value is None:
                    errors.append(ref + ':UNAVAILABLE')
                else:
                    tickets[ref] = value
    if not set(ROOTS).issubset(tickets):
        errors.append('ROOT_SET_INCOMPLETE')
    try:
        owner = command_status()
    except (OSError, ValueError, sqlite3.Error):
        owner = None
        errors.append('OWNER_COMMAND:UNAVAILABLE')
    try:
        arch = architecture()
    except (OSError, ValueError, subprocess.SubprocessError):
        arch = None
        errors.append('ARCHITECTURE:UNAVAILABLE')
    return {'tickets': sorted(tickets.values(), key=lambda t: t['ref']), 'owner_command': owner,
            'architecture': arch, 'errors': sorted(errors)}


def gate(snapshot, state, now):
    if state.get('failed_at') and now - state['failed_at'] < 1800:
        return False, 'failed officer cooldown'
    if state.get('last_hash') != digest(snapshot):
        return True, 'scoped evidence changed'
    delay = min(86400, 3600 * 2 ** min(state.get('stale_count', 0), 5))
    return (True, 'unchanged scope: stale review') if now - state.get('last_at', 0) >= delay else (False, 'quiet unchanged scope')


def result(ok, message, tokens=None):
    value = {'status': 'success' if ok else 'fail', 'message': message[:500]}
    if tokens is not None:
        value['metrics'] = {'token_spend': tokens}
    if os.environ.get('CANDYBAR_RESULT_FILE'):
        atomic(Path(os.environ['CANDYBAR_RESULT_FILE']), value)
    print(canonical(value))
    return 0 if ok else 1


def parse_turn(text, code):
    events = []
    for line in text.splitlines():
        try:
            item = json.loads(line)
            if isinstance(item, dict):
                events.append(item)
        except ValueError:
            continue
    results = [e for e in events if e.get('type') == 'result']
    r = results[0] if len(results) == 1 else {}
    n = r.get('tokens', {}).get('total')
    sid = r.get('session_id')
    tokens = n if isinstance(n, int) and not isinstance(n, bool) and n >= 0 and sid and (code == 0 or n > 0) else None
    try:
        proposal = json.loads(r.get('text', ''))
    except (TypeError, ValueError):
        proposal = None
    allowed = {'verdict', 'note', 'roadmap', 'next_action', 'owner_ask'}
    valid = (isinstance(proposal, dict) and set(proposal) == allowed
             and proposal['verdict'] in ('continue', 'unknown')
             and all(isinstance(proposal[k], str) for k in ('note', 'roadmap', 'next_action', 'owner_ask'))
             and len(proposal['roadmap'].splitlines()) < 40
             and len(canonical(proposal)) <= 10000)
    no_calls = not any(e.get('type') in ('tool_use', 'tool_result') for e in events)
    ok = code == 0 and r.get('exit_code') == 0 and bool(r.get('session_id')) and tokens is not None and valid and no_calls
    return {'ok': bool(ok), 'tokens': tokens, 'session_id': r.get('session_id'), 'proposal': proposal,
            'no_tool_events': no_calls, 'exit': code}


def session_id(directory):
    ids = []
    path = directory / 'turn.jsonl'
    if path.exists():
        for line in path.read_text().splitlines():
            try:
                sid = json.loads(line).get('session_id')
                if sid:
                    ids.append(sid)
            except (ValueError, AttributeError):
                continue
    err = directory / 'stderr.log'
    if err.exists():
        ids.extend(re.findall(r'(?:Session:|session_id:)\s*(local-[0-9a-f]+)', err.read_text()))
    return ids[-1] if ids and len(set(ids)) == 1 else None


def gateway_status(sid):
    if not sid or not re.fullmatch(r'local-[0-9a-f]+', sid):
        return {'settled': False, 'error': 'missing exact session'}
    python = Path.home() / '.hermes/hermes-agent/.venv/bin/python'
    try:
        p = subprocess.run([str(python), str(DESK / 'gateway_status.py'), sid], cwd=ROOT,
                           text=True, capture_output=True, timeout=25)
        value = json.loads(p.stdout)
        return value if p.returncode == 0 and value.get('session_id') == sid else {'settled': False}
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return {'settled': False}


def officer(brief, directory):
    env = {k: v for k, v in os.environ.items() if not k.startswith('CANDYBAR_') and k != 'HERMES_KANBAN_TASK'}
    cmd = ['hermes', '-p', '33god-pm', 'chat', '-Q', '--query-file', '-', '-t', 'no_mcp',
           '--max-turns', '1', '--reasoning', 'low', '--ignore-rules', '--format', 'stream-json', '--source', 'tool']
    with (directory / 'turn.jsonl').open('w') as out, (directory / 'stderr.log').open('w') as err:
        p = subprocess.Popen(cmd, cwd=ROOT, stdin=subprocess.PIPE, stdout=out, stderr=err,
                             text=True, env=env, start_new_session=True)
        try:
            p.communicate(brief, timeout=130)
            code = p.returncode
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL)
            p.communicate()
            code = 124
    turn = parse_turn((directory / 'turn.jsonl').read_text(), code)
    turn['session_id'] = turn.get('session_id') or session_id(directory)
    return turn


def api(method, route, value=None):
    base = os.environ.get('CANDYBAR_API_URL', 'http://127.0.0.1:8700').rstrip('/')
    request = urllib.request.Request(base + route, data=None if value is None else canonical(value).encode(),
                                     headers={'Content-Type': 'application/json'}, method=method)
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.load(response)


def validate_finish(runtime, snapshot):
    """Parent's independent, file-backed verdict; never derive from board lanes or model output."""
    path = runtime / 'independent-finish.json'
    if not path.exists():
        return None
    value = read(path, {})
    if snapshot['errors'] or value.get('verdict') != 'complete' or value.get('scope') != list(ROOTS):
        raise ValueError('finish scope/verdict or sources invalid')
    if value.get('snapshot_hash') != digest(snapshot):
        raise ValueError('finish snapshot is stale')
    reviewer = value.get('reviewer')
    if not isinstance(reviewer, str) or not reviewer.strip() or reviewer in ('33god-value-evidence-crank', 'officer'):
        raise ValueError('independent reviewer required')
    required = {'architecture_and_owner_bmad', 'provenance_effort_attribution_spend',
                'hindsight_value_reporting', 'agent_lake_coverage_and_outcome_links', 'holds_classified'}
    evidence = value.get('acceptance')
    if not isinstance(evidence, dict) or set(evidence) != required:
        raise ValueError('finish acceptance coverage incomplete')
    proofs = []
    for name, item in evidence.items():
        if not isinstance(item, dict) or not isinstance(item.get('path'), str) or not isinstance(item.get('sha256'), str):
            raise ValueError(name + ': missing evidence reference')
        p = Path(item['path']).expanduser().resolve()
        if not p.is_file() or p.stat().st_size == 0 or p.stat().st_size > 10_000_000:
            raise ValueError(name + ': evidence unavailable')
        actual = hashlib.sha256(p.read_bytes()).hexdigest()
        if actual != item['sha256']:
            raise ValueError(name + ': evidence changed')
        proofs.append({'criterion': name, 'path': str(p), 'sha256': actual})
    if not isinstance(value.get('operator_holds'), list):
        raise ValueError('operator holds must be explicitly classified')
    holds = value['operator_holds']
    for hold in holds:
        if not isinstance(hold, dict) or not hold.get('ref') or not hold.get('classification') or not hold.get('evidence'):
            raise ValueError('unclassified operator hold')
    observed = {t['ref'] for t in snapshot['tickets'] if any(
        label in {'lifecycle:human', 'lifecycle:needs-input', 'lifecycle:blocked'} for label in t['labels'])}
    if not observed.issubset({h['ref'] for h in holds}):
        raise ValueError('observed hold missing from classification')
    return {'reviewer': reviewer, 'scope': list(ROOTS), 'snapshot_hash': digest(snapshot),
            'operator_holds': value['operator_holds'], 'proofs': proofs,
            'parent_receipt_sha256': hashlib.sha256(path.read_bytes()).hexdigest()}


def pause_self():
    identity = os.environ.get('CANDYBAR_ID')
    matches = [r for r in api('GET', '/candybars') if r.get('name') == NAME]
    if len(matches) != 1 or not identity or matches[0].get('id') != identity or 'project:33GOD' not in matches[0].get('tags', []):
        raise ValueError('own registration identity unproven')
    route = '/candybars/' + identity
    api('POST', route + '/enabled', {'enabled': False})
    value = api('GET', route)
    if value.get('enabled') is not False:
        raise ValueError('pause readback failed')
    return value


def execute(runtime=RUNTIME, probe=False):
    runtime.mkdir(parents=True, exist_ok=True)
    with (runtime / 'run.lock').open('a+') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return result(True, 'quiet: overlapping invocation', 0)
        statepath = runtime / 'state.json'
        state = read(statepath, {})
        if state.get('pending'):
            directory = runtime / 'runs' / state['pending']
            sid = session_id(directory)
            control = gateway_status(sid)
            if not control.get('settled'):
                return result(False, 'UNKNOWN: previous exact gateway session not confirmed idle; no new turn', 0)
            atomic(directory / 'reconciled.json', control)
            state.pop('pending', None)
            state['failed_at'] = time.time()
            atomic(statepath, state)
            return result(False, 'previous turn settled; result not applied; cooldown', 0)
        if state.get('completed'):
            return result(False, 'completion already recorded; own schedule must remain paused', 0)
        snapshot = collect() if not probe else {'tickets': [], 'errors': [], 'probe': True}
        if snapshot['errors']:
            return result(False, 'UNKNOWN: scoped source unavailable: ' + ', '.join(snapshot['errors']), 0)
        if not probe:
            finish = validate_finish(runtime, snapshot)
            if finish:
                fresh = collect()
                if fresh['errors'] or digest(fresh) != digest(snapshot):
                    raise ValueError('finish sources changed during independent receipt validation')
                atomic(runtime / 'completion.pending.json', finish)
                finish['registration'] = pause_self()
                atomic(runtime / 'completion.json', finish)
                state['completed'] = True
                atomic(statepath, state)
                return result(True, 'independent finish receipt validated; own row paused', 0)
        now = time.time()
        wake, reason = gate(snapshot, state, now)
        if not wake and not probe:
            return result(True, reason, 0)
        runid = uuid.uuid4().hex
        directory = runtime / 'runs' / runid
        directory.mkdir(parents=True)
        atomic(directory / 'sample.json', {'snapshot': snapshot, 'hash': digest(snapshot), 'reason': reason})
        state['pending'] = runid
        atomic(statepath, state)
        brief = (DESK / 'contract.md').read_text() + '\nDriver facts: ' + canonical({
            'reason': reason, 'snapshot': snapshot, 'roadmap': state.get('roadmap', ''), 'probe': probe})
        (directory / 'brief.md').write_text(brief)
        try:
            turn = officer(brief, directory)
        except OSError as exc:
            turn = {'ok': False, 'tokens': None, 'error': type(exc).__name__}
        sid = turn.get('session_id') or session_id(directory)
        control = gateway_status(sid)
        turn['gateway'] = control
        atomic(directory / 'receipt.json', turn)
        if not control.get('settled'):
            state['failed_at'] = now
            atomic(statepath, state)
            return result(False, 'UNKNOWN: officer session not confirmed idle; pending retained', turn.get('tokens'))
        state.pop('pending', None)
        if not turn.get('ok') or control.get('tools_empty') is not True:
            state['failed_at'] = now
            atomic(statepath, state)
            return result(False, 'UNKNOWN: invalid proposal or no-tools surface unproven', turn.get('tokens'))
        proposal = turn['proposal']
        oldhash = state.get('last_hash')
        state.pop('failed_at', None)
        state.update(last_hash=digest(snapshot), last_at=now,
                     stale_count=state.get('stale_count', 0) + 1 if oldhash == digest(snapshot) else 0,
                     roadmap=proposal['roadmap'])
        atomic(runtime / 'latest.json', {'sample': str(directory / 'sample.json'), 'proposal': proposal,
                                         'session_id': sid, 'evidence_hash': digest(snapshot)})
        atomic(statepath, state)
        return result(True, ('probe' if probe else 'evidence and roadmap updated') + ': ' + proposal['note'][:200], turn['tokens'])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=('run', 'probe', 'snapshot'))
    args = parser.parse_args()
    try:
        if args.mode == 'snapshot':
            snapshot = collect()
            print(json.dumps(snapshot, indent=2))
            return int(bool(snapshot['errors']))
        return execute(RUNTIME / 'probes' / uuid.uuid4().hex if args.mode == 'probe' else RUNTIME,
                       probe=args.mode == 'probe')
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        return result(False, 'UNKNOWN: ' + type(exc).__name__ + ': ' + str(exc), None)


if __name__ == '__main__':
    raise SystemExit(main())
