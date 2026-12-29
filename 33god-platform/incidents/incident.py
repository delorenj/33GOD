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
from urllib.parse import urlsplit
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
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired as exc:
        raise ValueError('Bloodbank validation/publication timed out; frozen event remains available for replay') from exc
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
    base = os.environ.get('CANDYSTORE_URL', 'http://127.0.0.1:8683').rstrip('/')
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
            safe = {'owner_event_id': e['id'], **{k: ref[k] for k in ('kind', 'availability', 'event_id', 'session_id', 'turn_id', 'text_sha256', 'relation') if k in ref}}
            if ref.get('private_ref'): safe['private_ref_sha256'] = sha(ref['private_ref'].encode('utf-8'))
            refs.append(safe)
            if ref.get('availability') != 'available': gaps.append(safe)
    conflicts = [{'event_id': c.get('event_id'), 'reason': c.get('reason')} for c in incident.get('conflicts', []) if isinstance(c, dict)]
    return {'schema_version': 1, 'template_version': 2, 'incident_id': incident['incident_id'],
            'state': incident.get('state'), 'state_event_id': incident.get('state_event_id'),
            'conflicts': conflicts, 'events': [{'id': e['id'], 'sha256': sha(encoded(e))} for e in events],
            'sources': refs, 'coverage_gaps': gaps}, events


def md_text(value):
    text = html.escape(str(value), quote=True)
    return ''.join('\\' + c if c in '\\`*_{}[]()#+-.!|>' else c for c in text)


def report_sections():
    return [('Original report', lambda a, d: a == 'opened'), ('Findings', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'finding'),
                ('Hypotheses and uncertainty', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'hypothesis'),
                ('Actions', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'action'),
                ('Checks', lambda a, d: a == 'recorded' and d.get('entry_kind') == 'check'),
                ('Resolution, recurrence and corrections', lambda a, d: a in ('resolved', 'reopened', 'corrected')),
                ('Other investigation and occurrences', lambda a, d: a == 'recorded' and d.get('entry_kind') not in ('finding', 'hypothesis', 'action', 'check'))]


def report_text(incident, events, digest):
    opened = next((e['data'] for e in events if e.get('type') == PREFIX + 'opened'), {})
    title = opened.get('title') or opened.get('summary') or 'Incident'
    lines = ['# ' + md_text(title), '', 'Incident: ' + md_text(incident['incident_id']), 'Status: ' + md_text(incident.get('state', 'unknown')), 'Snapshot SHA-256: ' + digest, '']
    for title, match in report_sections():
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
            parts = ['owner_event_id: ' + md_text(e['id']), md_text(r.get('kind', 'source')), md_text(r.get('availability', 'unknown'))]
            for key in ('event_id', 'session_id', 'turn_id', 'text_sha256'):
                if r.get(key): parts.append(key + ': ' + md_text(r[key]))
            if safe_url(r.get('uri')): parts.append('Source: ' + md_text(r['uri']))
            lines += ['- ' + ' | '.join(parts)]
    if incident.get('conflicts'): lines += ['', 'Projection conflicts are present; consult the private incident history.']
    return '\n'.join(lines) + '\n'


def report_html(incident, events, digest):
    esc = lambda value: html.escape(str(value), quote=True)
    opened = next((e['data'] for e in events if e.get('type') == PREFIX + 'opened'), {})
    title = opened.get('title') or opened.get('summary') or 'Incident'
    page = ['<!doctype html><html lang="en"><head><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width,initial-scale=1">',
            '<title>' + esc(title) + ' · Incident report</title>',
            '<style>body{font:16px/1.6 system-ui,sans-serif;color:#172231;background:#f7f8fa;margin:0}'
            'main{max-width:75ch;margin:auto;padding:clamp(1rem,5vw,3rem)}'
            'h1{line-height:1.15}section{margin:2rem 0}article{background:white;border:1px solid #d7dee6;'
            'border-radius:.6rem;padding:1rem 1.2rem;margin:1rem 0}h3{margin:.1rem 0 .4rem}'
            'dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:.2rem 1rem}'
            'dt{font-weight:600}dd{margin:0;overflow-wrap:anywhere}code{overflow-wrap:anywhere}'
            '.body{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#114b87}'
            '@media(max-width:32rem){dl{display:block}dd{margin-bottom:.6rem}}</style></head><body><main>',
            '<header><p>Operational incident</p><h1>' + esc(title) + '</h1><dl>',
            '<dt>Status</dt><dd>' + esc(incident.get('state', 'unknown')) + '</dd>',
            '<dt>Incident ID</dt><dd><code>' + esc(incident['incident_id']) + '</code></dd>',
            '<dt>Snapshot SHA-256</dt><dd><code>' + esc(digest) + '</code></dd></dl></header>']
    for label, match in report_sections():
        page.append('<section><h2>' + esc(label) + '</h2>')
        chosen = [e for e in events if match(e.get('type', '').removeprefix(PREFIX), e['data'])]
        if not chosen: page.append('<p>None recorded.</p>')
        for event in chosen:
            data = event['data']
            page.append('<article><h3>' + esc(data.get('title') or data.get('summary') or event['id']) + '</h3>')
            page.append('<dl><dt>Event</dt><dd><code>' + esc(event['id']) + '</code></dd><dt>Occurred</dt><dd>' + esc(data.get('occurred_at', '')) + '</dd>')
            if data.get('result'): page.append('<dt>Result</dt><dd>' + esc(data['result']) + '</dd>')
            page.append('</dl><div class="body">' + esc(data.get('body', '')) + '</div>')
            source = data.get('source_prompt')
            if isinstance(source, dict) and source.get('text'):
                page.append('<h4>Original report (sanitized source text)</h4><blockquote class="body">' + esc(source['text']) + '</blockquote>')
            page.append('</article>')
        page.append('</section>')
    page.append('<section><h2>Provenance and source gaps</h2>')
    source_count = 0
    for event in events:
        data = event['data']; sources = list(data.get('source_refs') or [])
        if isinstance(data.get('source_prompt'), dict): sources.append(data['source_prompt'])
        for source in sources:
            source_count += 1
            page.append('<article><h3>' + esc(source.get('kind', 'source')) + '</h3><dl><dt>Incident fact ID</dt><dd><code>' + esc(event['id']) + '</code></dd><dt>Availability</dt><dd>' + esc(source.get('availability', 'unknown')) + '</dd>')
            for key, label in (('event_id', 'Source event ID'), ('session_id', 'Session ID'), ('turn_id', 'Turn ID'), ('text_sha256', 'Text SHA-256')):
                if source.get(key): page.append('<dt>' + label + '</dt><dd><code>' + esc(source[key]) + '</code></dd>')
            url = safe_url(source.get('uri'))
            if url: page.append('<dt>Source</dt><dd><a href="' + esc(url) + '">' + esc(url) + '</a></dd>')
            page.append('</dl></article>')
    if not source_count: page.append('<p>No sources recorded.</p>')
    if incident.get('conflicts'): page.append('<p>Projection conflicts are present; consult the private incident history.</p>')
    page.append('</section></main></body></html>\n')
    return ''.join(page)


def render(incident, output):
    manifest, events = manifest_for(incident); raw = encoded(manifest); digest = sha(raw)
    files = {'manifest.json': raw, 'report.md': report_text(incident, events, digest).encode('utf-8'),
             'index.html': report_html(incident, events, digest).encode('utf-8')}
    output.mkdir(parents=True, exist_ok=True)
    if {p.name for p in output.iterdir()} - set(files):
        raise ValueError('snapshot directory contains unexpected files')
    for name, content in files.items():
        path = output / name
        if path.is_symlink() or (path.exists() and (not path.is_file() or path.read_bytes() != content)):
            raise ValueError('snapshot directory already contains different bytes; choose a new output directory')
    for name, content in files.items():
        path = output / name
        if not write_exclusive(path, content) and (path.is_symlink() or path.read_bytes() != content):
            raise ValueError('snapshot directory changed concurrently; choose a new output directory')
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
    if receipt.get('state') not in ('published', 'duplicate', 'superseded') or not receipt.get('ok'):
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
    doc = {'id': str(uuid.uuid5(uuid.UUID(incident['incident_id']), 'report:' + digest + ':' + eid)), 'action': 'report_linked', 'causationid': eid,
           'data': {'incident_id': incident['incident_id'], 'project_id': project, 'occurred_at': event['time'],
                    'summary': 'Verified incident report', 'body': 'Published report snapshot.', 'source_refs': [],
                    'publication_event_id': eid, 'artifact_id': artifact['artifact_id'], 'revision': revision,
                    'manifest_sha256': digest, 'entry_url': url}}
    return record(doc, True)


def reconcile_publication(incident, output, digest, receipt):
    path = state_dir() / 'reports' / (digest + '.json')
    prior = json.loads(path.read_bytes())
    if prior.get('state') != 'pending' or not prior.get('command_id') or receipt.get('command_id') != prior['command_id']:
        raise ValueError('terminal receipt does not match pending command')
    if receipt.get('state') not in ('published', 'duplicate', 'superseded') or receipt.get('ok') is not True:
        raise ValueError('receipt is not a successful terminal publication')
    result = link_publication(incident, output, digest, receipt)
    if result.get('state') not in ('acknowledged', 'already_linked'):
        return result
    fd, temporary = tempfile.mkstemp(prefix='.receipt-', dir=path.parent)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, 'wb') as f:
            f.write(encoded(receipt)); f.flush(); os.fsync(f.fileno())
        os.replace(temporary, path)
        fd = os.open(path.parent, os.O_RDONLY)
        try: os.fsync(fd)
        finally: os.close(fd)
    finally:
        if os.path.exists(temporary): os.unlink(temporary)
    return result


def resolve(iid, action_id, apply):
    incident = get_incident(iid)
    if incident.get('conflicts'): raise ValueError('incident has conflicts')
    head = next((e for e in incident['history'] if e.get('id') == incident.get('state_event_id')), None)
    if head is None: raise ValueError('current state head missing from incident history')
    if incident.get('state') == 'resolved':
        if head and head.get('data', {}).get('action_event_id') == action_id:
            return {'state': 'already_resolved', 'id': head['id']}
        raise ValueError('incident is already resolved')
    actions = [e for e in incident['history'] if e.get('id') == action_id and e.get('type') == PREFIX + 'recorded' and e.get('data', {}).get('entry_kind') == 'action' and e['data'].get('result') == 'applied']
    if len(actions) != 1: raise ValueError('action must be an applied action in this incident')
    action = actions[0]; a = action['data']
    by_id = {e['id']: e for e in incident['history']}
    cursor, visited, reopened = head, set(), None
    while cursor:
        if cursor['id'] in visited: raise ValueError('cyclic state lineage')
        visited.add(cursor['id'])
        if cursor.get('type') == PREFIX + 'reopened':
            reopened = cursor; break
        predecessor = cursor.get('data', {}).get('previous_state_event_id')
        if predecessor and predecessor not in by_id: raise ValueError('missing state lineage')
        cursor = by_id.get(predecessor)
    if reopened:
        if any(e.get('type') == PREFIX + 'resolved' and e.get('data', {}).get('action_event_id') == action_id for e in incident['history']):
            raise ValueError('action was used for an earlier resolution')
        def moment(value):
            parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
            if parsed.utcoffset() is None: raise ValueError('incident times require timezone offsets')
            return parsed
        if moment(a['occurred_at']) < moment(reopened['data']['occurred_at']):
            raise ValueError('action predates current reopened episode')
        refs = a.get('source_refs', [])
        linked = action.get('causationid') == reopened['id'] or any(
            r.get('event_id') == reopened['id'] and r.get('relation') in ('derived_from', 'caused_by') for r in refs if isinstance(r, dict))
        if not linked: raise ValueError('action must explicitly reference the current reopened episode')
    event_id = str(uuid.uuid5(uuid.UUID(iid), 'resolve:' + action_id + ':' + str(incident['state_event_id'])))
    return record({'id': event_id, 'action': 'resolved', 'causationid': action_id, 'data': {'incident_id': iid, 'project_id': a['project_id'], 'occurred_at': a['occurred_at'], 'summary': 'Corrective action applied', 'body': 'Resolved after the recorded corrective action was applied.', 'source_refs': [], 'action_event_id': action_id, 'previous_state_event_id': incident['state_event_id']}}, apply)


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
                    receipt = json.loads(Path(a.receipt).read_text())
                    link = reconcile_publication(incident, Path(a.output), digest, receipt)
                else:
                    receipt = publish(incident, Path(a.output), digest)
                    link = link_publication(incident, Path(a.output), digest, receipt)
                result['publication'] = receipt
                result['link'] = link
        print(json.dumps(result, ensure_ascii=False, indent=2)); return 0
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as exc:
        print('incident: ' + str(exc), file=sys.stderr); return 1


if __name__ == '__main__': sys.exit(main())
