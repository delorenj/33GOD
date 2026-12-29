import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('prompt_commands', Path(__file__).parents[1] / 'prompt_commands.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def definition():
    return {'version': 1, 'id': 'sample', 'name': 'sample', 'aliases': [],
            'description': 'Synthetic example', 'maintainer': 'example',
            'handler': {'kind': 'procedure', 'skill': 'example', 'lineage': [
                {'root': 'skill', 'path': 'SKILL.md'},
                {'root': 'skill', 'path': 'nested/SUBSKILL.md'}]},
            'input': {'default': 'Show the current view.'},
            'effects': {'read': 'View data.', 'write': 'Only when explicitly requested.'},
            'bindings': {}, 'clients': list(m.CLIENTS)}


class Commands(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.skill = self.root / 'skill'
        (self.skill / 'nested').mkdir(parents=True)
        (self.skill / 'SKILL.md').write_text('---\nname: example\n---\n[route](nested/SUBSKILL.md)')
        (self.skill / 'nested/SUBSKILL.md').write_text('Leaf')
        self.resolve = lambda kind, name: self.skill
        self.d = definition()
        original_verify = m.verify_bindings
        m.verify_bindings = lambda d, owner=None: original_verify(d, owner) if owner else None
        self.addCleanup(setattr, m, 'verify_bindings', original_verify)

    def test_lineage_and_raw_text(self):
        files = m.resolve(m.validate(self.d), self.resolve)
        self.assertEqual(len(files), 2)
        raw = '"quoted"\n`code` $HOME {{args}} $ARGUMENTS'
        self.assertTrue(m.prompt(self.d, files, raw).endswith(raw))

    def test_missing_unlinked_and_escape(self):
        (self.skill / 'SKILL.md').write_text('No route')
        with self.assertRaises(m.CommandError): m.resolve(self.d, self.resolve)
        self.d['handler']['lineage'][1]['path'] = '../escape'
        with self.assertRaises(m.CommandError): m.validate(self.d)
        self.d['handler']['lineage'][1]['path'] = 'nested/SUBSKILL.md'
        (self.skill / 'nested/SUBSKILL.md').unlink()
        (self.skill / 'nested/SUBSKILL.md').symlink_to('/etc/passwd')
        with self.assertRaises(m.CommandError): m.resolve(self.d, self.resolve)

    def test_closed_and_bindings(self):
        self.d['extra'] = True
        with self.assertRaises(m.CommandError): m.validate(self.d)
        del self.d['extra']
        self.d['bindings'] = {'project': 'example'}
        m.validate(self.d)
        with self.assertRaises(m.CommandError): m.verify_bindings(self.d, lambda args: {'ok': False})

    def test_native_formats(self):
        import tomllib
        files = m.resolve(self.d, self.resolve)
        for c in m.CLIENTS:
            outputs = m.projections(self.d, files, c)
            combined = ''.join(outputs.values())
            self.assertNotIn('$( ', combined)
            if c == 'gemini':
                data = tomllib.loads(next(iter(outputs.values())))
                self.assertIn('{{args}}', data['prompt'])
            if c in ('opencode', 'claude', 'kimi'): self.assertIn('$ARGUMENTS', combined)
            if c == 'codex': self.assertIn('allow_implicit_invocation: false', combined)

    def test_deep_external_and_wild_routes(self):
        (self.skill / 'nested/SUBSKILL.md').write_text('[next](deeper/step.md)')
        deep = self.skill / 'nested/deeper'; deep.mkdir()
        (deep / 'step.md').write_text('[source](source:example/docs/procedure.md)')
        source = self.root / 'source'; (source / 'docs').mkdir(parents=True)
        (source / 'docs/procedure.md').write_text('external')
        self.d['handler']['lineage'].extend([
            {'root': 'skill', 'path': 'nested/deeper/step.md'},
            {'root': 'source', 'source': 'example', 'path': 'docs/procedure.md'}])
        files = m.resolve(m.validate(self.d), lambda kind, name: self.skill if kind == 'skill' else source)
        self.assertEqual(len(files), 4)
        self.d['handler']['lineage'] = [{'root': 'skill', 'path': 'SKILL.md'}]
        self.d['handler']['wild'] = True
        self.assertEqual(len(m.resolve(m.validate(self.d), self.resolve, lambda name, root: None)), 1)
        with self.assertRaises(m.CommandError):
            m.resolve(self.d, self.resolve, lambda name, root: (_ for _ in ()).throw(m.CommandError('not wild')))

    def test_cross_source_requires_explicit_route(self):
        source = self.root / 'source'; source.mkdir()
        (source / 'leaf.md').write_text('procedure')
        (self.skill / 'nested/SUBSKILL.md').write_text('See leaf.md')
        self.d['handler']['lineage'].append({'root': 'source', 'source': 'example', 'path': 'leaf.md'})
        lookup = lambda kind, name: self.skill if kind == 'skill' else source
        with self.assertRaises(m.CommandError): m.resolve(self.d, lookup)
        (self.skill / 'nested/SUBSKILL.md').write_text('[leaf](source:example/leaf.md)')
        self.assertEqual(len(m.resolve(self.d, lookup)), 3)

    def test_wild_rejects_spoof_and_source_root(self):
        from unittest.mock import patch
        self.d['handler']['lineage'] = [{'root': 'skill', 'path': 'SKILL.md'}]
        self.d['handler']['wild'] = True
        class Response:
            returncode = 0
            stdout = json.dumps({'ok': True, 'schema': 2, 'command': 'graph', 'data': {'nodes': [{'id': 'skill:example', 'name': 'example', 'kind': 'vendored', 'path': str(self.skill)}]}})
        with patch.object(m.subprocess, 'run', return_value=Response()):
            with self.assertRaises(m.CommandError): m.resolve(m.validate(self.d), self.resolve)
        self.d['handler']['lineage'] = [{'root': 'source', 'source': 'example', 'path': 'SKILL.md'}]
        with self.assertRaises(m.CommandError): m.validate(self.d)

    def test_source_route_does_not_resolve_catalog(self):
        (self.skill / 'SKILL.md').write_text('---\nname: example\n---\n[leaf](nested/SUBSKILL.md)')
        self.d['handler']['lineage'] = [
            {'root': 'source', 'source': 'example', 'path': 'SKILL.md'},
            {'root': 'source', 'source': 'example', 'path': 'nested/SUBSKILL.md'}]
        def resolver(kind, name):
            if kind == 'skill': raise AssertionError('catalog must not be queried')
            return self.skill
        self.assertEqual(len(m.resolve(self.d, resolver)), 2)

    def test_source_qualified_hub_identity_and_links(self):
        (self.skill / 'SKILL.md').write_text('---\nname: example\n---\n[leaf](nested/SUBSKILL.md)')
        self.d['handler']['lineage'] = [
            {'root': 'source', 'source': 'example', 'path': 'SKILL.md'},
            {'root': 'source', 'source': 'example', 'path': 'nested/SUBSKILL.md'}]
        self.assertEqual(len(m.resolve(m.validate(self.d), self.resolve)), 2)
        self.d['handler']['skill'] = 'wrong'
        with self.assertRaises(m.CommandError): m.resolve(self.d, self.resolve)

    def test_unsupported_and_cycles(self):
        self.d['handler']['lineage'].append({'root': 'skill', 'path': 'SKILL.md'})
        with self.assertRaises(m.CommandError): m.validate(self.d)
        self.d['handler'] = {'kind': 'delegation'}
        with self.assertRaises(m.CommandError): m.validate(self.d)

    def test_registry_rejects_duplicates(self):
        registry = self.root / 'registry'; registry.mkdir()
        (registry / 'sample.json').write_text(json.dumps(self.d))
        self.assertEqual(len(m.read_registry(registry)), 1)
        (registry / 'sample.json').write_text('{"version":1,"version":1}')
        with self.assertRaises(m.CommandError): m.read_registry(registry)

    def test_cli_list_show_and_bad_json(self):
        import subprocess
        registry = self.root / 'registry'; registry.mkdir()
        path = registry / 'sample.json'; path.write_text(json.dumps(self.d))
        cli = str(Path(__file__).parents[1] / 'prompt_commands.py')
        base = ['python3', cli, '--registry-dir', str(registry)]
        listed = subprocess.run(base + ['list'], capture_output=True, text=True)
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertEqual(json.loads(listed.stdout)[0]['id'], 'sample')
        shown = subprocess.run(base + ['show', 'sample'], capture_output=True, text=True)
        self.assertEqual(json.loads(shown.stdout)['id'], 'sample')
        template = subprocess.run(base + ['template'], capture_output=True, text=True)
        self.assertEqual(template.returncode, 0, template.stderr)
        m.validate(json.loads(template.stdout))
        path.write_text('{broken')
        self.assertNotEqual(subprocess.run(base + ['list'], capture_output=True).returncode, 0)

    def test_kimi_two_definitions_real_cli(self):
        import os, subprocess
        registry = self.root / 'registry'; registry.mkdir()
        self.d['clients'] = ['kimi']
        other = definition(); other.update(id='other', name='other', clients=['kimi'])
        for definition_ in (self.d, other):
            (registry / (definition_['id'] + '.json')).write_text(json.dumps(definition_))
        bin_dir = self.root / 'bin'; bin_dir.mkdir()
        skill = str(self.skill)
        (bin_dir / 'skillex').write_text('#!/usr/bin/env python3\nimport json\nprint(json.dumps({"data":{"skill":{"path":' + repr(skill) + '}}}))\n')
        (bin_dir / 'pj').write_text('#!/usr/bin/env python3\nimport json,sys\nprint(json.dumps({"ok":True,"project_id":sys.argv[2],"repo_path":"/example","manifest":{},"registry":{"status":"indexed"}}))\n')
        for executable in bin_dir.iterdir(): executable.chmod(0o755)
        cli = str(Path(__file__).parents[1] / 'prompt_commands.py')
        args = ['python3', cli, '--registry-dir', str(registry), '--home', str(self.root / 'home'), '--state-dir', str(self.root / 'state'), '--platform-root', str(self.root / 'platform')]
        env = dict(os.environ, PATH=str(bin_dir) + ':' + os.environ['PATH'])
        for name in ('sample', 'other'):
            result = subprocess.run(args + ['install', name, '--apply'], env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
        for name in ('sample', 'other'):
            result = subprocess.run(args + ['check', name], env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
        result = subprocess.run(args + ['install', 'sample', '--clients', 'claude'], env=env, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)

    def test_foreign_compatible_kimi_manifest_preserved(self):
        original = m.resolve
        m.resolve = lambda d: original(d, self.resolve)
        self.addCleanup(setattr, m, 'resolve', original)
        root = self.root / 'platform/agent-cli/kimi/33god'; root.mkdir(parents=True)
        manifest = root / 'kimi.plugin.json'
        content = '{"name":"33god","commands":"./commands/","description":"foreign"}'
        manifest.write_text(content)
        planned, receipt = m.plan([self.d], self.root / 'home', self.root / 'platform', self.root / 'state', ['kimi'])
        self.assertEqual(m.apply_plan(planned, receipt, self.root / 'state'), 1)
        self.assertEqual(manifest.read_text(), content)
        self.assertNotIn(str(manifest.resolve()), receipt)

    def test_stale_receipt_refuses_without_losing_ownership(self):
        original = m.resolve
        m.resolve = lambda d: original(d, self.resolve)
        self.addCleanup(setattr, m, 'resolve', original)
        home, state, platform = self.root / 'home', self.root / 'state', self.root / 'platform'
        second = definition(); second.update(id='other', name='other')
        plan_a, receipt_a = m.plan([self.d], home, platform, state, ['opencode'])
        plan_b, receipt_b = m.plan([second], home, platform, state, ['opencode'])
        m.apply_plan(plan_a, receipt_a, state)
        with self.assertRaisesRegex(m.CommandError, 'stale receipt'):
            m.apply_plan(plan_b, receipt_b, state)
        saved = m.receipt_load(state)
        self.assertEqual([v['id'] for v in saved.values()], ['sample'])
        self.assertFalse((home / '.config/opencode/commands/other.md').exists())

    def test_metadata_rejects_native_templates(self):
        for value in ('hello !{touch x}', '@{x}', '$1', '{{args}}', '`echo x`', 'del\x7f', 'c0\x01'):
            self.d['description'] = value
            with self.assertRaises(m.CommandError): m.validate(self.d)
        for value in ('foo/!{x}', 'foo/line\nfile', 'foo/"file"', 'foo/$1'):
            with self.assertRaises(m.CommandError): m.relative(value)

    def test_typed_contract_handler(self):
        self.d['handler'] = {'kind': 'component-view', 'source': '33god-platform', 'contract': 'nested/contract.json'}
        contract = self.skill / 'nested/contract.json'
        (self.skill / 'nested/interface.md').write_text('Interface')
        contract.write_text(json.dumps({'version': 1, 'kind': 'component-view', 'read_only': True, 'argv': ['example', 'show'], 'interface': 'interface.md'}))
        m.validate(self.d)
        files = m.resolve(self.d, lambda kind, name: self.skill)
        self.assertIn('read-only', m.instruction(self.d, files))
        self.d['handler']['kind'] = 'delegation'
        with self.assertRaises(m.CommandError): m.validate(self.d)
        self.d['bindings']['agent'] = 'agent-one'
        contract.write_text(json.dumps({'version': 1, 'kind': 'delegation', 'mode': 'prepare', 'interface': 'interface.md'}))
        m.validate(self.d)
        self.assertIn('never switch identity', m.instruction(self.d, files))

    def test_project_and_agent_bindings(self):
        self.d['bindings'] = {'project': '33god', 'agent': 'agent-one'}
        def field(value, state='resolved'): return {'value': value, 'state': state}
        project = {'ok': True, 'project_id': '33god', 'repo_path': '/example', 'manifest': {}, 'registry': {'status': 'indexed'}}
        maintainer = dict(project, project_id='example')
        row = {'agent_id': field('agent-one'), 'employment': field('portable-specialist'), 'profile_name': field('agent-one'), 'project_id': field(None), 'correlation': field('portable-specialist'), 'activation': field(True), 'malformed': False, 'conflicts': []}
        agent = {'schema_version': 1, 'ok': True, 'command': 'fleet.inventory', 'data': {'scope': {'kind': 'agent', 'agent_id': 'agent-one'}, 'rows': [row], 'truncated': []}}
        domain = dict(project, project_id='domain-one', kind='domain', domain={'specialist': 'agent-one', 'projects': ['33god'], 'dangling': []})
        def owner(args): return agent if args[0] == 'flume' else project if args[2] == '33god' else domain if args[2] == 'domain-one' else maintainer
        self.d['bindings']['domain'] = 'domain-one'
        m.verify_bindings(m.validate(self.d), owner)
        row['project_id']['state'] = 'conflicted'
        with self.assertRaises(m.CommandError): m.verify_bindings(self.d, owner)
        row['project_id']['state'] = 'resolved'
        row['activation']['value'] = False
        with self.assertRaises(m.CommandError): m.verify_bindings(self.d, owner)
        row['activation']['value'] = True
        row['conflicts'] = ['identity-conflict']
        with self.assertRaises(m.CommandError): m.verify_bindings(self.d, owner)
        row['conflicts'] = []
        agent['data']['truncated'] = ['rows']
        with self.assertRaises(m.CommandError): m.verify_bindings(self.d, owner)
        agent['data']['truncated'] = []
        del domain['kind']
        with self.assertRaises(m.CommandError): m.verify_bindings(self.d, owner)

    def test_invalid_roots_and_leaf_symlink(self):
        original = m.resolve
        m.resolve = lambda d: original(d, self.resolve)
        self.addCleanup(setattr, m, 'resolve', original)
        home = self.root / 'home'; platform = self.root / 'platform'; state = self.root / 'state'
        commands = home / '.config/opencode/commands'; commands.mkdir(parents=True)
        (commands / 'sample.md').symlink_to(self.root / 'outside')
        with self.assertRaises(m.CommandError): m.plan([self.d], home, platform, state, ['opencode'])
        (commands / 'sample.md').unlink()
        state.write_text('not a directory')
        with self.assertRaises(m.CommandError): m.plan([self.d], home, platform, state, ['opencode'])

    def test_bad_receipt_and_state_symlink(self):
        state = self.root / 'state'; state.mkdir()
        (state / 'prompt-commands.json').write_text('{"bad": {}}')
        with self.assertRaises(m.CommandError): m.receipt_load(state)
        (state / 'prompt-commands.json').unlink()
        (state / 'prompt-commands.json').symlink_to(self.root / 'outside')
        with self.assertRaises(m.CommandError): m.receipt_load(state)

    def test_changed_definition_and_interrupted_receipt(self):
        from unittest.mock import patch
        original = m.resolve
        m.resolve = lambda d: original(d, self.resolve)
        self.addCleanup(setattr, m, 'resolve', original)
        home, state, platform = self.root / 'home', self.root / 'state', self.root / 'platform'
        planned, receipt = m.plan([self.d], home, platform, state, ['opencode'])
        real_save = m.receipt_save
        count = 0
        def fail_second(s, r):
            nonlocal count
            count += 1
            if count == 2: raise OSError('synthetic interruption')
            return real_save(s, r)
        with patch.object(m, 'receipt_save', side_effect=fail_second):
            with self.assertRaisesRegex(m.CommandError, 'after 1 published'):
                m.apply_plan(planned, receipt, state)
        planned, receipt = m.plan([self.d], home, platform, state, ['opencode'])
        self.assertEqual(m.apply_plan(planned, receipt, state), 0)
        self.d['description'] = 'Changed synthetic example'
        planned, receipt = m.plan([self.d], home, platform, state, ['opencode'])
        self.assertEqual(m.apply_plan(planned, receipt, state), 1)

    def rename_setup(self):
        original = m.resolve
        m.resolve = lambda d: original(d, self.resolve)
        self.addCleanup(setattr, m, 'resolve', original)
        home, state, platform = self.root / 'home', self.root / 'state', self.root / 'platform'
        planned, receipt = m.plan([self.d], home, platform, state, list(m.CLIENTS))
        m.apply_plan(planned, receipt, state)
        self.d['name'] = 'renamed'
        self.d['retired_names'] = ['sample']
        return home, state, platform

    def test_rename_all_clients_and_noop(self):
        home, state, platform = self.rename_setup()
        planned, receipt = m.plan([self.d], home, platform, state, list(m.CLIENTS))
        self.assertEqual(len(planned.retirements), 7)
        self.assertNotIn('kimi.plugin.json', '\n'.join(planned.retirements))
        self.assertEqual(m.apply_plan(planned, receipt, state), 14)
        self.assertTrue(all(not Path(p).exists() for p in planned.retirements))
        again, receipt = m.plan([self.d], home, platform, state, list(m.CLIENTS))
        self.assertFalse(again.retirements)
        self.assertEqual(m.apply_plan(again, receipt, state), 0)

    def test_rename_subset_and_foreign_sibling(self):
        home, state, platform = self.rename_setup()
        sibling = home / '.claude/commands/other.md'; sibling.write_text('foreign')
        kimi = platform / 'agent-cli/kimi/33god/kimi.plugin.json'
        manifest = kimi.read_bytes()
        planned, receipt = m.plan([self.d], home, platform, state, ['claude'])
        self.assertEqual(m.apply_plan(planned, receipt, state), 2)
        self.assertEqual(sibling.read_text(), 'foreign')
        self.assertEqual(kimi.read_bytes(), manifest)
        self.assertTrue((home / '.config/opencode/commands/sample.md').exists())

    def test_rename_conflicts_before_writes(self):
        home, state, platform = self.rename_setup()
        old = home / '.claude/commands/sample.md'
        for mode in ('modified', 'foreign', 'symlink'):
            original = old.read_bytes()
            if mode == 'modified': old.write_text('edited')
            elif mode == 'foreign':
                receipt = m.receipt_load(state); receipt.pop(str(old.resolve())); m.receipt_save(state, receipt)
            else:
                old.unlink(); old.symlink_to(self.root / 'missing')
            with self.assertRaises(m.CommandError):
                m.plan([self.d], home, platform, state, list(m.CLIENTS))
            self.assertFalse((home / '.config/opencode/commands/renamed.md').exists())
            if mode == 'symlink': old.unlink(); old.write_bytes(original)
            else: old.write_bytes(original)
            if mode == 'foreign':
                receipt = m.receipt_load(state); receipt[str(old.resolve())] = {'id': 'sample', 'sha256': m.checksum(original)}; m.receipt_save(state, receipt)

    def test_rename_interrupted_deletion_recovery_and_replacement(self):
        from unittest.mock import patch
        home, state, platform = self.rename_setup()
        planned, receipt = m.plan([self.d], home, platform, state, ['claude'])
        old = home / '.claude/commands/sample.md'
        real_unlink = m.os.unlink
        def interrupted(path, *args, **kwargs):
            if Path(path) == old:
                real_unlink(path, *args, **kwargs)
                raise OSError('after unlink')
            return real_unlink(path, *args, **kwargs)
        with patch.object(m.os, 'unlink', side_effect=interrupted):
            with self.assertRaises(m.CommandError): m.apply_plan(planned, receipt, state)
        self.assertIn('deleting', m.receipt_load(state)[str(old)])
        old.write_text('foreign replacement')
        with self.assertRaises(m.CommandError): m.plan([self.d], home, platform, state, ['claude'])
        old.unlink()
        planned, receipt = m.plan([self.d], home, platform, state, ['claude'])
        self.assertEqual(m.apply_plan(planned, receipt, state), 0)
        self.assertNotIn(str(old), m.receipt_load(state))

    def test_retirement_replacement_after_plan_refuses_before_publication(self):
        home, state, platform = self.rename_setup()
        planned, receipt = m.plan([self.d], home, platform, state, ['claude'])
        old = home / '.claude/commands/sample.md'
        content = old.read_bytes()
        replacement = old.with_name('replacement.md'); replacement.write_bytes(content)
        replacement.replace(old)
        with self.assertRaisesRegex(m.CommandError, 'retirement changed after planning'):
            m.apply_plan(planned, receipt, state)
        self.assertEqual(old.read_bytes(), content)
        self.assertFalse((old.parent / 'renamed.md').exists())
        self.assertNotIn('deleting', m.receipt_load(state)[str(old)])

    def test_interrupted_retirement_recovers_after_parent_removed(self):
        from unittest.mock import patch
        home, state, platform = self.rename_setup()
        planned, receipt = m.plan([self.d], home, platform, state, ['agy'])
        old = home / '.gemini/antigravity-cli/skills/sample/SKILL.md'
        real_unlink = m.os.unlink
        def interrupted(path, *args, **kwargs):
            if Path(path) == old:
                real_unlink(path, *args, **kwargs)
                raise OSError('after unlink')
            return real_unlink(path, *args, **kwargs)
        with patch.object(m.os, 'unlink', side_effect=interrupted):
            with self.assertRaises(m.CommandError): m.apply_plan(planned, receipt, state)
        old.parent.rmdir()
        self.assertIn('deleting', m.receipt_load(state)[str(old)])
        planned, receipt = m.plan([self.d], home, platform, state, ['agy'])
        old.parent.mkdir(); old.write_text('foreign replacement')
        with self.assertRaises(m.CommandError): m.apply_plan(planned, receipt, state)
        self.assertEqual(old.read_text(), 'foreign replacement')
        self.assertIn('deleting', m.receipt_load(state)[str(old)])
        old.unlink(); old.parent.rmdir()
        planned, receipt = m.plan([self.d], home, platform, state, ['agy'])
        self.assertEqual(m.apply_plan(planned, receipt, state), 0)
        self.assertFalse(old.parent.exists())
        self.assertNotIn(str(old), m.receipt_load(state))

    def test_journaled_retirement_rejects_identical_replacement(self):
        from unittest.mock import patch
        home, state, platform = self.rename_setup()
        planned, receipt = m.plan([self.d], home, platform, state, ['claude'])
        old = home / '.claude/commands/sample.md'
        real_unlink = m.os.unlink
        def interrupted(path, *args, **kwargs):
            if Path(path) == old: raise OSError('before unlink')
            return real_unlink(path, *args, **kwargs)
        with patch.object(m.os, 'unlink', side_effect=interrupted):
            with self.assertRaises(m.CommandError): m.apply_plan(planned, receipt, state)
        content = old.read_bytes()
        replacement = old.with_name('replacement.md'); replacement.write_bytes(content)
        replacement.replace(old)
        with self.assertRaisesRegex(m.CommandError, 'interrupted retirement conflicts'):
            m.plan([self.d], home, platform, state, ['claude'])
        self.assertEqual(old.read_bytes(), content)

    def test_rename_cli_preview_and_check(self):
        from contextlib import redirect_stdout, redirect_stderr
        from io import StringIO
        home, state, platform = self.rename_setup()
        registry = self.root / 'registry'; registry.mkdir()
        (registry / 'sample.json').write_text(json.dumps(self.d))
        base = ['--registry-dir', str(registry), '--home', str(home), '--state-dir', str(state), '--platform-root', str(platform)]
        output, errors = StringIO(), StringIO()
        with redirect_stdout(output), redirect_stderr(errors):
            self.assertEqual(m.main(base + ['install', 'renamed', '--clients', 'claude']), 0)
            self.assertIn('write ', output.getvalue())
            self.assertIn('retire ', output.getvalue())
            self.assertEqual(m.main(base + ['check', 'renamed', '--clients', 'claude']), 1)
            self.assertIn('stale retirement', errors.getvalue())
            self.assertEqual(m.main(base + ['install', 'renamed', '--clients', 'claude', '--apply']), 0)
            self.assertEqual(m.main(base + ['check', 'renamed', '--clients', 'claude']), 0)

    def test_retired_name_validation_and_registry_collision(self):
        for value in ('old', ['sample'], ['bad/name'], ['old', 'old']):
            self.d['retired_names'] = value
            with self.assertRaises(m.CommandError): m.validate(self.d)
        self.d['retired_names'] = ['old']
        registry = self.root / 'registry'; registry.mkdir()
        other = definition(); other.update(id='other', name='old')
        for d in (self.d, other): (registry / (d['id'] + '.json')).write_text(json.dumps(d))
        with self.assertRaisesRegex(m.CommandError, 'ambiguous retired'): m.read_registry(registry)

    def test_agy_shared_skill_root_refused(self):
        original = m.resolve
        m.resolve = lambda d: original(d, self.resolve)
        self.addCleanup(setattr, m, 'resolve', original)
        home = self.root / 'home'
        shared = home / '.agents/skills'; shared.mkdir(parents=True)
        agy = home / '.gemini/antigravity-cli'; agy.mkdir(parents=True)
        (agy / 'skills').symlink_to(shared, target_is_directory=True)
        with self.assertRaises(m.CommandError):
            m.plan([self.d], home, self.root / 'platform', self.root / 'state', ['agy'])
        self.assertTrue((agy / 'skills').is_symlink())

    def test_preflight_and_noop(self):
        old = m.discovery
        m.discovery = self.resolve
        self.addCleanup(setattr, m, 'discovery', old)
        # resolve's default argument is deliberately injectable; patch it for this test.
        original = m.resolve
        m.resolve = lambda d: original(d, self.resolve)
        self.addCleanup(setattr, m, 'resolve', original)
        home, state, platform = self.root / 'home', self.root / 'state', self.root / 'platform'
        alias = home / '.claude/commands'; alias.parent.mkdir(parents=True)
        target = self.root / 'foreign-dir'; target.mkdir(); alias.symlink_to(target, target_is_directory=True)
        (target / 'other.md').write_text('foreign')
        planned, receipt = m.plan([self.d], home, platform, state, ['claude', 'opencode'])
        self.assertEqual(m.apply_plan(planned, receipt, state), 2)
        planned, receipt = m.plan([self.d], home, platform, state, ['claude', 'opencode'])
        self.assertEqual(m.apply_plan(planned, receipt, state), 0)
        self.assertEqual((target / 'other.md').read_text(), 'foreign')
        (target / 'sample.md').write_text('edited')
        with self.assertRaises(m.CommandError): m.plan([self.d], home, platform, state, ['claude', 'opencode'])


if __name__ == '__main__': unittest.main()
