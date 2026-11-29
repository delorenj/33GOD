"""Isolated acceptance probes for the root-owned Krebs command block.

Run from any directory. Probes copy the hub into TMPDIR and never mutate source.
"""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[3]
hub = Path(__file__).resolve().parent
source_spec = root / 'krebs/krebs.usage.kdl'
cli = Path(os.environ.get('SKILLEX_SOURCE_CLI', str(Path.home() / 'code/skillex/dist/cli.js')))
assert cli.is_file(), f'Skillex source CLI unavailable: {cli}'
start, end = '<!-- skillex:commands:start -->', '<!-- skillex:commands:end -->'
assert source_spec.read_bytes() == (hub / 'usage.kdl').read_bytes(), 'source derivation failed'
current = (hub / 'SKILL.md').read_bytes()
assert current.count(start.encode()) == current.count(end.encode()) == 1
before, after = current.split(start.encode(), 1)[0], current.split(end.encode(), 1)[1]
# Compare surrounding bytes across the two actual generations, not merely hashes.
def invoke(path, cmd):
    run = subprocess.run(['node', str(cli), 'skill', cmd, '--path', str(path), '--json'], text=True, capture_output=True)
    try:
        result = json.loads(run.stdout)
    except ValueError as exc:
        raise AssertionError((cmd, run.returncode, run.stdout, run.stderr)) from exc
    assert run.returncode == result['exit'], (cmd, run.returncode, result)
    return result

def check(result, exit_code, code=None):
    assert result['exit'] == exit_code, result
    if code:
        assert code in [f['code'] for f in result['findings']], result
    print('exit', exit_code, code or 'none', 'changed', result['data'] and result['data'].get('changed'))

with tempfile.TemporaryDirectory(prefix='krebs-hub-', dir=os.environ['TMPDIR']) as tmp:
    fixture = Path(tmp) / 'skills/krebs'
    fixture.mkdir(parents=True)
    shutil.copy2(hub / 'SKILL.md', fixture / 'SKILL.md')
    shutil.copy2(hub / 'usage.kdl', fixture / 'usage.kdl')
    clean = (fixture / 'SKILL.md').read_bytes()
    check(invoke(fixture, 'lint'), 0)
    check(invoke(fixture, 'commands'), 0)
    check(invoke(fixture, 'commands'), 0)
    assert (fixture / 'SKILL.md').read_bytes() == clean
    print('stable-sha256', hashlib.sha256(clean).hexdigest())
    assert (fixture / 'SKILL.md').read_bytes().split(start.encode())[0] == before
    assert (fixture / 'SKILL.md').read_bytes().split(end.encode())[1] == after

    def probe(label, content, spec=None, lint=False, expected=3, code=None):
        (fixture / 'SKILL.md').write_bytes(content)
        if spec is None:
            shutil.copy2(hub / 'usage.kdl', fixture / 'usage.kdl')
        elif spec == 'missing':
            (fixture / 'usage.kdl').unlink(missing_ok=True)
        else:
            (fixture / 'usage.kdl').write_bytes(spec)
        result = invoke(fixture, 'lint' if lint else 'commands')
        print(label, end=' ')
        check(result, expected, code)
        assert (fixture / 'SKILL.md').read_bytes() == content, label + ' changed on refusal'
        return result

    for label, changed in [
        ('command', clean.replace(b'- `krebs tick`', b'- `krebs tick-STALE`', 1)),
        ('flag', clean.replace(b'`--board <KEY>`', b'`--board <STALE>`', 1)),
    ]:
        probe(label + '-drift', changed, lint=True, expected=6, code='W_HUB_COMMANDS_DRIFT')
        check(invoke(fixture, 'commands'), 0)
        assert (fixture / 'SKILL.md').read_bytes() == clean, label + ' regen did not restore'
        check(invoke(fixture, 'lint'), 0)

    probe('missing-spec-skip', clean, spec='missing', expected=0, code='I_HUB_COMMANDS_SPEC_MISSING')
    probe('malformed-spec-refusal', clean, spec=b'cmd { !', code='E_HUB_COMMANDS_SPEC_INVALID')
    for label, changed in [
        ('missing-start', clean.replace(start.encode(), b'', 1)),
        ('missing-end', clean.replace(end.encode(), b'', 1)),
        ('duplicate-start', clean.replace(start.encode(), start.encode() + b'\n' + start.encode(), 1)),
        ('duplicate-end', clean.replace(end.encode(), end.encode() + b'\n' + end.encode(), 1)),
        ('reversed', clean.replace(start.encode(), b'TEMP', 1).replace(end.encode(), start.encode(), 1).replace(b'TEMP', end.encode(), 1)),
    ]:
        probe(label + '-refusal', changed, code='E_HUB_COMMANDS_MARKERS')
print('ACCEPTANCE FIXTURES PASS')
