#!/usr/bin/env python3
"""Package an agent-researched accomplishment; never research, publish, or record one."""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path
import shutil
import tempfile
import re
import sys

import outcomes

MAX_NARRATIVE = 65536


def load(path, limit):
    with Path(path).open('rb') as stream:
        raw = stream.read(limit + 1)
    if len(raw) > limit:
        raise outcomes.OutcomeError(f'input exceeds {limit} bytes')
    return outcomes.strict_json(raw)


def narrative(value):
    required = {'version', 'summary', 'origin', 'discussion', 'impact', 'audience', 'audience_reviewed'}
    if not isinstance(value, dict) or set(value) != required:
        raise outcomes.OutcomeError('narrative requires exactly: ' + ', '.join(sorted(required)))
    if type(value['version']) is not int or value['version'] != 1:
        raise outcomes.OutcomeError('unknown narrative version')
    if value['audience'] not in ('operator', 'public') or value['audience_reviewed'] is not True:
        raise outcomes.OutcomeError('explicit audience review is required before rendering')
    for key in ('summary', 'origin'):
        outcomes.require_string(value[key], key)
    for key in ('discussion', 'impact'):
        for item in outcomes.nonempty_list(value[key], key):
            outcomes.require_string(item, key + ' entry')
    return value


def build(record, account, *, client=None):
    outcomes.validate(record)
    narrative(account)
    status = 'draft — recognition persistence not verified'
    if client is not None:
        event = client.raw(record['event_id'])
        if outcomes.record_from_event(event) != record:
            raise outcomes.OutcomeError('recognition readback differs from the report record')
        status = 'recorded — exact recognition readback verified'
    o = record['outcome']
    sources = [f"{p['role']} | {p['source_time']} | event {p['event_id']} | stored-text SHA-256 {p['text_sha256']}" for p in o['source_prompts']]
    sections = [
        ('What was accomplished', [account['summary']]),
        ('Why it matters', account['impact']),
        ('Where it began', [account['origin']]),
        ('Discussion and decisions', account['discussion']),
        ('Adopted decisions', o['decisions']),
        ('Landed changes', o['changes']),
        ('Evidence and checks', o['results']),
        ('Operator assessment', [o['operator_assessment']]),
        ('Limitations and unresolved claims', o['unknowns']),
        ('Source prompt references', sources),
    ]
    identity = [('Outcome ID', o['outcome_id']), ('Recognition event', record['event_id']),
                ('Recognition source', o['recognition_event_id']), ('Recognized at', o['recognized_at']),
                ('Affected projects', ', '.join(o['affected_projects'])), ('Recognition state', status),
                ('Audience', account['audience'])]
    # All narrative and record strings are plain text, not Markdown/HTML instructions.
    # Markdown code spans prevent links/images/raw tags from becoming active content.
    def plain(value):
        value = str(value).replace('\r\n', '\n').replace('\r', '\n')
        longest = max([len(s) for s in re.findall(r'`+', value)] or [0])
        fence = '`' * (longest + 1)
        return '\n'.join(f'{fence} {line} {fence}' for line in value.split('\n'))
    md = [f'# {plain(o["title"])}', '',
          'This report combines agent-authored research with sourced execution claims. Recognition is an operator assessment, not independent proof of quality or causation.', '']
    md.extend(f'**{label}:** {plain(value)}  ' for label, value in identity)
    markup = ['<!doctype html><html lang="en"><meta charset="utf-8">',
              '<meta name="viewport" content="width=device-width,initial-scale=1">',
              '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;">',
              f'<title>{html.escape(o["title"])}</title>',
              '<style>body{font:17px/1.65 system-ui,sans-serif;max-width:860px;margin:48px auto;padding:0 24px;color:#202522;background:#faf9f5}h1{line-height:1.15;font-size:2.3rem}h2{margin-top:2rem}li,p,dd{overflow-wrap:anywhere;white-space:pre-wrap}dt{font-weight:700}dd{margin:0 0 10px}.notice{border-left:4px solid #496c52;padding:12px 20px;background:#eef1e9}footer{margin-top:3rem;color:#565f58}</style>',
              f'<h1>{html.escape(o["title"])}</h1>',
              '<p class="notice">Agent-authored research and sourced execution claims. Recognition is an operator assessment, not independent proof of quality or causation.</p><dl>']
    for label, value in identity:
        markup.append(f'<dt>{html.escape(label)}</dt><dd>{html.escape(value)}</dd>')
    markup.append('</dl>')
    for title, items in sections:
        md.extend(['', '## ' + title, ''])
        markup.append('<section><h2>' + html.escape(title) + '</h2><ul>')
        for item in items:
            md.append('- ' + plain(item))
            markup.append('<li>' + html.escape(item) + '</li>')
        markup.append('</ul></section>')
    note = 'Full exact prompts, private archive locations and native session/message references are intentionally omitted. References do not prove causality. Publication and recognition persistence are separate stages.'
    md.extend(['', note, ''])
    markup.append('<footer>' + html.escape(note) + '</footer></html>\n')
    files = {'index.html': '\n'.join(markup).encode(), 'report.md': '\n'.join(md).encode()}
    manifest = {'version': 1, 'outcome_id': o['outcome_id'], 'recognition_event_id': record['event_id'],
                'recognition_state': status, 'audience': account['audience'],
                'audience_review_asserted': True,
                'files': {name: {'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw)} for name, raw in files.items()}}
    files['manifest.json'] = (json.dumps(manifest, indent=2, sort_keys=True) + '\n').encode()
    return files, manifest


def write_bundle(output, files):
    output = Path(output).absolute()
    if output.exists() or output.is_symlink():
        raise outcomes.OutcomeError('output must be a new bundle directory; existing content is preserved')
    output.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix='.accomplishment-', dir=output.parent))
    created = None
    identities = {}
    try:
        for name, raw in files.items():
            with (stage / name).open('xb') as stream:
                stream.write(raw)
            info = (stage / name).stat()
            identities[name] = (info.st_dev, info.st_ino)
        # Claim a new directory, never replace another invocation's output.
        output.mkdir()
        info = output.stat()
        created = (info.st_dev, info.st_ino)
        for name in files:
            os.rename(stage / name, output / name)
    except OSError:
        # Roll back only our exact inodes. Preserve intervening foreign content.
        if created and not output.is_symlink() and output.is_dir():
            info = output.stat()
            if (info.st_dev, info.st_ino) == created:
                for name, identity in identities.items():
                    path = output / name
                    if not path.is_symlink() and path.is_file():
                        info = path.stat()
                        if (info.st_dev, info.st_ino) == identity:
                            path.unlink()
                try:
                    output.rmdir()
                except OSError:
                    pass  # A foreign sibling keeps the directory in custody.
        raise
    finally:
        shutil.rmtree(stage)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('record', type=Path)
    parser.add_argument('--narrative', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--verify-record', action='store_true', help='Read the exact recognition from trusted Candystore before marking it recorded.')
    parser.add_argument('--base-url', default='http://localhost:8683')
    args = parser.parse_args(argv)
    try:
        record = load(args.record, outcomes.MAX_BYTES)
        account = load(args.narrative, MAX_NARRATIVE)
        client = outcomes.Client(args.base_url) if args.verify_record else None
        files, manifest = build(record, account, client=client)
        write_bundle(args.output, files)
        print(json.dumps({'status': 'rendered', 'published': False, 'outcome_id': manifest['outcome_id'],
                          'recognition_state': manifest['recognition_state'], 'files': manifest['files']}, indent=2))
        return 0
    except (outcomes.OutcomeError, OSError, UnicodeError) as exc:
        print('accomplishment report: ' + str(exc), file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
