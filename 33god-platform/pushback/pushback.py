#!/usr/bin/env python3
"""Source-linked operator correction decisions, using Bloodbank and Candystore."""
import argparse
import hashlib
import html
import importlib.util
import json
import uuid as uuidlib
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone
from urllib.parse import urlsplit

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
LATEST_TEMPLATE_VERSION = 1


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


def fetch_all(client, producer=PRODUCER, decoder=None):
    decoder = decoder or from_event
    upper = datetime.now(timezone.utc).isoformat()
    records = {}
    warnings = []
    for page in range(MAX_PAGES):
        response = client.get('/events', {'type': TYPE, 'producer': producer, 'from': '1970-01-01T00:00:00Z', 'to': upper, 'limit': PAGE_SIZE, 'offset': page * PAGE_SIZE, 'total': 0})
        if not isinstance(response, dict):
            raise Error('malformed Candystore page')
        rows = response.get('events', response.get('rows'))
        if not isinstance(rows, list) or len(rows) > PAGE_SIZE:
            raise Error('malformed Candystore events page')
        for row in rows:
            if not isinstance(row, dict):
                raise Error('malformed feed row')
            eid = uuid(row.get('id'), 'feed event id')
            r = decoder(client.raw(eid))
            if r['event_id'] != eid:
                raise Error('feed raw event id mismatch')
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


REPORT_PRODUCER = 'operator-pushback-reports'
REPORT_KIND = 'operator_pushback_report_link'
REPORT_NAMESPACE = uuidlib.UUID('4b550bc1-9a51-4ab4-b9b7-2eec6383fe66')


def report_link_from_event(event):
    actor = event.get('actor', {}) if isinstance(event, dict) else {}
    if not isinstance(event, dict) or event.get('type') != TYPE or event.get('producer') != REPORT_PRODUCER or event.get('service') != REPORT_PRODUCER or event.get('source') != 'service://operator-pushback-reports' or not isinstance(actor, dict) or actor.get('type') != 'service' or actor.get('agent_id') != 'bloodbank.service.operator-pushback-reports':
        raise Error('not an operator pushback report link')
    data = event.get('data')
    if not isinstance(data, dict) or data.get('record_kind') != REPORT_KIND:
        raise Error('invalid report link data')
    link = data.get('report_link')
    if not isinstance(link, dict) or set(link) != {'case_id', 'assessment_event_id', 'publication_event_id', 'input_sha256', 'entry_url'}:
        raise Error('invalid report link metadata')
    for key in ('case_id', 'assessment_event_id', 'publication_event_id'):
        uuid(link[key], key)
    import re
    if not isinstance(link['input_sha256'], str) or not re.fullmatch('[0-9a-f]{64}', link['input_sha256']):
        raise Error('invalid report input digest')
    safe_report_url(link['entry_url'])
    if data != {'repo': string(data.get('repo'), 'repo'), 'decision': 'Associate published report with operator pushback assessment', 'record_kind': REPORT_KIND, 'report_link': link}:
        raise Error('noncanonical report link data')
    eid = uuid(event.get('id'), 'event id')
    if event.get('causationid') != link['publication_event_id'] or event.get('correlationid') != link['case_id']:
        raise Error('report link causation or correlation mismatch')
    return {'event_id': eid, 'data': data}


def safe_report_url(value):
    string(value, 'entry_url')
    p = urlsplit(value)
    if p.scheme != 'https' or p.hostname != 's3.delo.sh' or p.port is not None or p.username or p.password or p.query or p.fragment or not p.path.startswith('/projects/') or any(c in value for c in '\r\n\\'):
        raise Error('report entry_url must be a public projects HTTPS artifact URL without credentials or query')
    return value


def link_report(client, eid, receipt, manifest_bytes, apply=False, runner=subprocess.run):
    assessment = read_event(client, eid)
    manifest = strict_json(manifest_bytes)
    if not isinstance(manifest, dict):
        raise Error('invalid report input manifest')
    version = manifest.get('template_version')
    if type(version) is not int or version not in RENDERERS:
        raise Error('unsupported or missing report template version')
    if manifest_bytes != canonical(manifest).encode('utf-8') or manifest != snapshot(client, eid, version):
        raise Error('manifest must be canonical and exactly match the current assessment chain')
    digest = hashlib.sha256(manifest_bytes).hexdigest()
    if not isinstance(receipt, dict) or receipt.get('ok') is not True or receipt.get('state') not in ('published', 'duplicate') or not isinstance(receipt.get('event_ids'), list) or len(receipt['event_ids']) != 1:
        raise Error('receipt must identify one terminal published/duplicate event')
    publication_id = uuid(receipt['event_ids'][0], 'publication event id')
    url = safe_report_url(receipt.get('entry_url'))
    publication = client.raw(publication_id)
    if not isinstance(publication, dict) or publication.get('id') != publication_id or publication.get('type') != 'bloodbank.project.artifact.published':
        raise Error('publication event identity mismatch')
    data = publication.get('data', {})
    artifact = data.get('artifact', {}) if isinstance(data, dict) else {}
    project = data.get('project') if isinstance(data, dict) else None
    if not isinstance(artifact, dict) or artifact.get('host') != 'minio-projects' or artifact.get('entry_url') != url or not isinstance(project, dict) or project.get('slug') != assessment['pushback']['project']:
        raise Error('publication project or entry URL mismatch')
    files = artifact.get('files')
    if not isinstance(files, list):
        raise Error('publication does not contain a file manifest')
    manifest_entries = [f for f in files if isinstance(f, dict) and f.get('path') == 'manifest.json']
    if len(manifest_entries) != 1 or manifest_entries[0].get('sha256') != digest:
        raise Error('publication does not contain the exact frozen manifest')
    # Bind the served entry to the rendered output, not merely to a manifest in the same bundle.
    markdown, page = report_content(manifest, digest)
    entry_name = urlsplit(url).path.rsplit('/', 1)[-1]
    if entry_name != 'report.html':
        raise Error('published entry must be report.html')
    for name, content in (('report.html', page), ('report.md', markdown)):
        expected = hashlib.sha256(content.encode('utf-8')).hexdigest()
        matches = [f for f in files if isinstance(f, dict) and f.get('path') == name]
        if len(matches) != 1 or matches[0].get('sha256') != expected:
            raise Error('published ' + name + ' does not match rendered report bytes')
    link = {'case_id': assessment['pushback']['case_id'], 'assessment_event_id': eid, 'publication_event_id': publication_id, 'input_sha256': digest, 'entry_url': url}
    body = {'repo': assessment['pushback']['project'], 'decision': 'Associate published report with operator pushback assessment', 'record_kind': REPORT_KIND, 'report_link': link}
    event_id = str(uuidlib.uuid5(REPORT_NAMESPACE, canonical(body)))
    args = ['bb', 'emit', '--type', TYPE, '--id', event_id, '--service', REPORT_PRODUCER, '--producer', REPORT_PRODUCER, '--source', 'service://operator-pushback-reports', '--correlation', link['case_id'], '--causation', publication_id, '--ordering-key', 'pushback:' + link['case_id'], '--actor-type', 'service', '--actor-id', 'bloodbank.service.operator-pushback-reports', '--strict', '--ack', '--print-ids']
    if not apply:
        args.append('--check')
    else:
        existing = client.raw(event_id, missing_ok=True)
        if existing is not None:
            if report_link_from_event(existing)['data'] != body:
                raise Error('existing report link differs')
            return {'status': 'already_recorded', 'event_id': event_id, 'report_link': link}
    try:
        result = runner(args, input=encoded(body), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False, timeout=30)
    except (subprocess.TimeoutExpired, OSError) as exc:
        raise Error('publisher unavailable or timed out; publication may be uncertain: ' + str(exc)) from exc
    if result.returncode:
        raise Error('publisher failed; publication may be uncertain')
    if not apply:
        return {'status': 'dry_run_validated', 'event_id': event_id, 'report_link': link}
    found = client.raw(event_id, missing_ok=True)
    if found is None:
        return {'status': 'published_projection_pending', 'event_id': event_id, 'report_link': link}
    if report_link_from_event(found)['data'] != body:
        raise Error('report link readback differs')
    return {'status': 'recorded', 'event_id': event_id, 'report_link': link}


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


def snapshot(client, eid, template_version=None):
    chain = trace(client, eid)
    version = LATEST_TEMPLATE_VERSION if template_version is None else template_version
    if type(version) is not int or version not in RENDERERS:
        raise Error('unsupported report template version')
    return {'format': 'operator-pushback-report-input-v1', 'template_version': version, 'records': chain,
            'coverage': 'Explicit assessment chain only; source references and gaps are author-supplied. No complete decision cohort or quality inference.',
            'metrics': {'status': 'unavailable', 'reason': 'eligible decision cohort and denominator coverage are not defined'}}


def canonical(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, allow_nan=False, indent=2) + '\n'


def render_v1(manifest, digest):
    records = manifest['records']
    current = records[0]['pushback']
    # All user-authored content remains inert text in both HTML and Markdown.
    def esc(value):
        return html.escape(str(value), quote=True).replace('\n', ' ')

    sections = []
    def add(title, entries):
        sections.append((title, entries))

    add('Before: the recommendation', [current['before']])
    add('Operator objection', [current['objection']])
    add('Assessment and criterion', [f"Assessor: {current['assessor']}", f"Criterion: {current['criterion']}", current['assessment']])
    add('After: the decision', [f"Disposition: {current['disposition']}", current['after'], f"Recorded decision: {current['decision']}"])
    add('Applied actions', current['actions'] or ['No actions recorded.'])
    refs = []
    for src in current['sources']:
        refs.append(' | '.join(f"{key.replace('_', ' ')}: {src[key]}" for key in ('role', 'kind', 'reference', 'event_id', 'event_type', 'availability', 'author_basis', 'sha256') if key in src))
    refs.extend('Related record: ' + item for item in current.get('related_records', []))
    add('Provenance references', refs)
    add('Gaps and limitations', current['gaps'] or ['No gaps recorded; source coverage has not been independently established.'])
    add('Metrics unavailable', ['No lifetime influence rate or product-quality conclusion can be established without a defined, covered eligible-decision cohort.', str(manifest.get('coverage', 'Coverage not supplied.'))])
    history = []
    for index, r in enumerate(records):
        p = r['pushback']
        history.append(f"{'Current' if index == 0 else 'Earlier'} assessment — event {r['event_id']}; disposition {p['disposition']}; assessor {p['assessor']}; criterion {p['criterion']}; assessment {p['assessment']}; before {p['before']}; objection {p['objection']}; after {p['after']}; decision {p['decision']}; supersedes {p.get('supersedes', 'none')}")
        if index:
            history.extend('Earlier action: ' + x for x in p['actions'])
            history.extend('Earlier gap: ' + x for x in p['gaps'])
            history.extend('Earlier source: ' + ' | '.join(f'{key}: {source[key]}' for key in ('role', 'kind', 'reference', 'event_id', 'event_type', 'availability', 'author_basis', 'sha256') if key in source) for source in p['sources'])
    add('History of reassessments', history)

    md = ['# Operator pushback assessment', '', f"**Project:** {esc(current['project'])}  ", f"**Case:** {esc(current['case_id'])}  ", f"**Decision:** {esc(current['decision_id'])}  ", f'**Input SHA-256:** `{digest}`', '', '[Frozen input manifest](manifest.json)', '']
    for heading, entries in sections:
        md.extend(['## ' + heading, ''])
        for entry in entries:
            # HTML entities and escaped Markdown syntax prevent author text becoming links or markup.
            text = esc(entry).replace('\\', '&#92;')
            for ch, entity in (('[', '&#91;'), (']', '&#93;'), ('*', '&#42;'), ('_', '&#95;'), ('`', '&#96;')):
                text = text.replace(ch, entity)
            md.extend(['- ' + text, ''])
    body = []
    for heading, entries in sections:
        body.append('<section><h2>' + heading + '</h2>' + ''.join('<p>' + esc(entry) + '</p>' for entry in entries) + '</section>')
    page = '''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Operator pushback assessment</title>
<style>
:root{color-scheme:light; font-family:system-ui,-apple-system,sans-serif; color:#202a29; background:#f6f3eb}*{box-sizing:border-box}body{margin:0;line-height:1.65}main{max-width:76ch;margin:auto;padding:clamp(1.2rem,5vw,3.5rem)}header{border-bottom:2px solid #273f3c;padding-bottom:1.5rem}h1{font-family:Georgia,serif;font-size:clamp(2rem,7vw,3.5rem);line-height:1.1;margin:.5rem 0 1rem}h2{font-family:Georgia,serif;font-size:1.5rem;line-height:1.2;margin:0 0 .7rem}section{padding:1.8rem 0;border-bottom:1px solid #c8ccc2}p{margin:.65rem 0;overflow-wrap:anywhere;white-space:pre-wrap}code{font-size:.9em;overflow-wrap:anywhere}a{color:#064f60;text-decoration-thickness:2px;text-underline-offset:3px}a:focus-visible{outline:3px solid #bd661f;outline-offset:3px}.meta{font-size:.9rem;color:#3e5450}.kicker{font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#3e5450;font-size:.8rem}@media print{body{background:white}main{padding:0}section{break-inside:avoid}}
</style></head><body><main><header><div class="kicker">Decision provenance</div><h1>Operator pushback assessment</h1>''' + '<p>' + esc(current['decision']) + '</p><p class="meta">Project: ' + esc(current['project']) + '<br>Case: ' + esc(current['case_id']) + '<br>Decision: ' + esc(current['decision_id']) + '<br>Input SHA-256: <code>' + digest + '</code></p><p><a href="manifest.json">Open frozen input manifest</a></p></header>' + ''.join(body) + '</main></body></html>\n'
    return '\n'.join(md), page


# Renderers are immutable after release. Add new versions rather than editing v1.
RENDERERS = {1: render_v1}


def report_content(manifest, digest):
    version = manifest.get('template_version') if isinstance(manifest, dict) else None
    if type(version) is not int or version not in RENDERERS:
        raise Error('unsupported or missing report template version')
    return RENDERERS[version](manifest, digest)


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
    md, page = report_content(manifest, digest)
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
    show = sub.add_parser('show'); show.add_argument('event_id'); show.add_argument('--report-links', action='store_true')
    ls.add_argument('--report-links', action='store_true')
    link = sub.add_parser('link-report'); link.add_argument('--event-id', required=True); link.add_argument('--receipt', required=True); link.add_argument('--manifest', required=True); lm = link.add_mutually_exclusive_group(required=True); lm.add_argument('--dry-run', action='store_true'); lm.add_argument('--apply', action='store_true')
    tr = sub.add_parser('trace'); tr.add_argument('event_id')
    ren = sub.add_parser('render'); ren.add_argument('--event-id'); ren.add_argument('--manifest'); ren.add_argument('--output', required=True)
    args = parser.parse_args(argv)
    try:
        client = Client(args.base_url)
        if args.command == 'record':
            result = record_action(strict_json(Path(args.input).read_bytes()), client, args.apply)
        elif args.command == 'link-report':
            result = link_report(client, args.event_id, strict_json(Path(args.receipt).read_bytes()), Path(args.manifest).read_bytes(), args.apply)
        elif args.command == 'show':
            result = read_event(client, args.event_id)
            if args.report_links:
                links, coverage = fetch_all(client, REPORT_PRODUCER, report_link_from_event)
                result = {'assessment': result, 'report_links': [x for x in links if x['data']['report_link']['case_id'] == result['pushback']['case_id']], 'link_coverage': coverage}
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
            if args.report_links:
                links, link_coverage = fetch_all(client, REPORT_PRODUCER, report_link_from_event)
                cases = {r['pushback']['case_id'] for r in result['cases']}
                result['report_links'] = [x for x in links if x['data']['report_link']['case_id'] in cases]
                result['link_coverage'] = link_coverage
        print(canonical(result), end='')
        if args.command in ('list', 'show') and args.report_links and result['link_coverage']['warnings']:
            return 2
        if args.command == 'list' and (result['conflicts'] or result['coverage']['warnings']):
            return 2
        if args.command in ('record', 'link-report') and result['status'] == 'published_projection_pending':
            return 2
        return 0
    except (Error, OSError, ValueError) as exc:
        print('error: ' + str(exc), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
