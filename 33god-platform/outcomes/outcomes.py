#!/usr/bin/env python3
"""Author and query operator-recognized system outcomes using existing services."""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import uuid
from datetime import date, datetime, time, timedelta, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import urlopen
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

TYPE = 'bloodbank.repo.decision.recorded'
PRODUCER = 'system-outcomes'
MAX_BYTES = 65536
PAGE_SIZE = 200
MAX_PAGES = 50


class OutcomeError(Exception):
    pass


def strict_json(raw):
    def reject(value):
        raise OutcomeError('non-finite JSON number: ' + value)
    try:
        return json.loads(raw, parse_constant=reject)
    except (ValueError, UnicodeError) as exc:
        raise OutcomeError('invalid JSON: ' + str(exc)) from exc


def encoded(value):
    try:
        return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf-8')
    except (ValueError, TypeError, UnicodeError) as exc:
        raise OutcomeError('invalid JSON payload: ' + str(exc)) from exc


def require_string(value, name):
    if not isinstance(value, str) or not value.strip():
        raise OutcomeError(f'{name} must be a nonempty string')
    return value


def require_uuid(value, name):
    require_string(value, name)
    try:
        if str(uuid.UUID(value)) != value:
            raise ValueError('not canonical')
    except ValueError as exc:
        raise OutcomeError(f'{name} must be a canonical UUID') from exc
    return value


def timestamp(value, name):
    require_string(value, name)
    try:
        result = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if result.tzinfo is None or result.utcoffset() is None:
            raise ValueError('timezone required')
        return result
    except ValueError as exc:
        raise OutcomeError(f'{name} must be an offset-aware timestamp') from exc


def nonempty_list(value, name):
    if not isinstance(value, list) or not value:
        raise OutcomeError(f'{name} must be a nonempty array')
    return value


def allowed_keys(obj, allowed, name):
    if not isinstance(obj, dict) or set(obj) - set(allowed):
        raise OutcomeError(f'{name} contains unsupported fields or is not an object')


def reference(value, name):
    value = require_string(value, name)
    if any(c in value for c in '?#\r\n\0') or '://' in value:
        raise OutcomeError(f'{name} must be an opaque reference without URLs or bearer parameters')
    return value


def evidence_ref(obj):
    allowed_keys(obj, {'repo', 'commit', 'path', 'sha256', 'availability'}, 'evidence reference')
    for key in ('repo', 'commit', 'path'):
        reference(obj.get(key), 'evidence ' + key)
    if not re.fullmatch(r'(?:[0-9a-f]{40}|[0-9a-f]{64})', obj['commit']):
        raise OutcomeError('evidence commit must be a full lowercase Git object ID')
    if 'sha256' in obj and not re.fullmatch(r'[0-9a-f]{64}', require_string(obj['sha256'], 'evidence sha256')):
        raise OutcomeError('invalid evidence sha256')
    if 'availability' in obj:
        require_string(obj['availability'], 'evidence availability')


def validate(record):
    if not isinstance(record, dict) or len(encoded(record)) > MAX_BYTES:
        raise OutcomeError('record must be an object of at most 64KiB')
    allowed_keys(record, {'event_id', 'correlation_id', 'causation_id', 'outcome'}, 'record')
    require_uuid(record.get('event_id'), 'event_id')
    require_uuid(record.get('correlation_id'), 'correlation_id')
    require_uuid(record.get('causation_id'), 'causation_id')
    outcome = record.get('outcome')
    if not isinstance(outcome, dict):
        raise OutcomeError('outcome must be an object')
    allowed_keys(outcome, {'record_kind', 'format_version', 'outcome_id', 'recognition_event_id', 'title', 'recognized_at', 'completed_at', 'completion_on', 'operator_assessment', 'affected_projects', 'private_evidence', 'source_prompts', 'decisions', 'changes', 'results', 'unknowns', 'supersedes'}, 'outcome')
    if outcome.get('record_kind') != 'system_outcome_recognition' or type(outcome.get('format_version')) is not int or outcome['format_version'] != 1:
        raise OutcomeError('unknown record kind or format version')
    require_uuid(outcome.get('outcome_id'), 'outcome_id')
    require_uuid(outcome.get('recognition_event_id'), 'recognition_event_id')
    if outcome['recognition_event_id'] != record['causation_id']:
        raise OutcomeError('recognition_event_id must equal causation_id')
    if 'supersedes' in outcome:
        require_uuid(outcome['supersedes'], 'supersedes')
        if outcome['supersedes'] == record['event_id']:
            raise OutcomeError('recognition cannot supersede itself')
    require_string(outcome.get('title'), 'title')
    timestamp(outcome.get('recognized_at'), 'recognized_at')
    if outcome.get('completed_at') is not None:
        timestamp(outcome['completed_at'], 'completed_at')
    if 'completion_on' in outcome:
        value = require_string(outcome['completion_on'], 'completion_on')
        try:
            if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
                raise ValueError('not ISO date')
            date.fromisoformat(value)
        except ValueError as exc:
            raise OutcomeError('completion_on must be an ISO date') from exc
    if 'private_evidence' in outcome:
        evidence_ref(outcome['private_evidence'])
    require_string(outcome.get('operator_assessment'), 'operator_assessment')
    for project in nonempty_list(outcome.get('affected_projects'), 'affected_projects'):
        require_string(project, 'affected project id')
    recognition_source = False
    for prompt in nonempty_list(outcome.get('source_prompts'), 'source_prompts'):
        allowed_keys(prompt, {'event_id', 'role', 'native_ref', 'source_time', 'text_sha256', 'availability', 'evidence_ref', 'private_source_ref', 'text', 'text_classification'}, 'source prompt')
        for key in ('event_id', 'role', 'native_ref', 'source_time', 'text_sha256', 'availability'):
            require_string(prompt.get(key), 'source prompt ' + key)
        require_uuid(prompt['event_id'], 'source prompt event_id')
        reference(prompt['native_ref'], 'source prompt native_ref')
        if prompt['event_id'] == outcome['recognition_event_id'] and prompt['role'] in ('recognition', 'operator'):
            recognition_source = True
        timestamp(prompt['source_time'], 'source prompt source_time')
        if not re.fullmatch(r'[0-9a-f]{64}', prompt['text_sha256']):
            raise OutcomeError('source prompt text_sha256 must be lowercase SHA-256')
        if ('evidence_ref' in prompt) == ('private_source_ref' in prompt):
            raise OutcomeError('source prompt requires exactly one evidence reference')
        evidence_ref(prompt.get('evidence_ref', prompt.get('private_source_ref')))
        if 'text' in prompt:
            text = require_string(prompt['text'], 'source prompt text')
            if prompt.get('text_classification') not in ('synthetic', 'public') or len(text.encode('utf-8')) > 4096:
                raise OutcomeError('text is allowed only when bounded and marked synthetic or public')
            if hashlib.sha256(text.encode('utf-8')).hexdigest() != prompt['text_sha256']:
                raise OutcomeError('source prompt hash does not match stored UTF-8 text')
    if not recognition_source:
        raise OutcomeError('source prompts must include the operator recognition event')
    for key in ('decisions', 'changes', 'results', 'unknowns'):
        for item in nonempty_list(outcome.get(key), key):
            require_string(item, key + ' entry')
    data = payload(record)
    if len(encoded(data)) > MAX_BYTES:
        raise OutcomeError('event data exceeds 64KiB')
    return record


def payload(record):
    return {'repo': '33god', 'decision': 'Recognize system outcome: ' + record['outcome']['title'], 'outcome': record['outcome']}


def record_from_event(event, *, preview=False):
    if not isinstance(event, dict) or event.get('type') != TYPE or event.get('producer') != PRODUCER:
        raise OutcomeError('not a system-outcomes decision event')
    data = event.get('data')
    if not isinstance(data, dict) or data.get('repo') != '33god' or not isinstance(data.get('outcome'), dict):
        raise OutcomeError('malformed recognition event data')
    require_string(data.get('decision'), 'decision')
    outcome = data['outcome']
    # Feed previews omit causation; source recognition is the explicit cause.
    record = {'event_id': event.get('id'), 'correlation_id': event.get('correlationid'),
              'causation_id': event.get('causationid', outcome.get('recognition_event_id') if preview else None), 'outcome': outcome}
    validate(record)
    if data != payload(record):
        raise OutcomeError('recognition event data differs from literal record shape')
    return record


def day_bounds(day, zone, now=None):
    try:
        tz = ZoneInfo(zone)
        d = (now or datetime.now(timezone.utc)).astimezone(tz).date() if day == 'today' else date.fromisoformat(day)
        start = datetime.combine(d, time.min, tzinfo=tz)
        end = datetime.combine(d + timedelta(days=1), time.min, tzinfo=tz)
        return start.astimezone(timezone.utc), end.astimezone(timezone.utc)
    except (ZoneInfoNotFoundError, ValueError, OverflowError) as exc:
        raise OutcomeError('invalid date or IANA timezone') from exc


class Client:
    def __init__(self, base_url):
        parsed = urlsplit(base_url)
        if parsed.scheme not in ('http', 'https') or not parsed.netloc or parsed.query or parsed.fragment or parsed.username or parsed.password:
            raise OutcomeError('invalid trusted Candystore base URL')
        self.base = base_url.rstrip('/')

    def get(self, path, params=None, missing_ok=False):
        url = self.base + path + ('?' + urlencode(params) if params else '')
        try:
            with urlopen(url, timeout=15) as response:
                return strict_json(response.read())
        except HTTPError as exc:
            if missing_ok and exc.code == 404:
                return None
            raise OutcomeError(f'Candystore HTTP {exc.code}') from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise OutcomeError('Candystore unavailable: ' + str(exc)) from exc

    def raw(self, event_id, missing_ok=False):
        require_uuid(event_id, 'event id')
        return self.get('/events/' + event_id + '/raw', missing_ok=missing_ok)


def fetch_all(client, now=None, page_size=PAGE_SIZE, max_pages=MAX_PAGES):
    upper = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat()
    seen = {}
    reasons = set()
    previous_time = None
    for page in range(max_pages):
        response = client.get('/events', {'type': TYPE, 'producer': PRODUCER, 'from': '1970-01-01T00:00:00Z', 'to': upper, 'limit': page_size, 'offset': page * page_size, 'total': 0})
        if not isinstance(response, dict):
            raise OutcomeError('malformed Candystore page')
        rows = response.get('events', response.get('rows'))
        if not isinstance(rows, list) or len(rows) > page_size:
            raise OutcomeError('malformed Candystore events page')
        if page > 0:
            reasons.add('multiple pages; provider ordering is not known stable')
            if rows and previous_time and isinstance(rows[0], dict) and rows[0].get('time'):
                if timestamp(rows[0]['time'], 'page boundary time') == previous_time:
                    reasons.add('equal timestamps across page boundary')
        if rows and isinstance(rows[-1], dict) and rows[-1].get('time'):
            previous_time = timestamp(rows[-1]['time'], 'page boundary time')
        else:
            previous_time = None
        for row in rows:
            record = record_from_event(row, preview=True)
            eid = record['event_id']
            if eid in seen:
                if seen[eid] != record:
                    raise OutcomeError('conflicting duplicate event id in pagination')
                reasons.add('duplicate event overlap')
            seen[eid] = record
        if len(rows) < page_size:
            return list(seen.values()), {'truncated': False, 'coverage_uncertain': bool(reasons), 'uncertainty_reasons': sorted(reasons), 'pages': page + 1, 'upper': upper, 'from': '1970-01-01T00:00:00Z', 'pagination_atomic': False, 'scope': 'online retained history only'}
    return list(seen.values()), {'truncated': True, 'coverage_uncertain': bool(reasons), 'uncertainty_reasons': sorted(reasons), 'pages': max_pages, 'upper': upper, 'from': '1970-01-01T00:00:00Z', 'pagination_atomic': False, 'scope': 'online retained history only'}


def resolve(records):
    by_id = {r['event_id']: r for r in records}
    groups = {}
    for r in records:
        groups.setdefault(r['outcome']['outcome_id'], []).append(r)
    result, conflicts = [], []
    for oid, group in groups.items():
        superseded = set()
        invalid = []
        for r in group:
            target = r['outcome'].get('supersedes')
            if target:
                if target not in by_id or by_id[target]['outcome']['outcome_id'] != oid:
                    invalid.append('missing or cross-outcome supersession ' + target)
                superseded.add(target)
        heads = [r for r in group if r['event_id'] not in superseded]
        # A disconnected cycle can coexist with a head, so walk every chain.
        for r in group:
            visited = set()
            current = r
            while current and current['outcome'].get('supersedes'):
                eid = current['event_id']
                if eid in visited:
                    invalid.append('supersession cycle')
                    break
                visited.add(eid)
                current = by_id.get(current['outcome']['supersedes'])
        if invalid or len(heads) != 1:
            conflicts.append({'outcome_id': oid, 'event_ids': [r['event_id'] for r in group], 'reason': '; '.join(invalid) if invalid else 'competing latest recognitions'})
        else:
            result.append(heads[0])
    return result, conflicts


def list_outcomes(client, day, zone, project=None, now=None, page_size=PAGE_SIZE, max_pages=MAX_PAGES):
    current = now or datetime.now(timezone.utc)
    start, end = day_bounds(day, zone, current)
    records, coverage = fetch_all(client, current, page_size, max_pages)
    winners, conflicts = resolve(records)
    selected = [r for r in winners if start <= timestamp(r['outcome']['recognized_at'], 'recognized_at').astimezone(timezone.utc) < end and (not project or project in r['outcome']['affected_projects'])]
    selected.sort(key=lambda r: timestamp(r['outcome']['recognized_at'], 'recognized_at'), reverse=True)
    return {'generated_at': current.isoformat(), 'timezone': zone, 'recognized_window': {'from': start.isoformat(), 'to_exclusive': end.isoformat()}, 'coverage': coverage, 'conflicts': conflicts, 'outcomes': selected}


def publish_args(record):
    return ['bb', 'emit', '--type', TYPE, '--id', record['event_id'], '--service', PRODUCER, '--producer', PRODUCER, '--correlation', record['correlation_id'], '--causation', record['causation_id'], '--ordering-key', 'outcome:' + record['outcome']['outcome_id'], '--actor-type', 'service', '--actor-id', 'bloodbank.service.system-outcomes', '--strict', '--ack', '--print-ids']


def record_outcome(record, client, apply=False, runner=subprocess.run):
    validate(record)
    args = publish_args(record)
    if not apply:
        args.append('--check')
    else:
        existing = client.raw(record['event_id'], missing_ok=True)
        if existing is not None:
            found = record_from_event(existing)
            if found != record:
                raise OutcomeError('event id already exists with different recognition; refusing retry')
            return {'status': 'already_recorded', 'event_id': record['event_id']}
    try:
        result = runner(args, input=encoded(payload(record)), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False, timeout=30)
    except subprocess.TimeoutExpired as exc:
        if apply:
            raise OutcomeError('publisher timed out; publication is uncertain. Check the reserved event ID in Candystore before retrying') from exc
        raise OutcomeError('publisher validation timed out; nothing was published by the dry run') from exc
    except OSError as exc:
        raise OutcomeError('publisher unavailable: ' + str(exc)) from exc
    if result.returncode:
        raise OutcomeError('publisher failed; publication may be pending or uncertain' if apply else 'publisher validation failed')
    if not apply:
        return {'status': 'dry_run_validated', 'event_id': record['event_id']}
    try:
        existing = client.raw(record['event_id'], missing_ok=True)
        if existing is None:
            return {'status': 'published_projection_pending', 'event_id': record['event_id']}
        if record_from_event(existing) != record:
            raise OutcomeError('published event readback does not match input')
    except OutcomeError as exc:
        raise OutcomeError('published but readback unavailable or mismatched: ' + str(exc)) from exc
    return {'status': 'recorded', 'event_id': record['event_id']}


def human_list(result):
    coverage = result['coverage']
    start = timestamp(result['recognized_window']['from'], 'window start').astimezone(ZoneInfo(result['timezone']))
    lines = [f"Recognized {start.date()} ({result['timezone']}) — recorded recognitions: {len(result['outcomes'])}"]
    for record in result['outcomes']:
        outcome = record['outcome']
        when = timestamp(outcome['recognized_at'], 'recognized_at').astimezone(ZoneInfo(result['timezone']))
        title = ' '.join(outcome['title'].split())
        projects = ', '.join(' '.join(p.split()) for p in outcome['affected_projects'])
        lines.append(f"{when.isoformat(timespec='seconds')} | {title} | outcome {outcome['outcome_id']} | event {record['event_id']} | projects {projects}")
    lines.append(f"Coverage: {'TRUNCATED' if coverage['truncated'] else 'not truncated'}; {'UNCERTAIN' if coverage['coverage_uncertain'] else 'no detected pagination uncertainty'}; {coverage['pages']} pages, event time {coverage['from']} through {coverage['upper']}; online retained history only, live pagination is not atomic.")
    if coverage['uncertainty_reasons']:
        lines.append('Coverage warnings: ' + '; '.join(coverage['uncertainty_reasons']))
    if result['conflicts']:
        lines.append(f"Conflicts: {len(result['conflicts'])} outcome(s) excluded; use --json for details.")
    lines.append(f"Report generated: {result['generated_at']}")
    return '\n'.join(lines)


def human_show(record):
    outcome = record['outcome']
    lines = [f"{' '.join(outcome['title'].split())}",
             f"Outcome: {outcome['outcome_id']}", f"Recognition event: {record['event_id']}",
             f"Recognized: {outcome['recognized_at']}",
             f"Affected projects: {', '.join(' '.join(p.split()) for p in outcome['affected_projects'])}",
             f"Source recognition event: {outcome['recognition_event_id']}",
             f"Correlation: {record['correlation_id']}",
             f"Source prompts: {len(outcome['source_prompts'])}"]
    for prompt in outcome['source_prompts']:
        lines.append(f"  event {prompt['event_id']} | role {' '.join(prompt['role'].split())} | time {prompt['source_time']} | availability {' '.join(prompt['availability'].split())}")
    if outcome.get('supersedes'):
        lines.append(f"Supersedes: {outcome['supersedes']}")
    lines.append('Source text, evidence locations and assessment omitted; use --json only in a trusted context.')
    return '\n'.join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://localhost:8683')
    subs = parser.add_subparsers(dest='command', required=True)
    rec = subs.add_parser('record')
    rec.add_argument('input')
    mode = rec.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true')
    mode.add_argument('--dry-run', action='store_true')
    ls = subs.add_parser('list')
    ls.add_argument('--date', required=True)
    ls.add_argument('--timezone', required=True)
    ls.add_argument('--project')
    ls.add_argument('--json', action='store_true')
    show = subs.add_parser('show')
    show.add_argument('event_id')
    show.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)
    try:
        client = Client(args.base_url)
        if args.command == 'record':
            with open(args.input, 'rb') as file:
                raw = file.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                raise OutcomeError('input exceeds 64KiB')
            result = record_outcome(strict_json(raw), client, args.apply)
        elif args.command == 'show':
            event = client.raw(args.event_id)
            result = record_from_event(event)
        else:
            result = list_outcomes(client, args.date, args.timezone, args.project)
        if args.command == 'list' and not args.json:
            print(human_list(result))
        elif args.command == 'show' and not args.json:
            print(human_show(result))
        else:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        if args.command == 'list' and (result['coverage']['truncated'] or result['coverage']['coverage_uncertain'] or result['conflicts']):
            return 2
        if args.command == 'record' and result['status'] == 'published_projection_pending':
            return 2
        return 0
    except (OutcomeError, OSError) as exc:
        print('outcomes: ' + str(exc), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
