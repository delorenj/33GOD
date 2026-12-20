#!/usr/bin/env python3
"""Read one exact Hermes session via its installed gateway client."""
import asyncio
import json
from pathlib import Path
import sys

HOME = Path.home() / '.hermes/profiles/33god-pm'
sys.path.insert(0, str(Path.home() / '.hermes/hermes-agent'))
from hermes_cli.gateway_client import connect_gateway
from hermes_cli.gateway_runtime import attachable, discover_gateway_endpoint


async def inspect(sid):
    endpoint = discover_gateway_endpoint(HOME)
    if not attachable(endpoint):
        raise RuntimeError('gateway unavailable')
    async with connect_gateway(endpoint=endpoint.endpoint) as client:
        s = await client.rpc('session.resume', session_id=sid, _timeout=8)
    if s.get('stored_session_id') != sid:
        raise RuntimeError('session identity mismatch')
    info = s.get('info') or {}
    tools = info.get('tools')
    return {'session_id': sid, 'settled': s.get('running') is False and s.get('pending') == []
            and not s.get('prompts'), 'tools_empty': tools == {},
            'generation': s.get('execution_generation')}


if __name__ == '__main__':
    try:
        print(json.dumps(asyncio.run(inspect(sys.argv[1]))))
    except Exception as exc:
        print(json.dumps({'settled': False, 'error': type(exc).__name__}))
        raise SystemExit(1)
