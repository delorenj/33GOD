#!/usr/bin/env python3
"""Interrupt a running Hermes gateway session: the triage runner's wall-clock and token-budget stop.

    hermes-interrupt.py PROFILE SESSION_ID

A `hermes chat -Q` one-shot runs at the canonical gateway, and killing the client only detaches it
("accepted work continues at the gateway"). The runner therefore asks the gateway itself to stop the
turn: it attaches to the profile's gateway (as the chat client does), reads the session's execution
generation and sends session.interrupt for it. Prints one JSON line; exit 0 when the interrupt was
accepted, 1 otherwise. Run with the Hermes install's own interpreter (it imports hermes_cli).
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path


async def _interrupt(session_id: str) -> dict:
    from hermes_cli.gateway_client import connect_gateway

    async with connect_gateway() as client:
        generation = None
        try:
            snapshot = await client.rpc("session.resume", session_id=session_id, omit_messages=True)
            generation = snapshot.get("execution_generation")
        except Exception as exc:  # an unknown session: nothing to stop
            return {"ok": False, "error": f"resume: {exc}"[:300]}
        await client.rpc("session.interrupt", session_id=session_id, execution_generation=generation)
        return {"ok": True, "session_id": session_id, "execution_generation": generation}


def main() -> int:
    if len(sys.argv) != 3:
        print(json.dumps({"ok": False, "error": "usage: hermes-interrupt.py PROFILE SESSION_ID"}))
        return 2
    profile, session_id = sys.argv[1], sys.argv[2]
    home = Path(os.environ.get("HERMES_ROOT", Path.home() / ".hermes"))
    os.environ["HERMES_HOME"] = str(home / "profiles" / profile)
    sys.path.insert(0, os.environ.get("HERMES_AGENT_REPO", str(home / "hermes-agent")))
    try:
        result = asyncio.run(asyncio.wait_for(_interrupt(session_id), timeout=20))
    except Exception as exc:
        result = {"ok": False, "error": f"{type(exc).__name__}: {exc}"[:300]}
    print(json.dumps(result))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
