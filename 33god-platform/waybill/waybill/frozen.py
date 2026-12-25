"""Offline consumer of the accepted Candystore cs-r2 frozen representation.

Input is an already supplied bundle, not a snapshot materializer or a custody
receipt. Source bytes are retained verbatim and never sent through Waybill's
profile or artifact machinery. Errors fail closed; this module does no I/O.
"""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime
from json.decoder import scanstring

CONTRACT = 'candystore.snapshot-json/2026-12-24-cs-r2'
REPRESENTATION = 'candystore.snapshot-json.v1'
UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\Z')
HASH = re.compile(r'[0-9a-f]{64}\Z')
NUMBER = re.compile(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?')
TIME = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z\Z')
GLOBAL_GAPS = ('original_bytes_unavailable', 'prestorage_duplicate_keys_unknown',
               'prestorage_nul_collision_unknown', 'prestorage_numeric_rounding_unknown',
               'source_coverage_unknown')


class FrozenError(ValueError):
    pass


LIMITS = {'request_utf8_bytes': 1048576, 'event_ids_count': 10000,
          'selected_rows_count': 10000, 'item_input_utf8_bytes': 2097152,
          'total_input_frame_bytes': 134217728, 'input_depth': 64,
          'item_value_nodes': 65536, 'decoded_string_or_key_utf8_bytes': 1048576,
          'item_output_utf8_bytes': 1048576, 'total_item_output_utf8_bytes': 67108864,
          'manifest_output_utf8_bytes': 4194304}


def check_limit(metric, value):
    if metric not in LIMITS or type(value) is not int or value < 0:
        raise FrozenError('invalid_limit')
    if value > LIMITS[metric]:
        raise FrozenError('resource_limit')


def gap_key(g):
    return (g['code'], (g['event_id'] is not None, g['event_id'] or ''),
            (g['pointer'] is not None, g['pointer'] or ''))


@dataclass(frozen=True)
class Number:
    token: str


def _number(s: str) -> str:
    if len(s) > 4096:
        raise FrozenError('numeric_limit')
    mantissa, sep, exponent = s.lower().partition('e')
    exp = 0
    if sep:
        digits = exponent.lstrip('+-')
        if len(digits) > 6:
            raise FrozenError('numeric_limit')
        exp = int(exponent)
        if abs(exp) > 100000:
            raise FrozenError('numeric_limit')
    negative = mantissa.startswith('-')
    whole, dot, fraction = mantissa.lstrip('-').partition('.')
    coefficient = (whole + fraction).lstrip('0')
    if not coefficient:
        return '0'
    scale = exp - len(fraction)
    trailing = len(coefficient) - len(coefficient.rstrip('0'))
    coefficient = coefficient.rstrip('0')
    scale += trailing
    point = len(coefficient) + scale
    sign = '-' if negative else ''
    if point <= 0:
        length = len(sign) + 2 - point + len(coefficient)
        count = 1 - point + len(coefficient)
    elif point >= len(coefficient):
        length = len(sign) + point
        count = point
    else:
        length = len(sign) + len(coefficient) + 1
        count = len(coefficient)
    if length > 4096 or count > 4096:
        raise FrozenError('numeric_limit')
    if point <= 0:
        return sign + '0.' + '0' * (-point) + coefficient
    if point >= len(coefficient):
        return sign + coefficient + '0' * (point - len(coefficient))
    return sign + coefficient[:point] + '.' + coefficient[point:]


class _Parser:
    def __init__(self, raw: bytes, limit: int, nodes: int | None):
        if not isinstance(raw, bytes) or len(raw) > limit:
            raise FrozenError('resource_limit')
        try:
            self.s = raw.decode('utf-8')
        except UnicodeDecodeError:
            raise FrozenError('invalid_unicode') from None
        self.i = 0
        self.nodes = 0
        self.max_nodes = nodes

    def ws(self):
        while self.i < len(self.s) and self.s[self.i] in ' \n\r\t':
            self.i += 1

    def string(self):
        # Count decoded UTF-8 bytes before scanstring allocates its result.
        pos, size = self.i + 1, 0
        while pos < len(self.s):
            c = self.s[pos]
            if c == '"':
                try:
                    v, self.i = scanstring(self.s, self.i + 1, True)
                    return v
                except (ValueError, IndexError):
                    raise FrozenError('invalid_json') from None
            cp = ord(c)
            if cp < 32:
                raise FrozenError('invalid_json')
            if c == '\\':
                pos += 1
                if pos >= len(self.s):
                    raise FrozenError('invalid_json')
                c = self.s[pos]
                if c == 'u':
                    digits = self.s[pos + 1:pos + 5]
                    if not re.fullmatch(r'[0-9a-fA-F]{4}', digits):
                        raise FrozenError('invalid_json')
                    cp = int(digits, 16)
                    pos += 4
                    if 0xD800 <= cp <= 0xDBFF:
                        low = self.s[pos + 3:pos + 7]
                        if self.s[pos + 1:pos + 3] != '\\u' or not re.fullmatch(r'[0-9a-fA-F]{4}', low) or not 0xDC00 <= int(low, 16) <= 0xDFFF:
                            raise FrozenError('invalid_unicode')
                        cp = 0x10000
                        pos += 6
                    elif 0xDC00 <= cp <= 0xDFFF:
                        raise FrozenError('invalid_unicode')
                elif c in '"\\/bfnrt':
                    cp = 0
                else:
                    raise FrozenError('invalid_json')
            size += 1 if cp < 0x80 else 2 if cp < 0x800 else 3 if cp < 0x10000 else 4
            if size > 1048576:
                raise FrozenError('resource_limit')
            pos += 1
        raise FrozenError('invalid_json')

    def value(self, depth=0):
        if depth > 64:
            raise FrozenError('resource_limit')
        self.nodes += 1
        if self.max_nodes is not None and self.nodes > self.max_nodes:
            raise FrozenError('resource_limit')
        self.ws()
        if self.i >= len(self.s):
            raise FrozenError('invalid_json')
        c = self.s[self.i]
        if c == '"':
            return self.string()
        if c in '[{':
            self.i += 1
            obj = {} if c == '{' else []
            closing = '}' if c == '{' else ']'
            self.ws()
            if self.i < len(self.s) and self.s[self.i] == closing:
                self.i += 1
                return obj
            while True:
                if c == '{':
                    self.ws()
                    if self.i >= len(self.s) or self.s[self.i] != '"':
                        raise FrozenError('invalid_json')
                    key = self.string()
                    if key in obj:
                        raise FrozenError('duplicate_key')
                    self.ws()
                    if self.i >= len(self.s) or self.s[self.i] != ':':
                        raise FrozenError('invalid_json')
                    self.i += 1
                    obj[key] = self.value(depth + 1)
                else:
                    obj.append(self.value(depth + 1))
                self.ws()
                if self.i >= len(self.s):
                    raise FrozenError('invalid_json')
                delimiter = self.s[self.i]
                self.i += 1
                if delimiter == closing:
                    return obj
                if delimiter != ',':
                    raise FrozenError('invalid_json')
        for word, v in (('true', True), ('false', False), ('null', None)):
            if self.s.startswith(word, self.i):
                self.i += len(word)
                return v
        m = NUMBER.match(self.s, self.i)
        if m:
            self.i = m.end()
            token = m.group()
            _number(token)  # Check lexical/expansion limits without retaining expansion.
            return Number(token)
        raise FrozenError('invalid_json')


def parse(raw: bytes, limit=2097152, nodes=65536):
    p = _Parser(raw, limit, nodes)
    v = p.value()
    p.ws()
    if p.i != len(p.s):
        raise FrozenError('invalid_json')
    return v


def _quote(s):
    return '"' + ''.join('\\"' if c == '"' else '\\\\' if c == '\\' else
                         '\\u%04x' % ord(c) if ord(c) < 32 else c for c in s) + '"'


def _chunks(v):
    if isinstance(v, Number):
        yield _number(v.token)
    elif v is None:
        yield 'null'
    elif v is True:
        yield 'true'
    elif v is False:
        yield 'false'
    elif isinstance(v, str):
        yield _quote(v)
    elif isinstance(v, list):
        yield '['
        for index, child in enumerate(v):
            if index:
                yield ','
            yield from _chunks(child)
        yield ']'
    elif isinstance(v, dict):
        yield '{'
        for index, key in enumerate(sorted(v)):
            if index:
                yield ','
            yield _quote(key)
            yield ':'
            yield from _chunks(v[key])
        yield '}'
    else:
        raise FrozenError('invalid_json')


def _encode(v, limit):
    out = bytearray()
    for chunk in _chunks(v):
        encoded = chunk.encode('utf-8')
        if len(out) + len(encoded) > limit:
            raise FrozenError('resource_limit')
        out.extend(encoded)
    return bytes(out)


def _emit(v):
    return _encode(v, 4194304).decode('utf-8')


def canonicalize(raw: bytes, limit=2097152, nodes=65536):
    return _emit(parse(raw, limit, nodes)).encode('utf-8')


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def _shape(value, keys):
    return type(value) is dict and set(value) == set(keys.split())


def _uuid(value):
    return isinstance(value, str) and UUID.fullmatch(value) is not None


def _hash(value):
    return isinstance(value, str) and HASH.fullmatch(value) is not None


def _time(value):
    if not isinstance(value, str) or not TIME.fullmatch(value):
        return False
    try:
        datetime.strptime(value, '%Y-%m-%dT%H:%M:%S.%fZ')
        return True
    except ValueError:
        return False


def _canonical(raw, limit, nodes):
    obj = parse(raw, limit, nodes)
    if _emit(obj).encode('utf-8') != raw:
        raise FrozenError('noncanonical')
    return obj


def _manifest(raw):
    m = _canonical(raw, 4194304, None)
    if not _shape(m, 'contract representation source_namespace selection snapshot_boundary ordering items gaps'):
        raise FrozenError('invalid_manifest')
    if m['contract'] != CONTRACT or m['representation'] != REPRESENTATION or not _uuid(m['source_namespace']) or m['ordering'] != 'received_at-uuid/1':
        raise FrozenError('invalid_manifest')
    s, b = m['selection'], m['snapshot_boundary']
    if not _shape(s, 'name basis start end event_ids') or s['name'] != 'events-window/1' or s['basis'] not in ('occurred_at', 'received_at') or not _time(s['start']) or not _time(s['end']) or s['start'] >= s['end']:
        raise FrozenError('invalid_manifest')
    ids = s['event_ids']
    if ids is not None and (not isinstance(ids, list) or len(ids) > 10000 or any(not _uuid(i) for i in ids) or ids != sorted(set(ids))):
        raise FrozenError('invalid_manifest')
    if not _shape(b, 'snapshot_id freeze_at expires_at method status') or not _uuid(b['snapshot_id']) or not _time(b['freeze_at']) or not _time(b['expires_at']) or b['freeze_at'] >= b['expires_at'] or b['method'] != 'postgres-repeatable-read-external-materialization/1' or b['status'] != 'complete':
        raise FrozenError('invalid_manifest')
    entries = m['items']
    if not isinstance(entries, list) or len(entries) > 10000:
        raise FrozenError('invalid_manifest')
    seen = set()
    for e in entries:
        if not _shape(e, 'event_id item_sha256') or not _uuid(e['event_id']) or not _hash(e['item_sha256']) or e['event_id'] in seen:
            raise FrozenError('invalid_manifest')
        seen.add(e['event_id'])
    gaps = m['gaps']
    if not isinstance(gaps, list):
        raise FrozenError('invalid_manifest')
    expected_global = [{'code': x, 'event_id': None, 'pointer': None} for x in GLOBAL_GAPS]
    for g in gaps:
        if not _shape(g, 'code event_id pointer') or not isinstance(g['code'], str) or g['pointer'] is not None or (g['code'] not in GLOBAL_GAPS and g['code'] != 'sanitized_known') or (g['code'] in GLOBAL_GAPS and g['event_id'] is not None) or (g['code'] == 'sanitized_known' and (not _uuid(g['event_id']) or g['event_id'] not in seen)):
            raise FrozenError('invalid_manifest')
    expected = expected_global + [g for g in gaps if g['code'] == 'sanitized_known']
    expected.sort(key=gap_key)
    if gaps != expected or len({(g['code'], g['event_id'], g['pointer']) for g in gaps}) != len(gaps):
        raise FrozenError('invalid_manifest')
    return m


def _item(raw):
    item = _canonical(raw, 1048576, 65536)
    if not _shape(item, 'event_id occurred_at received_at sanitized envelope') or not _uuid(item['event_id']) or not _time(item['occurred_at']) or not _time(item['received_at']) or type(item['sanitized']) is not bool or type(item['envelope']) is not dict:
        raise FrozenError('invalid_item')
    return item


def _valid_pointer_text(path):
    """Check Unicode scalar validity and the decoded UTF-8 byte cap before parsing."""
    limit = LIMITS['decoded_string_or_key_utf8_bytes']
    if not isinstance(path, str) or len(path) > limit:
        return False
    size = 0
    for char in path:
        cp = ord(char)
        if 0xD800 <= cp <= 0xDFFF:
            return False
        size += 1 if cp < 0x80 else 2 if cp < 0x800 else 3 if cp < 0x10000 else 4
        if size > limit:
            return False
    return True


def pointer(value, path):
    if not _valid_pointer_text(path):
        return {'status': 'invalid_coordinate'}
    if (path and not path.startswith('/')) or re.search(r'~(?![01])', path):
        return {'status': 'invalid-pointer'}
    parts = [] if not path else [s.replace('~1', '/').replace('~0', '~') for s in path[1:].split('/')]
    for part in parts:
        if isinstance(value, dict):
            if part not in value:
                return {'status': 'missing'}
            value = value[part]
        elif isinstance(value, list):
            if not re.fullmatch(r'0|[1-9][0-9]*', part, flags=re.ASCII):
                return {'status': 'invalid-pointer'}
            if len(part) > 10 or int(part) >= len(value):
                return {'status': 'missing'}
            value = value[int(part)]
        else:
            return {'status': 'missing'}
    if value is None:
        return {'status': 'present-null'}
    return {'status': 'present-value', 'value_json_text': _emit(value)}


def verify_coordinate(manifest_bytes, item_bytes, coord):
    if not _shape(coord, 'manifest_sha256 source_namespace event_id item_sha256 pointer') or not _hash(coord['manifest_sha256']) or not _uuid(coord['source_namespace']) or not _uuid(coord['event_id']) or not _hash(coord['item_sha256']) or not _valid_pointer_text(coord['pointer']):
        return {'status': 'invalid_coordinate'}
    if not isinstance(manifest_bytes, bytes) or len(manifest_bytes) > 4194304:
        return {'status': 'invalid_manifest'}
    if digest(manifest_bytes) != coord['manifest_sha256']:
        return {'status': 'manifest_mismatch'}
    try:
        m = _manifest(manifest_bytes)
    except (FrozenError, TypeError, ValueError):
        return {'status': 'invalid_manifest'}
    if m['source_namespace'] != coord['source_namespace']:
        return {'status': 'namespace_mismatch'}
    e = next((e for e in m['items'] if e['event_id'] == coord['event_id']), None)
    if e is None:
        return {'status': 'item_not_member'}
    try:
        if not isinstance(item_bytes, bytes) or len(item_bytes) > 1048576 or e['item_sha256'] != coord['item_sha256'] or digest(item_bytes) != coord['item_sha256']:
            return {'status': 'item_mismatch'}
        item = _item(item_bytes)
        if item['event_id'] != coord['event_id']:
            return {'status': 'item_mismatch'}
    except (FrozenError, TypeError, ValueError):
        return {'status': 'item_mismatch'}
    return pointer(item, coord['pointer'])


def replay(manifest_bytes: bytes, manifest_sha256: str, item_frames):
    """Validate supplied bytes and return a restricted, exact offline view.

    ``item_frames`` must be a list/tuple of canonical bytes in manifest order.
    This is not authenticated custody, completeness beyond the manifest's
    selected MVCC view, source truth, lineage, or outcome verification.
    """
    if not isinstance(manifest_bytes, bytes) or len(manifest_bytes) > 4194304:
        raise FrozenError('resource_limit')
    if not _hash(manifest_sha256) or digest(manifest_bytes) != manifest_sha256:
        raise FrozenError('manifest_mismatch')
    try:
        m = _manifest(manifest_bytes)
    except (FrozenError, TypeError, ValueError) as exc:
        raise FrozenError('invalid_manifest') from exc
    if not isinstance(item_frames, (list, tuple)) or len(item_frames) != len(m['items']):
        raise FrozenError('item_membership_mismatch')
    total = 0
    events = []
    previous = None
    sanitized = set()
    selection_ids = None if m['selection']['event_ids'] is None else set(m['selection']['event_ids'])
    for entry, raw in zip(m['items'], item_frames):
        if not isinstance(raw, bytes):
            raise FrozenError('item_mismatch')
        total += len(raw)
        if len(raw) > 1048576 or total > 67108864:
            raise FrozenError('resource_limit')
        try:
            item = _item(raw)
        except (FrozenError, TypeError, ValueError) as exc:
            raise FrozenError('item_mismatch') from exc
        if digest(raw) != entry['item_sha256'] or item['event_id'] != entry['event_id']:
            raise FrozenError('item_mismatch')
        key = (item['received_at'], item['event_id'])
        if previous is not None and key <= previous:
            raise FrozenError('item_order_mismatch')
        previous = key
        sel = m['selection']
        if not sel['start'] <= item[sel['basis']] < sel['end'] or (selection_ids is not None and item['event_id'] not in selection_ids):
            raise FrozenError('item_outside_selection')
        if item['sanitized']:
            sanitized.add(item['event_id'])
        coordinate = {'manifest_sha256': manifest_sha256, 'source_namespace': m['source_namespace'],
                      'event_id': item['event_id'], 'item_sha256': entry['item_sha256'], 'pointer': ''}
        events.append({'coordinate': coordinate, 'occurred_at': item['occurred_at'],
                       'received_at': item['received_at'], 'sanitized': item['sanitized'],
                       'source_bytes': raw})
    if sanitized != {g['event_id'] for g in m['gaps'] if g['code'] == 'sanitized_known'}:
        raise FrozenError('invalid_manifest')
    return {'manifest_bytes': manifest_bytes, 'manifest_sha256': manifest_sha256,
            'source_namespace': m['source_namespace'], 'snapshot_boundary': m['snapshot_boundary'],
            'selection': m['selection'], 'arrival': events,
            'occurrence': [e['coordinate']['event_id'] for e in sorted(events, key=lambda e: (e['occurred_at'], e['coordinate']['event_id']))],
            'gaps': m['gaps'], 'custody': 'unverified', 'outcome': 'unknown',
            'authority': {'contract': 'krebs-i19-authority/3', 'status': 'unknown', 'reason': 'pinned authority cut not supplied'},
            'links': [], 'interpretation': 'source claims are not independent receipts; ordering does not establish causality'}
