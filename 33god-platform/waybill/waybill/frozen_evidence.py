"""Restricted local evidence annotations for a verified frozen input.

Metadata is caller-supplied interpretation, never source truth. A receipt is
only accepted through an independently supplied verifier, and binds the exact
claim ID and revision. No spend or lineage calculation occurs here.
"""
from __future__ import annotations

import copy
import json

from . import frozen as F

VERSION = '33god.waybill.frozen-evidence/1'
AUTHORITY = 'krebs-i19-authority/3'


def _text(value):
    if not isinstance(value, str) or not value or len(value) > 4096:
        return False
    try:
        return len(value.encode('utf-8')) <= 4096
    except UnicodeError:
        return False


def _enum(value, allowed):
    return isinstance(value, str) and value in allowed


def _json_bytes(value):
    # Cap caller-provided structured metadata before the JSON encoder allocates
    # its output; reject cycles, oversized strings and unsupported scalar types.
    stack = [(value, 0, False)]
    active = set()
    budget = 0
    while stack:
        item, depth, leaving = stack.pop()
        if leaving:
            active.remove(id(item))
            continue
        if depth > 64:
            raise F.FrozenError('resource_limit')
        budget += 1
        if isinstance(item, str):
            if len(item) > 1048576:
                raise F.FrozenError('resource_limit')
            try:
                budget += len(item.encode('utf-8'))
            except UnicodeError:
                raise F.FrozenError('invalid_metadata') from None
        elif type(item) in (dict, list, tuple):
            if len(item) > 524288 or len(stack) + len(item) * (2 if isinstance(item, dict) else 1) > 1048576:
                raise F.FrozenError('resource_limit')
            if id(item) in active:
                raise F.FrozenError('invalid_metadata')
            active.add(id(item))
            stack.append((item, depth, True))
            if isinstance(item, dict):
                if any(not isinstance(k, str) for k in item):
                    raise F.FrozenError('invalid_metadata')
                for key, val in item.items():
                    stack.append((key, depth + 1, False))
                    stack.append((val, depth + 1, False))
            else:
                stack.extend((child, depth + 1, False) for child in item)
        elif item is not None and type(item) not in (bool, int):
            raise F.FrozenError('invalid_metadata')
        if budget > 1048576 or len(stack) > 1048576:
            raise F.FrozenError('resource_limit')
    try:
        raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')
    except (TypeError, ValueError, UnicodeError, RecursionError) as exc:
        raise F.FrozenError('invalid_metadata') from exc
    if len(raw) > 1048576:
        raise F.FrozenError('resource_limit')
    return raw


def _preflight_coordinates(rows):
    """Reject malformed pointer strings before metadata JSON serialization."""
    if not isinstance(rows, (list, tuple)) or len(rows) > 10000:
        return
    for row in rows:
        if not isinstance(row, dict):
            continue
        coords = row.get('evidence')
        if not isinstance(coords, list) or len(coords) > 10000:
            continue
        for coord in coords:
            if isinstance(coord, dict) and 'pointer' in coord and not F._valid_pointer_text(coord['pointer']):
                raise F.FrozenError('invalid_coordinate')


def _coords(view, coords, *, missing=False):
    if not isinstance(coords, list) or len(coords) > 10000:
        raise F.FrozenError('invalid_metadata')
    by_id = {e['coordinate']['event_id']: e for e in view['arrival']}
    for coord in coords:
        if not F._shape(coord, 'manifest_sha256 source_namespace event_id item_sha256 pointer') or not isinstance(coord['event_id'], str):
            raise F.FrozenError('invalid_coordinate')
        entry = by_id.get(coord['event_id'])
        if entry is None or any(coord[k] != entry['coordinate'][k] for k in ('manifest_sha256', 'source_namespace', 'event_id', 'item_sha256')):
            raise F.FrozenError('invalid_coordinate')
        result = F.pointer(F._item(entry['source_bytes']), coord['pointer'])
        allowed = ('present-null', 'present-value', 'missing') if missing else ('present-null', 'present-value')
        if result['status'] not in allowed:
            raise F.FrozenError('invalid_coordinate')
    return copy.deepcopy(coords)


def _authority(pin, reader, supplied):
    result = {'contract': AUTHORITY, 'status': 'unknown', 'reason': 'pinned authority cut not supplied'}
    if pin is None:
        if reader is not None or supplied is not None:
            raise F.FrozenError('invalid_authority_pin')
        return result
    if not F._shape(pin, 'workspace_key incarnation revision') or not _text(pin['workspace_key']) or not F._uuid(pin['incarnation']) or type(pin['revision']) is not int or pin['revision'] < 0:
        raise F.FrozenError('invalid_authority_pin')
    result['pin'] = copy.deepcopy(pin)
    if reader is not None and supplied is not None:
        raise F.FrozenError('invalid_authority_input')
    if reader is not None:
        try:
            supplied = reader({'workspace_key': pin['workspace_key'], 'incarnation': pin['incarnation'], 'at': pin['revision']})
        except Exception:
            result['reason'] = 'reader_unavailable'
            return result
    if not isinstance(supplied, dict):
        return result
    status = supplied.get('status')
    if status not in ('complete', 'pending', 'unknown'):
        result['reason'] = 'invalid_response'
        return result
    if status in ('pending', 'unknown'):
        # Preserve the response without ever presenting it as the requested cut.
        if any(key in supplied and supplied[key] != pin[key] for key in ('workspace_key', 'incarnation', 'revision')):
            result['reason'] = 'pin_mismatch'
            return result
        result.update(status=status, reason='authority_' + status)
        return result
    if supplied.get('workspace_key') != pin['workspace_key'] or supplied.get('incarnation') != pin['incarnation'] or type(supplied.get('revision')) is not int or supplied['revision'] != pin['revision']:
        result['reason'] = 'pin_mismatch'
        return result
    head = supplied.get('head_revision')
    if 'head_revision' not in supplied or not isinstance(supplied.get('roots'), list) or not isinstance(supplied.get('history'), list) or (head is not None and (type(head) is not int or head < pin['revision'])):
        result['reason'] = 'invalid_response'
        return result
    try:
        serialized = _json_bytes(supplied)
    except F.FrozenError:
        result['reason'] = 'invalid_response'
        return result
    for root in supplied['roots']:
        if (not isinstance(root, dict) or not _text(root.get('root_key')) or type(root.get('root_rev')) is not int or root['root_rev'] < 0 or type(root.get('human_root')) is not bool or not _enum(root.get('origin'), ('human', 'agent', 'crank', 'unknown')) or not isinstance(root.get('origin_evidence'), dict) or not isinstance(root.get('members'), list)):
            result['reason'] = 'invalid_response'
            return result
        for member in root['members']:
            if (not isinstance(member, dict) or not _text(member.get('ticket_key')) or not _text(member.get('project_uuid')) or (member.get('parent_key') is not None and not _text(member['parent_key'])) or not _enum(member.get('origin'), ('human', 'agent', 'crank', 'unknown')) or not isinstance(member.get('origin_evidence'), dict) or not isinstance(member.get('aliases'), list) or any(not _text(a) for a in member['aliases']) or ('tombstoned_rev' not in member) or (member['tombstoned_rev'] is not None and (type(member['tombstoned_rev']) is not int or member['tombstoned_rev'] < 0))):
                result['reason'] = 'invalid_response'
                return result
    if any(not isinstance(row, dict) or type(row.get('revision')) is not int or row['revision'] < 0 or row['revision'] > pin['revision'] for row in supplied['history']):
        result['reason'] = 'invalid_response'
        return result
    result.update(status='complete', reason='supplied_pinned_cut', snapshot=copy.deepcopy(supplied), snapshot_sha256=F.digest(serialized))
    return result


def attach(view, *, metadata=None, receipts=(), receipt_verifier=None, authority_pin=None,
           authority_reader=None, authority_snapshot=None):
    # Validate size and JSON-safe shape before copying caller-owned data.
    if metadata is None:
        metadata = {'version': VERSION, 'claims': [], 'associations': [], 'transforms': []}
    if isinstance(metadata, dict):
        for key in ('claims', 'associations', 'transforms'):
            _preflight_coordinates(metadata.get(key))
    _preflight_coordinates(receipts)
    _json_bytes(metadata)
    if not F._shape(metadata, 'version claims associations transforms') or metadata['version'] != VERSION:
        raise F.FrozenError('invalid_metadata')
    for key in ('claims', 'associations', 'transforms'):
        if not isinstance(metadata[key], list) or len(metadata[key]) > 10000:
            raise F.FrozenError('invalid_metadata')
    if not isinstance(receipts, (list, tuple)) or len(receipts) > 10000:
        raise F.FrozenError('invalid_receipt')
    _json_bytes(receipts)
    claim_ids = set()
    claims = []
    for claim in metadata['claims']:
        if not F._shape(claim, 'id revision actor kind method disposition evidence') or not all(_text(claim[k]) for k in ('id', 'revision', 'actor', 'method')) or not _enum(claim['kind'], ('assertion', 'observation')) or not _enum(claim['disposition'], ('present', 'missing', 'ambiguous', 'conflicting', 'unknown')) or claim['id'] in claim_ids:
            raise F.FrozenError('invalid_claim')
        claim_ids.add(claim['id'])
        c = copy.deepcopy(claim)
        c['evidence'] = _coords(view, claim['evidence'], missing=claim['disposition'] != 'present')
        if claim['disposition'] == 'present' and not c['evidence']:
            raise F.FrozenError('invalid_claim')
        c['outcome'] = 'unknown'
        c['receipts'] = []
        claims.append(c)
    by_claim = {c['id']: c for c in claims}
    accepted_receipts = []
    receipt_ids = set()
    for receipt in receipts:
        if not F._shape(receipt, 'id revision actor claim_id claim_revision method evidence') or not all(_text(receipt[k]) for k in ('id', 'revision', 'actor', 'claim_id', 'claim_revision', 'method')):
            raise F.FrozenError('invalid_receipt')
        identity = (receipt['id'], receipt['revision'])
        if identity in receipt_ids:
            raise F.FrozenError('invalid_receipt')
        receipt_ids.add(identity)
        claim = by_claim.get(receipt['claim_id'])
        coords = _coords(view, receipt['evidence'])
        accepted = False
        if claim and claim['revision'] == receipt['claim_revision'] and claim['actor'] != receipt['actor'] and coords and claim['disposition'] == 'present' and receipt_verifier is not None:
            try:
                accepted = receipt_verifier(copy.deepcopy(receipt), copy.deepcopy(claim)) is True
            except Exception:
                accepted = False
        annotated = {**copy.deepcopy(receipt), 'evidence': coords, 'kind': 'independent_receipt' if accepted else 'assertion', 'disposition': 'verified_binding' if accepted else 'unknown'}
        accepted_receipts.append(annotated)
        if claim:
            claim['receipts'].append(copy.deepcopy(annotated))
            if accepted:
                claim['outcome'] = 'verified'
    associations = []
    for link in metadata['associations']:
        if not F._shape(link, 'id from_claims to_claims method disposition evidence') or not _text(link['id']) or not _text(link['method']) or link['disposition'] not in ('asserted', 'observed', 'inferred', 'missing', 'ambiguous', 'conflicting', 'unknown'):
            raise F.FrozenError('invalid_association')
        for side in ('from_claims', 'to_claims'):
            if not isinstance(link[side], list) or len(link[side]) > 10000 or any(not isinstance(x, str) or x not in claim_ids for x in link[side]) or len(link[side]) != len(set(link[side])):
                raise F.FrozenError('invalid_association')
        if link['disposition'] in ('asserted', 'observed', 'inferred') and (not link['from_claims'] or not link['to_claims']):
            raise F.FrozenError('invalid_association')
        l = copy.deepcopy(link)
        l['evidence'] = _coords(view, link['evidence'], missing=True)
        associations.append(l)
    transforms = []
    for transform in metadata['transforms']:
        if not F._shape(transform, 'id kind method evidence derived_sha256') or not _text(transform['id']) or transform['kind'] not in ('redaction', 'truncation', 'withheld') or not _text(transform['method']) or (transform['derived_sha256'] is not None and not F._hash(transform['derived_sha256'])):
            raise F.FrozenError('invalid_transform')
        t = copy.deepcopy(transform)
        t['evidence'] = _coords(view, transform['evidence'], missing=True)
        if not t['evidence']:
            raise F.FrozenError('invalid_transform')
        transforms.append(t)
    for rows in (associations, transforms):
        ids = [row['id'] for row in rows]
        if len(ids) != len(set(ids)):
            raise F.FrozenError('invalid_metadata')
    result = {'version': VERSION, 'claims': claims, 'receipts': accepted_receipts, 'associations': associations, 'transforms': transforms}
    result_bytes = _json_bytes(result)
    view['metadata'] = result
    view['metadata_sha256'] = F.digest(result_bytes)
    view['links'] = copy.deepcopy(associations)
    view['authority'] = _authority(authority_pin, authority_reader, authority_snapshot)
    return view
