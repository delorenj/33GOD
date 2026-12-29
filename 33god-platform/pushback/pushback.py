#!/usr/bin/env python3
"""Source-linked operator correction decisions, using Bloodbank and Candystore."""
import argparse
import hashlib
import html
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

# Reuse the existing platform Candystore and strict JSON primitives.
_spec = importlib.util.spec_from_file_location('platform_outcomes', Path(__file__).resolve().parent.parent / 'outcomes' / 'outcomes.py')
_shared = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_shared)
Client, Error = _shared.Client, _shared.OutcomeError
encoded, strict_json = _shared.encoded, _shared.strict_json
string, uuid = _shared.require_string, _shared.require_uuid
TYPE = 'bloodbank.repo.decision.recorded'
PRODUCER = 'operator-pushback'
KIND = 'operator_pushback'
PAGE_SIZE = 200
MAX_PAGES = 50


def validate(record):
    if not isinstance(record, dict) or len(encoded(record)) > 65536:
        raise Error('record must be an object at most 64 KiB')
    if set(record) != {'event_id', 'correlation_id', 'causation_id', 'pushback'}:
        raise Error('record must contain event_id, correlation_id, causation_id and pushback')
    for key in ('event_id', 'correlation_id', 'causation_id'):
        uuid(record[key], key)
    p = record['pushback']
    required = {'record_kind', 'format_version', 'case_id', 'decision_id', 'project', 'decision', 'disposition', 'criterion', 'assessor', 'assessment', 'before', 'objection', 'after', 'sources', 'actions', 'gaps'}
    if not isinstance(p, dict) or not required <= set(p) or set(p) - required - {'supersedes', 'related_records'}:
        raise Error('missing or unsupported pushback fields')
    if p['record_kind'] != KIND or type(p['format_version']) is not int or p['format_version'] != 1:
        raise Error('unsupported record kind or version')
    for key in ('case_id', 'decision_id'):
        uuid(p[key], key)
    for key in ('project', 'decision', 'criterion', 'assessor', 'assessment', 'before', 'objection', 'after'):
        string(p[key], key)
    if p['disposition'] not in ('accepted', 'partially_accepted', 'not_adopted', 'not_assessed'):
        raise Error('invalid disposition')
    if 'supersedes' in p:
        uuid(p['supersedes'], 'supersedes')
        if p['supersedes'] == record['event_id']:
            raise Error('event cannot supersede itself')
    for key in ('sources', 'actions', 'gaps'):
        if not isinstance(p[key], list) or (key == 'sources' and not p[key]):
            raise Error(key + ' must be an array' + (' with at least one entry' if key == 'sources' else ''))
    for key in ('actions', 'gaps', 'related_records'):
        if key in p:
            if not isinstance(p[key], list):
                raise Error(key + ' must be an array')
            for item in p[key]:
                string(item, key + ' entry')
    objection = False
    for source in p['sources']:
        if not isinstance(source, dict) or set(source) - {'kind', 'role', 'reference', 'event_id', 'event_type', 'sha256', 'availability', 'author_basis'}:
            raise Error('invalid source fields')
        for key in ('kind', 'role', 'reference', 'availability'):
            string(source.get(key), 'source ' + key)
        if source['kind'] not in ('event', 'git', 'provided_conversation', 'private_reference'):
            raise Error('unknown source kind')
        if source['kind'] == 'event':
            uuid(source.get('event_id'), 'source event_id')
            string(source.get('event_type'), 'source event_type')
            if source['role'] == 'objection' and source['event_id'] == record['causation_id']:
                objection = True
        elif 'event_id' in source:
            raise Error('only event sources may have event_id')
        if 'sha256' in source:
            import re
            if not isinstance(source['sha256'], str) or not re.fullmatch('[0-9a-f]{64}', source['sha256']):
                raise Error('source sha256 must be lowercase SHA-256')
        if 'author_basis' in source:
            string(source['author_basis'], 'source author_basis')
    if not objection:
        raise Error('causation_id must identify an objection event source')
    return record


def payload(record):
    p = record['pushback']
    return {'repo': p['project'], 'decision': p['decision'], 'record_kind': KIND, 'pushback': p}


def from_event(event):
    if not isinstance(event, dict) or event.get('type') != TYPE or event.get('producer') != PRODUCER:
        raise Error('not an operator-pushback decision event')
    actor = event.get('actor')
    if event.get('service') != PRODUCER or event.get('source') != 'service://operator-pushback' or not isinstance(actor, dict) or actor.get('type') != 'service' or actor.get('agent_id') != 'bloodbank.service.operator-pushback':
        raise Error('event issuer identity does not match pushback producer')
    data = event.get('data')
    if not isinstance(data, dict) or data.get('record_kind') != KIND:
        raise Error('malformed pushback data')
    record = {'event_id': event.get('id'), 'correlation_id': event.get('correlationid'), 'causation_id': event.get('causationid'), 'pushback': data.get('pushback')}
    validate(record)
    if payload(record) != data:
        raise Error('event data differs from canonical record')
    return record


def read_event(client, eid, missing_ok=False):
    event = client.raw(eid, missing_ok=missing_ok)
    return None if event is None else from_event(event)


def fetch_all(client):
    upper = datetime.now(timezone.utc).isoformat()
    records = {}
    warnings = []
    for page in range(MAX_PAGES):
        response = client.get('/events', {'type': TYPE, 'producer': PRODUCER, 'from': '1970-01-01T00:00:00Z', 'to': upper, 'limit': PAGE_SIZE, 'offset': page * PAGE_SIZE, 'total': 0})
        if not isinstance(response, dict):
            raise Error('malformed Candystore page')
        rows = response.get('events', response.get('rows'))
        if not isinstance(rows, list) or len(rows) > PAGE_SIZE:
            raise Error('malformed Candystore events page')
        for row in rows:
            if not isinstance(row, dict):
                raise Error('malformed feed row')
            eid = uuid(row.get('id'), 'feed event id')
            r = read_event(client, eid)
            if eid in records:
                if records[eid] != r:
                    raise Error('conflicting duplicate event id')
                warnings.append('duplicate page overlap')
            records[eid] = r
        if len(rows) < PAGE_SIZE:
            break
    else:
        warnings.append('page limit reached; results truncated')
    if page:
        warnings.append('multiple non-atomic pages; ordering and coverage uncertain')
    return list(records.values()), {'upper': upper, 'pages': page + 1, 'scope': 'online retained history only; non-atomic query', 'warnings': sorted(set(warnings))}


def resolve(records):
    by_id = {r['event_id']: r for r in records}
    groups = {}
    for r in records:
        groups.setdefault(r['pushback']['case_id'], []).append(r)
    heads, conflicts = [], []
    for case, group in groups.items():
        issues, superseded = [], set()
        identities = {(r['pushback']['decision_id'], r['pushback']['project']) for r in group}
        if len(identities) != 1:
            issues.append('case has inconsistent decision or project identity')
        for r in group:
            visited, current = set(), r
            while current['pushback'].get('supersedes'):
                eid = current['event_id']
                if eid in visited:
                    issues.append('supersession cycle')
                    break
                visited.add(eid)
                target = current['pushback']['supersedes']
                superseded.add(target)
                current = by_id.get(target)
                if current is None or current['pushback']['case_id'] != case:
                    issues.append('missing or cross-case supersession: ' + target)
                    break
        tips = [r for r in group if r['event_id'] not in superseded]
        if len(tips) != 1:
            issues.append('case does not have exactly one head')
        if issues:
            conflicts.append({'case_id': case, 'event_ids': sorted(r['event_id'] for r in group), 'issues': sorted(set(issues))})
        else:
            heads.append(tips[0])
    return heads, conflicts


def record_action(record, client, apply=False, runner=subprocess.run):
    validate(record)
    p = record['pushback']
    args = ['bb', 'emit', '--type', TYPE, '--id', record['event_id'], '--service', PRODUCER, '--producer', PRODUCER, '--source', 'service://operator-pushback', '--correlation', record['correlation_id'], '--causation', record['causation_id'], '--ordering-key', 'pushback:' + p['case_id'], '--actor-type', 'service', '--actor-id', 'bloodbank.service.operator-pushback', '--strict', '--ack', '--print-ids']
    if not apply:
        args.append('--check')
    else:
        existing = read_event(client, record['event_id'], missing_ok=True)
        if existing is not None:
            if existing != record:
                raise Error('event id already exists with different content')
            return {'status': 'already_recorded', 'event_id': record['event_id']}
        # Check all asserted event identities before importing, without inventing edges.
        for source in p['sources']:
            if source['kind'] == 'event':
                event = client.raw(source['event_id'])
                if not isinstance(event, dict) or event.get('id') != source['event_id'] or event.get('type') != source['event_type']:
                    raise Error('source event readback identity or type mismatch')
                if source['role'] == 'objection':
                    data = event.get('data')
                    if not isinstance(data, dict) or data.get('prompt_text') != p['objection']:
                        raise Error('objection does not match source event prompt_text')
        records, coverage = fetch_all(client)
        if coverage['warnings']:
            raise Error('cannot check duplicate/reassessment with uncertain feed coverage: ' + '; '.join(coverage['warnings']))
        heads, conflicts = resolve(records)
        if any(r['pushback']['decision_id'] == p['decision_id'] and r['pushback']['project'] == p['project'] and r['pushback']['case_id'] != p['case_id'] for r in records):
            raise Error('decision already belongs to a different case in this project')
        if any(c['case_id'] == p['case_id'] for c in conflicts):
            raise Error('case has conflicting assessment history')
        prior = [r for r in heads if r['pushback']['case_id'] == p['case_id']]
        if prior:
            prev = prior[0]
            if (p['decision_id'], p['project']) != (prev['pushback']['decision_id'], prev['pushback']['project']) or p.get('supersedes') != prev['event_id']:
                raise Error('reassessment must supersede current head with same decision and project')
        elif p.get('supersedes'):
            raise Error('superseded case is absent from available feed')
    try:
        result = runner(args, input=encoded(payload(record)), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False, timeout=30)
    except (subprocess.TimeoutExpired, OSError) as exc:
        raise Error('publisher unavailable or timed out; if applying, publication may be uncertain: ' + str(exc)) from exc
    if result.returncode:
        raise Error('publisher failed; if applying, publication may be uncertain')
    if not apply:
        return {'status': 'dry_run_validated', 'event_id': record['event_id']}
    found = read_event(client, record['event_id'], missing_ok=True)
    if found is None:
        return {'status': 'published_projection_pending', 'event_id': record['event_id']}
    if found != record:
        raise Error('published event readback differs from input')
    return {'status': 'recorded', 'event_id': record['event_id']}


def trace(client, eid):
    chain, seen = [], set()
    while eid:
        if eid in seen:
            raise Error('supersession cycle')
        seen.add(eid)
        raw = client.raw(eid)
        record = from_event(raw)
        if chain and (record['pushback']['case_id'], record['pushback']['decision_id'], record['pushback']['project']) != (chain[0]['pushback']['case_id'], chain[0]['pushback']['decision_id'], chain[0]['pushback']['project']):
            raise Error('cross-case or decision supersession')
        chain.append(record)
        eid = record['pushback'].get('supersedes')
    return chain


def snapshot(client, eid):
    chain = trace(client, eid)
    return {'format': 'operator-pushback-report-input-v1', 'records': chain,
            'coverage': 'Explicit assessment chain only; source references and gaps are author-supplied. No complete decision cohort or quality inference.',
            'metrics': {'status': 'unavailable', 'reason': 'eligible decision cohort and denominator coverage are not defined'}}


def canonical(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, allow_nan=False, indent=2) + '\n'


def render(manifest, root):
    if not isinstance(manifest, dict) or manifest.get('format') != 'operator-pushback-report-input-v1' or not isinstance(manifest.get('records'), list) or not manifest['records']:
        raise Error('invalid report input manifest')
    records = manifest['records']
    for r in records:
        validate(r)
    for index, r in enumerate(records):
        if index + 1 < len(records):
            nxt = records[index + 1]
            if r['pushback'].get('supersedes') != nxt.get('event_id'):
                raise Error('manifest chain is not linked')
            if any(r['pushback'][key] != nxt.get('pushback', {}).get(key) for key in ('case_id', 'decision_id', 'project')):
                raise Error('manifest chain crosses identity')
        elif r['pushback'].get('supersedes'):
            raise Error('manifest chain is incomplete')
    if len({r['event_id'] for r in records}) != len(records):
        raise Error('manifest chain contains repeated events')
    raw = canonical(manifest).encode('utf-8')
    digest = hashlib.sha256(raw).hexdigest()
    root = Path(root) / digest
    root.mkdir(parents=True, exist_ok=True)
    title = 'Operator pushback assessment'
    # JSON is preserved literally in the manifest; escaped inside the two renderings.
    body = canonical(manifest)
    md = '# ' + title + '\n\nInput SHA-256: `' + digest + '`\n\nThis is an assessment, not proof of product quality. Metrics are unavailable without a defined, covered denominator.\n\n<pre>' + html.escape(body, quote=True) + '</pre>\n'
    page = '<!doctype html><html lang="en"><meta charset="utf-8"><title>' + title + '</title><body><h1>' + title + '</h1><p>Input SHA-256: <code>' + digest + '</code></p><p>This is an assessment, not proof of product quality. Metrics are unavailable without a defined, covered denominator.</p><pre>' + html.escape(body, quote=True) + '</pre></body></html>\n'
    for name, content in (('manifest.json', raw), ('report.md', md.encode()), ('report.html', page.encode())):
        path = root / name
        try:
            with path.open('xb') as f:
                f.write(content)
        except FileExistsError:
            if path.read_bytes() != content:
                raise Error('immutable report path already contains different bytes: ' + str(path))
    return {'input_sha256': digest, 'directory': str(root), 'files': ['manifest.json', 'report.md', 'report.html']}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://localhost:8683')
    sub = parser.add_subparsers(dest='command', required=True)
    rec = sub.add_parser('record'); rec.add_argument('input'); mode = rec.add_mutually_exclusive_group(required=True); mode.add_argument('--dry-run', action='store_true'); mode.add_argument('--apply', action='store_true')
    ls = sub.add_parser('list'); ls.add_argument('--project'); ls.add_argument('--decision-id'); ls.add_argument('--disposition'); ls.add_argument('--source-event'); ls.add_argument('--assessor')
    show = sub.add_parser('show'); show.add_argument('event_id')
    tr = sub.add_parser('trace'); tr.add_argument('event_id')
    ren = sub.add_parser('render'); ren.add_argument('--event-id'); ren.add_argument('--manifest'); ren.add_argument('--output', required=True)
    args = parser.parse_args(argv)
    try:
        client = Client(args.base_url)
        if args.command == 'record':
            result = record_action(strict_json(Path(args.input).read_bytes()), client, args.apply)
        elif args.command == 'show':
            result = read_event(client, args.event_id)
        elif args.command == 'trace':
            result = {'assessments_newest_first': trace(client, args.event_id)}
        elif args.command == 'render':
            if bool(args.event_id) == bool(args.manifest):
                raise Error('render requires exactly one of --event-id or --manifest')
            result = render(snapshot(client, args.event_id) if args.event_id else strict_json(Path(args.manifest).read_bytes()), args.output)
        else:
            records, coverage = fetch_all(client)
            heads, conflicts = resolve(records)
            def matches(r):
                p = r['pushback']
                return (not args.project or args.project == p['project']) and (not args.decision_id or args.decision_id == p['decision_id']) and (not args.disposition or args.disposition == p['disposition']) and (not args.assessor or args.assessor == p['assessor']) and (not args.source_event or any(s.get('event_id') == args.source_event for s in p['sources']))
            result = {'cases': [r for r in heads if matches(r)], 'conflicts': conflicts, 'coverage': coverage, 'metrics': 'unavailable: eligible decision denominator not defined'}
        print(canonical(result), end='')
        if args.command == 'list' and (result['conflicts'] or result['coverage']['warnings']):
            return 2
        if args.command == 'record' and result['status'] == 'published_projection_pending':
            return 2
        return 0
    except (Error, OSError, ValueError) as exc:
        print('error: ' + str(exc), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
