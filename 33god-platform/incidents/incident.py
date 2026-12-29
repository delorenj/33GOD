#!/usr/bin/env python3
"""Incident fact authoring and sanitized, reproducible report snapshots."""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from urllib.parse import quote, urlsplit
from urllib.request import urlopen
import uuid

PREFIX = 'bloodbank.system.incident.'
ACTIONS = {'opened', 'recorded', 'resolved', 'reopened', 'corrected', 'report_linked'}


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')


def sha(value):
    return hashlib.sha256(value).hexdigest()


def state_dir():
    return Path(os.environ.get('INCIDENT_STATE_DIR', Path(os.environ.get('XDG_STATE_HOME', Path.home() / '.local/state')) / '33god/incidents'))


def emit_command():
    return shlex.split(os.environ.get('BLOODBANK_EMIT', str(Path.home() / 'code/33GOD/bloodbank/bin/bb-emit')))


def invoke(path, check=False):
    cmd = emit_command() + ['--replay-envelope', str(path), '--strict', '--ack', '--print-ids']
    if check:
        cmd.append('--check')
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode:
        raise ValueError('Bloodbank validation/publication failed: ' + p.stderr.strip())
    return p.stdout.strip()


def envelope(doc):
    action = doc.get('action') or str(doc.get('type', '')).removeprefix(PREFIX)
    if action not in ACTIONS or not isinstance(doc.get('data'), dict):
        raise ValueError('input must have action and data')
    data = doc['data']
    refs = list(data.get('source_refs', []))
    if isinstance(data.get('source_prompt'), dict): refs.append(data['source_prompt'])
    for ref in refs:
        if isinstance(ref, dict) and ref.get('text') is not None and ref.get('text_sha256') is not None:
            if sha(ref['text'].encode('utf-8')) != ref['text_sha256']:
                raise ValueError('source text digest mismatch')
    iid = str(uuid.UUID(data['incident_id']))
    eid = str(uuid.UUID(doc['id'])) if doc.get('id') else str(uuid.uuid4())
    typ = PREFIX + action
    return {'specversion': '1.0', 'id': eid, 'source': 'urn:33god:service:incidents',
            'type': typ, 'subject': 'bloodbank.evt.system.incident.' + action,
            'time': doc.get('time') or datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'),
            'datacontenttype': 'application/json', 'correlationid': iid,
            'causationid': doc.get('causationid'), 'producer': '33god-platform', 'service': 'incidents',
            'domain': 'system', 'schemaref': typ + '.v1',
            'dataschema': 'apicurio://holyfields/' + typ + '/versions/1', 'kind': 'event',
            'actor': doc.get('actor', {'type': 'service', 'agent_id': 'bloodbank.service.incidents', 'cli': None, 'provider': None, 'model': None}),
            'ordering_key': 'incident:' + iid, 'data': data}


def write_exclusive(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, temporary = tempfile.mkstemp(prefix='.freeze-', dir=path.parent)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, 'wb') as f:
            f.write(raw); f.flush(); os.fsync(f.fileno())
        try: os.link(temporary, path)
        except FileExistsError: return False
        fd = os.open(path.parent, os.O_RDONLY)
        try: os.fsync(fd)
        finally: os.close(fd)
        return True
    finally:
        os.unlink(temporary)


def record(doc, apply=False):
    event = envelope(doc)
    raw = encoded(event)
    if len(raw) > 65536: raise ValueError('envelope exceeds 65536 bytes')
    # Check the exact bytes before creating the durable spool; no network.
    with tempfile.TemporaryDirectory(prefix='incident-check-', dir=os.environ.get('INCIDENT_TMP_DIR')) as tmp:
        path = Path(tmp) / 'envelope.json'; path.write_bytes(raw); invoke(path, True)
    if not apply: return {'state': 'validated', 'event': event}
    path = state_dir() / 'events' / (event['id'] + '.json')
    if not write_exclusive(path, raw):
        old = json.loads(path.read_bytes())
        # Time is frozen on first attempt, even if the caller did not supply one.
        if 'time' not in doc: event['time'] = old['time']
        if encoded(event) != path.read_bytes(): raise ValueError('event ID already spooled with different content')
    receipt = invoke(path)
    return {'state': 'acknowledged', 'id': event['id'], 'receipt': receipt, 'spool': str(path)}


def replay(event_id=None):
    folder = state_dir() / 'events'
    paths = [folder / (str(uuid.UUID(event_id)) + '.json')] if event_id else sorted(folder.glob('*.json'))
    results = []
    for path in paths:
        try: results.append({'id': path.stem, 'receipt': invoke(path)})
        except (OSError, ValueError) as exc: results.append({'id': path.stem, 'error': str(exc)})
    return results


def api(path):
    base = os.environ.get('CANDYSTORE_URL', 'https://candystore.delo.sh').rstrip('/')
    with urlopen(base + path, timeout=30) as r:
        return json.load(r)


def get_incident(iid):
    iid = str(uuid.UUID(iid))
    pages = []
    offset = 0
    while True:
        page = api('/incidents/' + iid + '?limit=100&offset=' + str(offset))
        if not isinstance(page, dict) or not isinstance(page.get('history'), list) or page.get('incident_id', iid) != iid:
            raise ValueError('invalid Candystore incident response')
        if page.get('offset', offset) != offset or page.get('complete') is False:
            raise ValueError('Candystore history incomplete')
        pages.append(page)
        count = len(page['history'])
        offset += count
        if not page.get('has_more'): break
        if not count: raise ValueError('Candystore pagination did not advance')
    first = pages[0]
    for page in pages:
        if any(page.get(k) != first.get(k) for k in ('history_total', 'state', 'state_event_id', 'conflicts')):
            raise ValueError('incident changed while reading history; retry')
    history = [e for page in pages for e in page['history']]
    if first.get('history_total', len(history)) != len(history): raise ValueError('Candystore history count mismatch')
    if len({e['id'] for e in history}) != len(history): raise ValueError('duplicate events across history pages')
    first['history'] = history
    return first


def causal_order(events):
    by_id = {}
    for event in events:
        if not isinstance(event, dict) or not event.get('id') or not isinstance(event.get('data'), dict):
            raise ValueError('invalid history envelope')
        eid = event['id']
        if eid in by_id: raise ValueError('duplicate event ID in history')
        by_id[eid] = event
    remaining, ordered = set(by_id), []
    while remaining:
        ready = []
        for eid in remaining:
            e = by_id[eid]; d = e['data']
            deps = [e.get('causationid'), d.get('previous_state_event_id'), d.get('action_event_id'), d.get('supersedes_event_id')]
            if not any(dep in remaining for dep in deps): ready.append(eid)
        if not ready: raise ValueError('history contains cyclic causal references')
        eid = min(ready, key=lambda x: (str(by_id[x].get('time', '')), x))
        ordered.append(by_id[eid]); remaining.remove(eid)
    return ordered


def safe_url(value):
    if not isinstance(value, str): return None
    try: u = urlsplit(value)
    except ValueError: return None
    allowed = set(os.environ.get('INCIDENT_PUBLIC_HOSTS', 's3.delo.sh,github.com').split(','))
    if u.scheme != 'https' or u.hostname not in allowed or u.username or u.password or u.query or u.fragment or any(ord(c) < 33 for c in value): return None
    return value


def manifest_for(incident):
    # report_linked is excluded: linking this very snapshot must not create a new revision.
    events = causal_order([e for e in incident['history'] if e.get('type') != PREFIX + 'report_linked'])
    gaps, refs = [], []
    for e in events:
        d = e['data']; sources = list(d.get('source_refs') or [])
        if isinstance(d.get('source_prompt'), dict): sources.append(d['source_prompt'])
        for ref in sources:
            safe = {k: ref[k] for k in ('kind', 'availability', 'event_id', 'session_id', 'turn_id', 'text_sha256', 'relation') if k in ref}
            if ref.get('private_ref'): safe['private_ref_sha256'] = sha(ref['private_ref'].encode('utf-8'))
            refs.append(safe)
            if ref.get('availability') != 'available': gaps.append(safe)
    conflicts = [{'event_id': c.get('event_id'), 'reason': c.get('reason')} for c in incident.get('conflicts', []) if isinstance(c, dict)]
    return {'schema_version': 1, 'template_version': 1, 'incident_id': incident['incident_id'],
            'state': incident.get('state'), 'state_event_id': incident.get('state_event_id'),
            'conflicts': conflicts, 'events': [{'id': e['id'], 'sha256': sha(encoded(e))} for e in events],
            'sources': refs, 'coverage_gaps': gaps}, events


def md_text(value):
    text = html.escape(str(value), quote=True)
    return ''.join('\\' + c if c in '\\`*_{}[]()#+-.!|>' else c for c in text)


def report_text(incident, events, digest):
    lines = ['# Incident ' + incident['incident_id'], '', 'Status: ' + str(incident.get('state', 'unknown')), 'Snapshot SHA-256: ' + digest, '']
    sections = [('Original report', lambda a, d: a == 'opened'), ('Findings', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'finding'),
                ('Hypotheses and uncertainty', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'hypothesis'),
                ('Actions', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'action'),
                ('Checks', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'check'),
                ('Resolution, recurrence and corrections', lambda a, d: a in ('resolved', 'reopened', 'corrected')),
                ('Other investigation and occurrences', lambda a, d: a == 'recorded' and d.get('entry_kind') not in ('finding', 'hypothesis', 'action', 'check'))]
    for title, match in sections:
        lines += ['## ' + title, '']
        chosen = [e for e in events if match(e.get('type', '').removeprefix(PREFIX), e['data'])]
        if not chosen: lines += ['None recorded.', '']; continue
        for e in chosen:
            d = e['data']; lines += ['### ' + md_text(d.get('title') or d.get('summary') or e['id']), '',
                'Event: ' + md_text(e['id']) + ' · ' + md_text(d.get('occurred_at', '')), '', md_text(d.get('body', '')), '']
            if d.get('result'): lines += ['Result: ' + md_text(d['result']), '']
            if isinstance(d.get('source_prompt'), dict) and d['source_prompt'].get('text'):
                lines += ['Original report (sanitized source text):', '', md_text(d['source_prompt']['text']), '']
    lines += ['## Provenance and source gaps', '']
    for e in events:
        d = e['data']; sources = list(d.get('source_refs') or [])
        if isinstance(d.get('source_prompt'), dict): sources.append(d['source_prompt'])
        for r in sources:
            parts = [md_text(r.get('kind', 'source')), md_text(r.get('availability', 'unknown'))]
            for key in ('event_id', 'session_id', 'turn_id', 'text_sha256'):
                if r.get(key): parts.append(key + ': ' + md_text(r[key]))
            if safe_url(r.get('uri')): parts.append('Source: ' + md_text(r['uri']))
            lines += ['- ' + ' | '.join(parts)]
    if incident.get('conflicts'): lines += ['', 'Projection conflicts are present; consult the private incident history.']
    return '\n'.join(lines) + '\n'


def render(incident, output):
    manifest, events = manifest_for(incident); raw = encoded(manifest); digest = sha(raw)
    md = report_text(incident, events, digest)
    # Treat the entire report as data, not markup. URLs are plain text and never executable HTML.
    page = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Incident report</title><style>body{font:16px/1.55 system-ui;max-width:70ch;margin:2rem auto;padding:0 1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}</style><pre>' + html.escape(md) + '</pre></html>\n'
    output.mkdir(parents=True, exist_ok=True)
    (output / 'manifest.json').write_bytes(raw)
    (output / 'report.md').write_text(md, encoding='utf-8')
    (output / 'index.html').write_text(page, encoding='utf-8')
    return digest


def publisher_receipt(stdout):
    decoder = json.JSONDecoder(); obj, end = decoder.raw_decode(stdout.lstrip())
    tail = stdout.lstrip()[end:].strip()
    if not isinstance(obj, dict) or not obj.get('ok') or obj.get('entry_url') != tail: raise ValueError('invalid artifact receipt')
    return obj


def publish(incident, output, digest):
    receipt_path = state_dir() / 'reports' / (digest + '.json')
    if receipt_path.exists():
        return json.loads(receipt_path.read_bytes())
    if {p.name for p in output.iterdir()} != {'manifest.json', 'report.md', 'index.html'}:
        raise ValueError('output directory contains unexpected files; refusing publication')
    cmd = [sys.executable, os.environ.get('ARTIFACT_PUBLISH', str(Path.home() / '.agents/skills/artifacts/scripts/publish.py')), str(output), '--name', 'incident-' + incident['incident_id'] + '-' + digest, '--project', str(incident.get('project_id') or '33god')]
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode: raise ValueError('artifact publisher failed: ' + p.stderr.strip())
    receipt = publisher_receipt(p.stdout)
    write_exclusive(receipt_path, encoded(receipt))
    return receipt


def link_publication(incident, output, digest, receipt):
    if receipt.get('state') not in ('published', 'duplicate') or not receipt.get('ok'):
        return {'state': 'pending' if receipt.get('state') == 'pending' else 'unverified', 'command_id': receipt.get('command_id')}
    ids = receipt.get('event_ids')
    if not isinstance(ids, list) or len(ids) != 1: return {'state': 'awaiting_publication_event', 'command_id': receipt.get('command_id')}
    eid = str(uuid.UUID(ids[0])); event = api('/events/' + eid + '/raw')
    if event.get('id') != eid or event.get('type') != 'bloodbank.project.artifact.published': raise ValueError('publication event mismatch')
    artifact = event.get('data', {}).get('artifact', {})
    url = receipt.get('entry_url')
    if not safe_url(url) or artifact.get('entry_url') != url: raise ValueError('publication URL mismatch or not allowlisted')
    expected_name = 'incident-' + incident['incident_id'] + '-' + digest
    if artifact.get('name') != expected_name: raise ValueError('publication name mismatch')
    files = {item['path']: item for item in artifact.get('files', [])}
    for filename in ('manifest.json', 'report.md', 'index.html'):
        content = (output / filename).read_bytes()
        if files.get(filename, {}).get('sha256') != sha(content): raise ValueError('publication event file digest mismatch')
        remote = url if filename == 'index.html' else url.rsplit('/', 1)[0] + '/' + filename
        with urlopen(remote, timeout=30) as response:
            if response.read() != content: raise ValueError('published bytes mismatch')
    existing = [e for e in incident['history'] if e.get('type') == PREFIX + 'report_linked']
    for e in existing:
        if e['data'].get('manifest_sha256') == digest and e['data'].get('publication_event_id') == eid:
            return {'state': 'already_linked', 'event_id': e['id']}
    revision = max([e['data'].get('revision', 0) for e in existing] + [0]) + 1
    project = incident.get('project_id') or next(e['data']['project_id'] for e in incident['history'])
    doc = {'id': str(uuid.uuid5(uuid.UUID(incident['incident_id']), 'report:' + digest + ':' + eid)), 'action': 'report_linked',
           'data': {'incident_id': incident['incident_id'], 'project_id': project, 'occurred_at': event['time'],
                    'summary': 'Verified incident report', 'body': 'Published report snapshot.', 'source_refs': [],
                    'publication_event_id': eid, 'artifact_id': artifact['artifact_id'], 'revision': revision,
                    'manifest_sha256': digest, 'entry_url': url}}
    return record(doc, True)


def resolve(iid, action_id, apply):
    incident = get_incident(iid)
    if incident.get('conflicts'): raise ValueError('incident has conflicts')
    head = next((e for e in incident['history'] if e.get('id') == incident.get('state_event_id')), None)
    if incident.get('state') == 'resolved':
        if head and head.get('data', {}).get('action_event_id') == action_id:
            return {'state': 'already_resolved', 'id': head['id']}
        raise ValueError('incident is already resolved')
    actions = [e for e in incident['history'] if e.get('id') == action_id and e.get('type') == PREFIX + 'recorded' and e.get('data', {}).get('entry_kind') == 'action' and e['data'].get('result') == 'applied']
    if len(actions) != 1: raise ValueError('action must be an applied action in this incident')
    a = actions[0]['data']
    event_id = str(uuid.uuid5(uuid.UUID(iid), 'resolve:' + action_id + ':' + str(incident['state_event_id'])))
    return record({'id': event_id, 'action': 'resolved', 'data': {'incident_id': iid, 'project_id': a['project_id'], 'occurred_at': a['occurred_at'], 'summary': 'Corrective action applied', 'body': 'Resolved after the recorded corrective action was applied.', 'source_refs': [], 'action_event_id': action_id, 'previous_state_event_id': incident['state_event_id']}}, apply)


def main():
    p = argparse.ArgumentParser(); sub = p.add_subparsers(dest='cmd', required=True)
    rec = sub.add_parser('record'); rec.add_argument('input'); modes = rec.add_mutually_exclusive_group(required=True); modes.add_argument('--dry-run', action='store_true'); modes.add_argument('--apply', action='store_true')
    rep = sub.add_parser('replay'); rep.add_argument('id', nargs='?')
    rs = sub.add_parser('resolve'); rs.add_argument('id'); rs.add_argument('--action-event-id', required=True); modes = rs.add_mutually_exclusive_group(required=True); modes.add_argument('--dry-run', action='store_true'); modes.add_argument('--apply', action='store_true')
    r = sub.add_parser('report'); r.add_argument('id'); r.add_argument('--output', required=True); r.add_argument('--publish', action='store_true'); r.add_argument('--receipt', help='terminal receipt for a previously pending command')
    a = p.parse_args()
    try:
        if a.cmd == 'record': result = record(json.loads(Path(a.input).read_text()), a.apply)
        elif a.cmd == 'replay':
            result = replay(a.id)
            if any('error' in item for item in result): print(json.dumps(result, indent=2)); return 1
        elif a.cmd == 'resolve': result = resolve(str(uuid.UUID(a.id)), str(uuid.UUID(a.action_event_id)), a.apply)
        else:
            incident = get_incident(a.id); digest = render(incident, Path(a.output)); result = {'manifest_sha256': digest, 'state': 'rendered'}
            if a.publish:
                if a.receipt:
                    prior = json.loads((state_dir() / 'reports' / (digest + '.json')).read_bytes())
                    receipt = json.loads(Path(a.receipt).read_text())
                    if prior.get('state') != 'pending' or not prior.get('command_id') or receipt.get('command_id') != prior['command_id']:
                        raise ValueError('terminal receipt does not match pending command')
                else:
                    receipt = publish(incident, Path(a.output), digest)
                result['publication'] = receipt
                result['link'] = link_publication(incident, Path(a.output), digest, receipt)
        print(json.dumps(result, ensure_ascii=False, indent=2)); return 0
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as exc:
        print('incident: ' + str(exc), file=sys.stderr); return 1


if __name__ == '__main__': sys.exit(main())
