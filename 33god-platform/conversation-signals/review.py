"""On-demand metadata-only signal review. Human judgments are never filled by Jev."""
from __future__ import annotations

import hashlib
import html
import json
from pathlib import Path
import urllib.parse
import urllib.request
import uuid

TYPE = 'bloodbank.conversation.signal.detected'


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


def query_signals(base_url='http://127.0.0.1:8683', bucket=None, limit=100):
    if not 1 <= limit <= 1000:
        raise ValueError('limit must be 1..1000')
    query = urllib.parse.urlencode({'type': TYPE, 'producer': 'conversation-signals',
                                   'from': '1970-01-01T00:00:00Z', 'limit': limit, 'offset': 0})
    with urllib.request.urlopen(base_url.rstrip('/') + '/events?' + query, timeout=10) as response:
        data = json.load(response)
    rows = data.get('events')
    if not isinstance(rows, list):
        raise ValueError('invalid signal feed')
    selected = [e for e in rows if not bucket or e.get('data', {}).get('bucket_id') == bucket]
    return {'signals': selected, 'coverage': {'scope': 'bounded online retained detections',
            'limit': limit, 'possibly_truncated': len(rows) >= limit,
            'not_a_decision_denominator': True, 'bucket_filter': bucket}}


def render(result, output):
    """Render only safe, schema-defined metadata. Raw sources are not fetched."""
    items = []
    for event in result['signals']:
        data = event['data']
        items.append({key: data[key] for key in ['signal_id', 'bucket_id', 'bucket_version',
                     'bucket_sha256', 'excerpt_sha256', 'project_id', 'source_namespace',
                     'thread_id', 'turn_id', 'source_event_ids', 'target_event_id',
                     'context_complete', 'gaps', 'detected_at'] if key in data})
    manifest = {'format': 'conversation-signal-review-v1', 'template_version': 1,
                'signals': items, 'coverage': result['coverage'],
                'operator_assessment': None, 'operator_score': None}
    raw = canonical(manifest)
    revision = hashlib.sha256(raw).hexdigest()
    target = Path(output) / revision
    target.mkdir(parents=True, exist_ok=True)
    esc = lambda value: html.escape(str(value), quote=True)
    articles, markdown = [], ['# Conversation signal review', '', 'Snapshot: ' + revision, '',
        'These are classifier matches, not verified facts, improvement judgments or contribution scores.', '',
        'Only the operator determines influence and supplies a score, scale, scope and rationale.', '',
        'Coverage: ' + json.dumps(result['coverage'], sort_keys=True), '']
    for item in items:
        details = [('Signal', item['signal_id']), ('Bucket', item['bucket_id']),
                   ('Project', item.get('project_id') or 'unknown'),
                   ('Source events', ', '.join(item.get('source_event_ids', []))),
                   ('Coverage gaps', ', '.join(item.get('gaps', [])) or 'none recorded')]
        articles.append('<article><h2>' + esc(item['bucket_id']) + '</h2><dl>' +
                        ''.join('<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>' for k, v in details) + '</dl></article>')
        markdown += ['## ' + esc(item['bucket_id']), *['- ' + k + ': ' + esc(v) for k, v in details], '']
    markdown += ['## Operator assessment', '', '- Determination: not supplied', '- Score: not supplied',
                 '- Scale: not supplied', '- Scope/window: not supplied', '- Rationale: not supplied', '',
                 'The HTML form copies a response for explicit submission. It does not save or transmit it.', '']
    # The form carries no network endpoint: copy-back is deliberate, not fake persistence.
    page = '''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conversation signal review</title>
<style>body{font:17px/1.55 system-ui;color:#24332e;background:#faf8f2;margin:0}main{max-width:76ch;margin:auto;padding:2rem 1rem}h1,h2{font-family:Georgia,serif;line-height:1.15}h1{font-size:2.5rem}article,section{border-top:1px solid #b5c1b9;padding:1.5rem 0}dt{font-weight:600}dd{margin:0 0 .7rem;overflow-wrap:anywhere}label{display:block;margin:1rem 0}input,select,textarea,button{font:inherit;width:100%;box-sizing:border-box;padding:.55rem}textarea{min-height:6rem}button{background:#173e34;color:white;border:0;cursor:pointer}a{color:#145c73}#output{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><main><h1>Conversation signal review</h1><p>Jev found possible matches. These are not established facts or operator scores.</p><p>Full conversation sources remain private. Use the source IDs to inspect the evidence in an authorized session.</p><p><a href="manifest.json">Frozen review manifest</a> · <a href="report.md">Markdown version</a></p>''' + ''.join(articles) + '''<section><h2>Your determination and scoring</h2><p>This is an on-demand assessment, not a required review queue. Nothing is submitted from this page.</p><form id="assessment"><label>Determination<select name="determination" required><option value="">Choose yourself</option><option value="influenced">Influenced the decision</option><option value="did_not_influence">Did not influence</option><option value="uncertain">Uncertain</option></select></label><label>Your score<input name="score" type="number" step="any" required></label><label>Scale you used<input name="scale" required placeholder="e.g. 0–10"></label><label>Scope and time window<input name="scope" required placeholder="project, cohort, date range or lifetime as you judge it"></label><label>Your rationale<textarea name="rationale" required></textarea></label><button type="submit">Copy my assessment — does not save</button></form><p id="status" role="status"></p><pre id="output"></pre></section></main><script>
const revision=''' + json.dumps(revision) + ''';
document.getElementById('assessment').addEventListener('submit',async(e)=>{e.preventDefault();const form=new FormData(e.target);const value={record_kind:'operator_signal_assessment',review_revision:revision,determination:form.get('determination'),score:Number(form.get('score')),scale:form.get('scale'),scope:form.get('scope'),rationale:form.get('rationale')};const text=JSON.stringify(value,null,2);document.getElementById('output').textContent=text;try{await navigator.clipboard.writeText(text);document.getElementById('status').textContent='Copied. Paste this into your agent session to record it with your prompt provenance. Nothing was saved by this page.';}catch{document.getElementById('status').textContent='Clipboard unavailable. Select and copy the response below. Nothing was saved.';}});
</script></body></html>'''
    files = {'manifest.json': raw, 'report.md': '\n'.join(markdown).encode(), 'index.html': page.encode()}
    for name, content in files.items():
        path = target / name
        try:
            with path.open('xb') as stream:
                stream.write(content)
        except FileExistsError:
            if path.read_bytes() != content:
                raise ValueError('immutable report content changed')
    return {'directory': str(target), 'revision': revision, 'signal_count': len(items),
            'operator_score': None, 'operator_determination': None}
