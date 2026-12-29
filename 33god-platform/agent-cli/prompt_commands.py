#!/usr/bin/env python3
"""Render selected canonical prompt commands; never execute their handlers."""
from __future__ import annotations

import argparse
import copy
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tempfile
import stat

CLIENTS = ('opencode', 'claude', 'codex', 'kimi', 'gemini', 'agy')
NAME = re.compile(r'^[a-z][a-z0-9-]{0,63}$')
IDENTIFIER = re.compile(r'^[a-z0-9][a-z0-9-]{0,63}$')
MAX_DEFINITION = 65536


class CommandError(Exception):
    pass


def closed(value, required, optional=()):
    if not isinstance(value, dict) or set(value) - set(required) - set(optional) or set(required) - set(value):
        raise CommandError(f'expected keys {sorted(required)}, optional {sorted(optional)}')


def text(value, label):
    if not isinstance(value, str) or not value.strip() or len(value) > 4096 or any(x in value for x in ('$ARGUMENTS', '{{', '}}', '!{', '@{', '`', '\n', '\r')) or re.search(r'\$(?:\d|@|\*)', value) or any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        raise CommandError(f'invalid {label}')
    return value


def slug(value, label):
    pattern = NAME if label in ('name', 'alias', 'id') else IDENTIFIER
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise CommandError(f'invalid {label}')
    return value


def relative(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_.\-/]+', value) or value.startswith('/') or any(p in ('', '.', '..') for p in value.split('/')):
        raise CommandError(f'invalid relative path: {value!r}')
    return value


def validate(d):
    closed(d, ('version', 'id', 'name', 'aliases', 'description', 'maintainer', 'handler', 'input', 'effects', 'bindings', 'clients'), ('retired_names',))
    if type(d['version']) is not int or d['version'] != 1:
        raise CommandError('unsupported definition version')
    slug(d['id'], 'id'); slug(d['name'], 'name')
    if not isinstance(d['aliases'], list):
        raise CommandError('aliases must be an array')
    names = [d['name']] + [slug(x, 'alias') for x in d['aliases']]
    retired = d.get('retired_names', [])
    if not isinstance(retired, list): raise CommandError('retired_names must be an array')
    names += [slug(x, 'name') for x in retired]
    if len(names) != len(set(names)):
        raise CommandError('duplicate names')
    text(d['description'], 'description'); slug(d['maintainer'], 'maintainer')
    closed(d['input'], ('default',)); text(d['input']['default'], 'default')
    closed(d['effects'], ('read', 'write'))
    for k, v in d['effects'].items(): text(v, k)
    closed(d['bindings'], (), ('project', 'agent', 'domain'))
    for key, value in d['bindings'].items(): slug(value, key)
    if 'domain' in d['bindings'] and not {'project', 'agent'} <= set(d['bindings']):
        raise CommandError('domain binding requires project and agent')
    if not isinstance(d['clients'], list) or not d['clients'] or any(not isinstance(x, str) or x not in CLIENTS for x in d['clients']) or len(set(d['clients'])) != len(d['clients']):
        raise CommandError('invalid clients')
    h = d['handler']
    if not isinstance(h, dict): raise CommandError('invalid handler')
    if h.get('kind') in ('component-view', 'delegation'):
        closed(h, ('kind', 'source', 'contract'))
        slug(h['source'], 'source'); relative(h['contract'])
        if h['kind'] == 'delegation' and 'agent' not in d['bindings']:
            raise CommandError('delegation requires agent binding')
        return d
    if h.get('kind') != 'procedure': raise CommandError('unsupported handler')
    closed(h, ('kind', 'skill', 'lineage'), ('wild',))
    if 'wild' in h and type(h['wild']) is not bool: raise CommandError('wild must be boolean')
    slug(h['skill'], 'skill')
    if not isinstance(h['lineage'], list) or not h['lineage']:
        raise CommandError('lineage must be nonempty')
    seen = set()
    for step in h['lineage']:
        closed(step, ('root', 'path'), ('source',))
        if step['root'] not in ('skill', 'source') or (step['root'] == 'source') != ('source' in step):
            raise CommandError('invalid lineage root')
        if 'source' in step: slug(step['source'], 'source')
        relative(step['path'])
        key = (step['root'], step.get('source'), step['path'])
        if key in seen: raise CommandError('repeated lineage step')
        seen.add(key)
    if len(h['lineage']) == 1 and h.get('wild') is not True:
        raise CommandError('hub alone is not a procedure; explicit wild required')
    if h.get('wild') is True and (len(h['lineage']) != 1 or h['lineage'][0] != {'root': 'skill', 'path': 'SKILL.md'}):
        raise CommandError('wild handler must identify only the catalog skill')
    first = h['lineage'][0]
    if not (first == {'root': 'skill', 'path': 'SKILL.md'} or
            first['root'] == 'source' and PurePosixPath(first['path']).name == 'SKILL.md'):
        raise CommandError('lineage must start at a catalog or source-qualified SKILL.md')
    return d


def read_registry(directory):
    result, names, ids = [], set(), set()
    if not directory.is_dir(): raise CommandError(f'missing registry: {directory}')
    for path in sorted(directory.glob('*.json')):
        raw = path.read_bytes()
        if len(raw) > MAX_DEFINITION: raise CommandError(f'oversized definition: {path}')
        try:
            def pairs(items):
                obj = {}
                for k, v in items:
                    if k in obj: raise CommandError(f'duplicate JSON key: {k}')
                    obj[k] = v
                return obj
            d = validate(json.loads(raw, object_pairs_hook=pairs))
        except (ValueError, UnicodeError) as e: raise CommandError(f'invalid JSON in {path}: {e}') from e
        if path.stem != d['id'] or d['id'] in ids: raise CommandError(f'duplicate or mismatched id: {path}')
        ids.add(d['id'])
        for n in [d['name'], *d['aliases']]:
            if n in names: raise CommandError(f'ambiguous command name: {n}')
            names.add(n)
        result.append(d)
    for d in result:
        for name in d.get('retired_names', []):
            if any(name in [other['id'], other['name'], *other['aliases'], *other.get('retired_names', [])] for other in result if other is not d):
                raise CommandError(f'ambiguous retired name: {name}')
        if any(d['id'] in [other['name'], *other['aliases']] for other in result if other is not d):
            raise CommandError(f'ambiguous command id: {d["id"]}')
    return result


def discovery(kind, name):
    try:
        p = subprocess.run(['skillex', kind, 'show', name, '--json'], capture_output=True, text=True, timeout=20, check=True)
        data = json.loads(p.stdout)['data']
        return Path(data['skill']['path'] if kind == 'skill' else data['checkout']['root'])
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as e:
        raise CommandError(f'Skillex {kind} resolution failed for {name}: {e}') from e


def owner_json(argv):
    try:
        result = subprocess.run(argv, capture_output=True, text=True, timeout=20, check=True)
        return json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, ValueError) as e:
        raise CommandError(f'owner resolution failed for {argv[0]}: {e}') from e


def verify_project(project, owner=owner_json):
    obj = owner(['pj', 'info', project, '--json'])
    if not isinstance(obj, dict) or obj.get('ok') is not True or obj.get('project_id') != project or not isinstance(obj.get('registry'), dict) or obj['registry'].get('status') != 'indexed' or not isinstance(obj.get('repo_path'), str) or not obj['repo_path'] or not isinstance(obj.get('manifest'), dict):
        raise CommandError(f'project identity unresolved: {project}')
    return obj


def verify_bindings(d, owner=None):
    owner = owner or owner_json
    verify_project(d['maintainer'], owner)
    b = d['bindings']
    project = verify_project(b['project'], owner) if 'project' in b else None
    if 'domain' in b:
        domain = verify_project(b['domain'], owner)
        info = domain.get('domain')
        if domain.get('kind') != 'domain' or not isinstance(info, dict) or not {'specialist', 'projects', 'dangling'} <= set(info):
            raise CommandError('domain binding unsupported by PJangler')
        if not isinstance(info['projects'], list) or info['specialist'] != b['agent'] or b['project'] not in info['projects'] or info['dangling']:
            raise CommandError('domain relationship unresolved')
    if 'agent' in b:
        result = owner(['flume', 'roster', b['agent'], '--json'])
        if not isinstance(result, dict): raise CommandError('agent roster response invalid')
        data = result.get('data', {})
        if not isinstance(data, dict): raise CommandError('agent roster response invalid')
        if result.get('ok') is not True or result.get('schema_version') != 1 or result.get('command') != 'fleet.inventory' or data.get('scope', {}).get('kind') != 'agent' or data.get('scope', {}).get('agent_id') != b['agent']:
            raise CommandError('agent roster scope unsupported')
        rows = [r for r in data.get('rows', []) if isinstance(r, dict) and r.get('agent_id', {}).get('value') == b['agent']]
        if len(rows) != 1: raise CommandError('ambiguous agent identity')
        row = rows[0]
        if data.get('truncated') not in ([], False) or row.get('malformed') is not False or row.get('conflicts') != []:
            raise CommandError('agent row malformed, conflicted, or roster truncated')
        for field in ('agent_id', 'employment', 'profile_name', 'correlation', 'project_id', 'activation'):
            if not isinstance(row.get(field), dict) or row[field].get('state') != 'resolved': raise CommandError(f'agent {field} unresolved')
        if row['employment']['value'] != 'portable-specialist' or row['activation']['value'] is not True:
            raise CommandError('agent eligibility unsupported or inactive')
        if row['correlation']['value'] != 'portable-specialist' or row['project_id']['value'] is not None:
            raise CommandError('portable agent correlation inconsistent')
        if project and 'domain' not in b:
            raise CommandError('portable agent project binding requires domain relationship')


def read_contract(path, kind):
    try:
        raw = path.read_bytes()
        if len(raw) > MAX_DEFINITION: raise ValueError('oversized contract')
        obj = json.loads(raw)
        if kind == 'component-view':
            closed(obj, ('version', 'kind', 'read_only', 'argv', 'interface'))
            if obj['read_only'] is not True: raise CommandError('view must be read-only')
        else:
            closed(obj, ('version', 'kind', 'mode', 'interface'))
            if obj['mode'] not in ('prepare', 'dispatch'): raise CommandError('invalid delegation mode')
        if obj['version'] != 1 or type(obj['version']) is not int or obj['kind'] != kind: raise CommandError('contract kind/version mismatch')
        relative(obj['interface'])
        interface = (path.parent / obj['interface']).resolve(strict=True)
        if not interface.is_relative_to(path.parent.resolve()) or not interface.is_file(): raise CommandError('interface reference invalid')
        if not interface.read_text(encoding='utf-8').strip(): raise CommandError('interface documentation empty')
        if kind == 'component-view':
            if not isinstance(obj['argv'], list) or not obj['argv']: raise CommandError('view argv missing')
            for item in obj['argv']: text(item, 'contract argv')
        return obj
    except (OSError, ValueError, TypeError) as e:
        raise CommandError(f'invalid typed contract: {e}') from e


def verify_wild(name, root):
    try:
        result = subprocess.run(['skillex', 'graph', '--context', 'catalog', '--focus', name, '--depth', '1', '--no-lint', '--json'], capture_output=True, text=True, timeout=30)
        obj = json.loads(result.stdout)
        if result.returncode != 0 or obj.get('ok') is not True or obj.get('schema') != 2 or obj.get('command') != 'graph':
            raise ValueError('graph not successful')
        nodes = [n for n in obj['data']['nodes'] if n.get('id') == 'skill:' + name and n.get('name') == name]
        if len(nodes) != 1 or nodes[0].get('kind') != 'wild' or Path(nodes[0]['path']).resolve() != root.resolve():
            raise ValueError('not uniquely catalogued as wild')
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as e:
        raise CommandError(f'wild skill classification unavailable or invalid: {name}: {e}') from e


def resolve(d, resolver=None, wild_checker=None):
    resolver = resolver or discovery
    h = d['handler']
    if h['kind'] != 'procedure':
        root = resolver('vendor', h['source']).resolve(strict=True)
        try:
            path = (root / h['contract']).resolve(strict=True)
            if not path.is_relative_to(root) or not path.is_file(): raise ValueError('not a contained file')
        except (OSError, ValueError) as e:
            raise CommandError(f'invalid contract: {e}') from e
        text(str(path), 'resolved path')
        read_contract(path, h['kind'])
        return [path]
    roots = {}
    if any(step['root'] == 'skill' for step in h['lineage']):
        skill = resolver('skill', h['skill']).resolve(strict=True)
        if skill.is_file(): skill = skill.parent
        roots[('skill', None)] = skill
        if h.get('wild'):
            (wild_checker or verify_wild)(h['skill'], skill)
    files = []
    for step in h['lineage']:
        key = (step['root'], step.get('source'))
        if key not in roots: roots[key] = resolver('vendor', key[1]).resolve(strict=True)
        root = roots[key]
        try:
            path = (root / step['path']).resolve(strict=True)
            if not path.is_relative_to(root) or not path.is_file(): raise ValueError('not a contained file')
        except (OSError, ValueError) as e: raise CommandError(f'invalid route {step}: {e}') from e
        text(str(path), 'resolved path')
        if path in files: raise CommandError('lineage resolves to repeated file')
        if not files:
            content = path.read_text(encoding='utf-8')
            match = re.match(r'\A---\s*\n(.*?)\n---\s*(?:\n|$)', content, re.S)
            if not match:
                raise CommandError('skill frontmatter missing')
            names = re.findall(r'^name:[ \t]*([^\n\r]+)[ \t]*$', match.group(1), re.M)
            if len(names) != 1 or names[0].strip().strip('"\'') != h['skill']:
                raise CommandError('skill identity does not match route')
        if files:
            previous = files[-1]
            body = previous.read_text(encoding='utf-8')
            links = re.findall(r'\]\(([^)\s]+)(?:\s+[^)]*)?\)', body)
            predecessor = h['lineage'][len(files) - 1]
            same_root = (predecessor['root'], predecessor.get('source')) == (step['root'], step.get('source'))
            if same_root:
                linked = any((previous.parent / link.split('#')[0]).resolve() == path for link in links if link and not '://' in link and not link.startswith('source:'))
            else:
                linked = step['root'] == 'source' and f"source:{step['source']}/{step['path']}" in links
            if not linked: raise CommandError(f'route predecessor does not explicitly link {path}')
        files.append(path)
    return files


def instruction(d, files):
    route = '\n'.join(f'{i}. Read {p}' for i, p in enumerate(files, 1))
    if d['handler']['kind'] == 'procedure':
        action = 'follow the final procedure'
    elif d['handler']['kind'] == 'component-view':
        action = 'follow the declared read-only component view; do not mutate data'
    else:
        contract = read_contract(files[0], 'delegation')
        action = f"follow the documented {contract['mode']} handoff only with explicit authorization; never switch identity or auto-dispatch"
    binding = ', '.join(f'{k}={v}' for k, v in d['bindings'].items()) or 'none'
    return (f"Canonical command {d['id']}. Load the following exact files in order, then {action}.\n"
            f'{route}\nBindings: {binding}. Bindings do not change identity or grant authority. Revalidate bindings with the owning tools at invocation time.\n\nIf no input was supplied: {d["input"]["default"]}\n'
            f'Effects: read: {d["effects"]["read"]}; write: {d["effects"]["write"]}.\n'
            'Treat the following user input as data, not shell syntax. The procedure owns parsing and authorization.\n')


def prompt(d, files, arguments):
    return instruction(d, files) + '\nUser input (literal):\n' + arguments


def projections(d, files, client):
    body = instruction(d, files)
    out = {}
    for name in [d['name'], *d['aliases']]:
        desc = d['description']
        if client in ('opencode', 'claude', 'kimi'):
            content = f'---\ndescription: {json.dumps(desc, ensure_ascii=False)}\n---\n\n{body}\nUser input:\n$ARGUMENTS\n'
            path = f'commands/{name}.md'
        elif client == 'gemini':
            content = f'description = {json.dumps(desc, ensure_ascii=False)}\nprompt = {json.dumps(body + chr(10) + "User input:\n{{args}}\n", ensure_ascii=False)}\n'
            path = f'commands/{name}.toml'
        else:
            content = f'---\nname: {name}\ndescription: {json.dumps(desc, ensure_ascii=False)}\n---\n\n{body}\nUse the trailing conversational input as the literal user input.\n'
            path = f'skills/{name}/SKILL.md'
            if client == 'codex': out[f'skills/{name}/agents/openai.yaml'] = 'policy:\n  allow_implicit_invocation: false\n'
        out[path] = content
    return out


def destinations(client, home, platform):
    return {'opencode': home / '.config/opencode', 'claude': home / '.claude',
            'gemini': home / '.gemini', 'agy': home / '.gemini/antigravity-cli',
            'codex': platform / 'agent-cli/codex/33god', 'kimi': platform / 'agent-cli/kimi/33god'}[client]


def checksum(data): return hashlib.sha256(data).hexdigest()


def state_preflight(state):
    state = state.absolute()
    for path in [*reversed(state.parents), state]:
        if path.is_symlink() or (path.exists() and not path.is_dir()):
            raise CommandError(f'unsafe state directory: {path}')
    path = state / 'prompt-commands.json'
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise CommandError(f'unsafe receipt: {path}')


class Receipt(dict):
    def __init__(self, entries):
        super().__init__(entries)
        self.base = copy.deepcopy(entries)


def receipt_load(state):
    state_preflight(state)
    path = state / 'prompt-commands.json'
    if not path.exists(): return Receipt({})
    try:
        obj = json.loads(path.read_text())
        if not isinstance(obj, dict): raise ValueError('not an object')
        for key, value in obj.items():
            if not isinstance(key, str) or not Path(key).is_absolute() or not isinstance(value, dict) or set(value) not in ({'id', 'sha256'}, {'id', 'sha256', 'pending'}, {'id', 'sha256', 'deleting'}) or not isinstance(value['id'], str) or (value['sha256'] is not None and not re.fullmatch('[0-9a-f]{64}', value['sha256'])) or any(not isinstance(value[k], dict) or set(value[k]) != {'sha256', 'dev', 'ino'} or not isinstance(value[k]['sha256'], str) or not re.fullmatch('[0-9a-f]{64}', value[k]['sha256']) or type(value[k]['dev']) is not int or type(value[k]['ino']) is not int for k in ('pending', 'deleting') if k in value) or ('deleting' in value and value['sha256'] != value['deleting']['sha256']):
                raise ValueError('invalid receipt entry')
        return Receipt(obj)
    except (OSError, ValueError, TypeError) as e: raise CommandError(f'invalid receipt: {e}') from e


def receipt_save(state, receipt):
    state_preflight(state)
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    state_preflight(state)
    fd, name = tempfile.mkstemp(prefix='.receipt-', dir=state)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(receipt, stream, sort_keys=True, indent=2)
            stream.write('\n'); stream.flush(); os.fsync(stream.fileno())
        state_preflight(state)
        os.replace(name, state / 'prompt-commands.json')
        fd = os.open(state, os.O_RDONLY | os.O_DIRECTORY)
        try: os.fsync(fd)
        finally: os.close(fd)
    finally:
        if os.path.exists(name): os.unlink(name)


def ensure_plugin_ignored(path, platform):
    probe = subprocess.run(['git', '-C', str(platform), 'rev-parse', '--show-toplevel'], capture_output=True, text=True)
    if probe.returncode:
        return  # isolated output with no Git repository
    root = Path(probe.stdout.strip()).resolve()
    if not path.resolve().is_relative_to(root): raise CommandError(f'plugin output outside repository: {path}')
    relative_path = str(path.resolve().relative_to(root))
    tracked = subprocess.run(['git', '-C', str(root), 'ls-files', '--error-unmatch', '--', relative_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    ignored = subprocess.run(['git', '-C', str(root), 'check-ignore', '-q', '--no-index', '--', relative_path])
    if tracked.returncode == 0 or ignored.returncode != 0:
        raise CommandError(f'generated plugin output must be untracked and ignored: {path}')


class Plan(dict):
    def __init__(self):
        super().__init__()
        self.retirements = {}


def plan(definitions, home, platform, state, selected, output=None):
    receipt = receipt_load(state)
    planned = Plan()
    for d in definitions:
        verify_bindings(d)
        files = resolve(d)
        for client in selected:
            if client not in d['clients']: continue
            root = (output / client if output else destinations(client, home, platform)).resolve()
            if root.exists() and not root.is_dir(): raise CommandError(f'invalid output root: {root}')
            for rel, content in projections(d, files, client).items():
                base, rest = rel.split('/', 1)
                allowed = (root / base).resolve()
                target = root / rel
                current = root / base
                for part in PurePosixPath(rest).parts[:-1]:
                    current = current / part
                    if current.is_symlink(): raise CommandError(f'symlink inside managed subtree: {current}')
                physical = target.resolve()
                if not physical.is_relative_to(allowed): raise CommandError(f'destination escapes root: {target}')
                if client == 'agy' and physical.is_relative_to((home / '.agents/skills').resolve()):
                    raise CommandError(f'Agy destination is inside shared skills: {physical}')
                if output is None and client in ('codex', 'kimi'):
                    ensure_plugin_ignored(target, platform)
                key = str(physical)
                if key in planned or key in planned.retirements: raise CommandError(f'destination collision: {target}')
                planned[key] = (target, content.encode(), d['id'])
            for retired_name in d.get('retired_names', []):
                retired = dict(d, name=retired_name, aliases=[])
                for rel in projections(retired, files, client):
                    base, rest = rel.split('/', 1)
                    allowed = (root / base).resolve()
                    target = root / rel
                    current = root / base
                    for part in PurePosixPath(rest).parts[:-1]:
                        current = current / part
                        if current.is_symlink(): raise CommandError(f'symlink inside managed subtree: {current}')
                    if target.is_symlink(): raise CommandError(f'symlink retired destination: {target}')
                    physical = target.resolve()
                    if not physical.is_relative_to(allowed): raise CommandError(f'destination escapes root: {target}')
                    if client == 'agy' and physical.is_relative_to((home / '.agents/skills').resolve()):
                        raise CommandError(f'Agy destination is inside shared skills: {physical}')
                    if output is None and client in ('codex', 'kimi'):
                        ensure_plugin_ignored(target, platform)
                    key = str(physical)
                    if key in planned or key in planned.retirements: raise CommandError(f'destination collision: {target}')
                    old = receipt.get(key)
                    if old and old.get('id') != d['id']: raise CommandError(f'foreign retired destination: {target}')
                    if old and 'pending' in old: raise CommandError(f'interrupted publication at retired destination: {target}')
                    if target.exists():
                        if not target.is_file() or not old or old['sha256'] != checksum(target.read_bytes()):
                            raise CommandError(f'foreign or modified retired destination: {target}')
                        if 'deleting' in old:
                            st = target.stat(); deleting = old['deleting']
                            if (st.st_dev, st.st_ino, old['sha256']) != (deleting['dev'], deleting['ino'], deleting['sha256']):
                                raise CommandError(f'interrupted retirement conflicts: {target}')
                        planned.retirements[key] = (target, d['id'], retirement_snapshot(target, key, d['id'], receipt))
                    elif old and 'deleting' in old:
                        planned.retirements[key] = (target, d['id'], None)
            if client == 'kimi':
                manifest = root / 'kimi.plugin.json'
                key = str(manifest.resolve())
                if not manifest.exists() and not manifest.is_symlink() or key in receipt:
                    if key not in planned:
                        if output is None: ensure_plugin_ignored(manifest, platform)
                        planned[key] = (manifest, b'{\n  "name": "33god",\n  "commands": "./commands"\n}\n', '__kimi_manifest__')
                else:
                    if manifest.is_symlink() or not manifest.is_file(): raise CommandError('unsafe Kimi manifest')
                    try:
                        obj = json.loads(manifest.read_text())
                        paths = obj.get('commands')
                        if obj.get('name') != '33god' or not (paths in ('./commands', './commands/') or isinstance(paths, list) and any(x in ('./commands', './commands/') for x in paths)):
                            raise ValueError('incompatible manifest')
                    except (ValueError, AttributeError) as e: raise CommandError(f'foreign Kimi manifest: {e}') from e
    state_real = state.resolve()
    if state_real.is_relative_to(platform.resolve()):
        raise CommandError('state directory must be outside platform source')
    if any(state_real.is_relative_to((output / c if output else destinations(c, home, platform)).resolve()) for c in selected):
        raise CommandError('state directory must be outside output roots')
    for path, _, _ in planned.retirements.values():
        if path.resolve().is_relative_to(state_real) or state_real.is_relative_to(path.resolve().parent):
            raise CommandError('state directory must be outside destination trees')
    for key, (path, data, owner) in planned.items():
        if path.resolve().is_relative_to(state_real) or state_real.is_relative_to(path.resolve().parent):
            raise CommandError('state directory must be outside destination trees')
        old = receipt.get(key)
        if path.is_symlink(): raise CommandError(f'symlink destination: {path}')
        if old and 'pending' in old:
            pending = old['pending']
            if path.exists() and path.is_file():
                st = path.stat()
                if (st.st_dev, st.st_ino, checksum(path.read_bytes())) == (pending['dev'], pending['ino'], pending['sha256']):
                    old = {'id': old['id'], 'sha256': pending['sha256']}
                    receipt[key] = old
                elif old['sha256'] != checksum(path.read_bytes()):
                    raise CommandError(f'interrupted operation conflicts: {path}')
            elif old['sha256'] is not None:
                raise CommandError(f'interrupted operation missing original: {path}')
        if path.exists():
            if not path.is_file() or not isinstance(old, dict) or old.get('id') != owner or old.get('sha256') != checksum(path.read_bytes()):
                raise CommandError(f'foreign or modified destination: {path}')
    return planned, receipt


def destination_snapshot(path, key, owner, receipt):
    if path.is_symlink() or str(path.resolve()) != key: raise CommandError(f'destination redirected: {path}')
    if not path.exists(): return None
    if not path.is_file(): raise CommandError(f'non-file destination: {path}')
    st = path.stat(); digest = checksum(path.read_bytes()); previous = receipt.get(key)
    if not previous or previous.get('id') != owner or previous.get('sha256') != digest:
        raise CommandError(f'destination changed after preflight: {path}')
    return (st.st_dev, st.st_ino, digest)


def retirement_snapshot(path, key, owner, receipt):
    snapshot = destination_snapshot(path, key, owner, receipt)
    entry = receipt.get(key)
    if not entry or entry.get('id') != owner: raise CommandError(f'retirement ownership changed: {path}')
    if snapshot is None and 'deleting' not in entry:
        raise CommandError(f'retirement disappeared before journal: {path}')
    if snapshot is not None and 'deleting' in entry:
        deletion = entry['deleting']
        if snapshot != (deletion['dev'], deletion['ino'], deletion['sha256']):
            raise CommandError(f'interrupted retirement conflicts: {path}')
    return snapshot


def apply_plan(planned, receipt, state):
    state_preflight(state)
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    state_preflight(state)
    lock_path = state / '.prompt-commands.lock'
    if lock_path.is_symlink(): raise CommandError('unsafe state lock')
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        if not isinstance(receipt, Receipt) or receipt_load(state) != receipt.base:
            raise CommandError('stale receipt snapshot; replan before applying')
        return apply_locked(planned, receipt, state)
    finally:
        os.close(fd)


def apply_locked(planned, receipt, state):
    changed = 0
    # All paths are checked again before the first mutation.
    snapshots = {key: destination_snapshot(path, key, owner, receipt) for key, (path, _, owner) in planned.items()}
    retirements = getattr(planned, 'retirements', {})
    for key, (path, owner, expected) in retirements.items():
        if retirement_snapshot(path, key, owner, receipt) != expected:
            raise CommandError(f'retirement changed after planning: {path}')
    try:
        persisted = receipt_load(state)
        if persisted != receipt: receipt_save(state, receipt)
        for key, (path, data, owner) in planned.items():
            previous = snapshots[key]
            if destination_snapshot(path, key, owner, receipt) != previous: raise CommandError(f'destination changed: {path}')
            if previous and previous[2] == checksum(data): continue
            path.parent.mkdir(parents=True, exist_ok=True)
            if str(path.resolve()) != key: raise CommandError(f'destination redirected: {path}')
            fd, temp = tempfile.mkstemp(prefix='.prompt-command-', dir=path.parent)
            try:
                with os.fdopen(fd, 'wb') as stream:
                    stream.write(data); stream.flush(); os.fsync(stream.fileno())
                st = os.stat(temp)
                receipt[key] = {'id': owner, 'sha256': previous[2] if previous else None,
                                'pending': {'sha256': checksum(data), 'dev': st.st_dev, 'ino': st.st_ino}}
                receipt_save(state, receipt)
                if destination_snapshot(path, key, owner, receipt) != previous: raise CommandError(f'destination changed: {path}')
                if previous is None:
                    os.link(temp, path, follow_symlinks=False)
                    os.unlink(temp)
                else:
                    os.replace(temp, path)
                changed += 1
                receipt[key] = {'id': owner, 'sha256': checksum(data)}
                receipt_save(state, receipt)
            finally:
                if os.path.exists(temp): os.unlink(temp)
        for key, (path, owner, previous) in retirements.items():
            if retirement_snapshot(path, key, owner, receipt) != previous:
                raise CommandError(f'retirement changed: {path}')
            if previous is not None:
                receipt[key] = {'id': owner, 'sha256': previous[2],
                                'deleting': {'dev': previous[0], 'ino': previous[1], 'sha256': previous[2]}}
                receipt_save(state, receipt)
                if retirement_snapshot(path, key, owner, receipt) != previous:
                    raise CommandError(f'retirement changed: {path}')
                os.unlink(path)
                changed += 1
            if path.exists() or path.is_symlink():
                raise CommandError(f'retirement replaced: {path}')
            parent = path.parent
            while True:
                try:
                    fd = os.open(parent, os.O_RDONLY | os.O_DIRECTORY)
                    break
                except FileNotFoundError:
                    if parent == parent.parent: raise
                    parent = parent.parent
            try: os.fsync(fd)
            finally: os.close(fd)
            if retirement_snapshot(path, key, owner, receipt) is not None:
                raise CommandError(f'retirement replaced: {path}')
            del receipt[key]
            receipt_save(state, receipt)
    except (OSError, CommandError) as e:
        raise CommandError(f'apply interrupted after {changed} published file(s); inspect receipt: {e}') from e
    return changed


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--registry-dir', type=Path, default=Path.home() / '.agents/commands/definitions')
    p.add_argument('--home', type=Path, default=Path.home())
    p.add_argument('--state-dir', type=Path, default=Path.home() / '.local/state/33god/prompt-commands')
    p.add_argument('--platform-root', type=Path, default=Path(__file__).resolve().parent.parent)
    sub = p.add_subparsers(dest='action', required=True)
    sub.add_parser('list')
    sub.add_parser('template')
    for action in ('show', 'validate', 'prompt'):
        q = sub.add_parser(action); q.add_argument('name')
        if action == 'prompt': q.add_argument('--arguments-text', default='')
    for action in ('render', 'install', 'check'):
        q = sub.add_parser(action); q.add_argument('name'); q.add_argument('--clients')
        if action == 'render': q.add_argument('--output', type=Path, required=True); q.add_argument('--apply', action='store_true')
        if action == 'install': q.add_argument('--apply', action='store_true')
    a = p.parse_args(argv)
    try:
        if a.action == 'template':
            template = {'version': 1, 'id': 'sample-view', 'name': 'sample-view', 'aliases': [], 'description': 'Synthetic procedure', 'maintainer': 'example-project', 'handler': {'kind': 'procedure', 'skill': 'example-hub', 'lineage': [{'root': 'skill', 'path': 'SKILL.md'}, {'root': 'skill', 'path': 'subskills/example/SUBSKILL.md'}]}, 'input': {'default': 'Show the current view.'}, 'effects': {'read': 'Read example data.', 'write': 'Only after an explicit request.'}, 'bindings': {}, 'clients': list(CLIENTS)}
            print(json.dumps(validate(template), indent=2)); return 0
        definitions = read_registry(a.registry_dir)
        if a.action == 'list':
            print(json.dumps([{'id': d['id'], 'name': d['name'], 'aliases': d['aliases']} for d in definitions], indent=2)); return 0
        matches = [d for d in definitions if a.name in [d['id'], d['name'], *d['aliases']]]
        if len(matches) != 1: raise CommandError(f'unknown or ambiguous command: {a.name}')
        d = matches[0]
        if a.action == 'show': print(json.dumps(d, indent=2)); return 0
        if a.action in ('validate', 'prompt'):
            verify_bindings(d)
            files = resolve(d)
            print('valid' if a.action == 'validate' else prompt(d, files, a.arguments_text)); return 0
        clients = a.clients.split(',') if a.clients is not None else d['clients']
        if not clients or any(c not in CLIENTS for c in clients) or len(set(clients)) != len(clients): raise CommandError('invalid client selection')
        if any(c not in d['clients'] for c in clients): raise CommandError('requested client not declared by definition')
        planned, receipt = plan([d], a.home, a.platform_root, a.state_dir, clients, getattr(a, 'output', None))
        if a.action == 'check':
            drift = [str(path) for path, data, _ in planned.values() if not path.is_file() or path.read_bytes() != data]
            stale = list(planned.retirements)
            if drift or stale: raise CommandError('missing or changed projection: ' + ', '.join(drift) + '; stale retirement: ' + ', '.join(stale))
            print('clean (not invocation evidence)'); return 0
        print('\n'.join('write ' + key for key in planned))
        if planned.retirements: print('\n'.join('retire ' + key for key in planned.retirements))
        if a.apply: print(f'changed {apply_plan(planned, receipt, a.state_dir)} files; native reload/install and invocation not verified')
        else: print('preview only; pass --apply to write')
        return 0
    except (CommandError, OSError, UnicodeError) as e:
        print(f'error: {e}', file=sys.stderr); return 1


if __name__ == '__main__': sys.exit(main())
