"""The private inspector over its real Unix socket, against a ledger the real watcher wrote."""
import asyncio
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import AsyncMock, Mock
import uuid

HERE = Path(__file__).resolve().parents[1]
WATCHER = HERE.parent / "conversation-signals"
sys.path[:0] = [str(HERE), str(WATCHER), str(WATCHER / "tests")]
if "BLOODBANK_HOOKS_DIR" not in os.environ:
    common = subprocess.check_output(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=HERE, text=True).strip()
    os.environ["BLOODBANK_HOOKS_DIR"] = str(Path(common).parent / "bloodbank/services/agent-hooks")
import inspector
import journal
import runtime
import signals
from test_runtime import FakeJev, pair


class Connection(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__("localhost", timeout=5)
        self.path = str(path)

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.connect(self.path)


class InspectorTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.start, self.end = pair()
        asyncio.run(self.watch([self.start, self.end, {**self.start, "producer": "other"}]))
        self.id = journal.identity("conversation-signals", self.end["id"])
        self.sent, self.bus_up = [], True

        async def publisher(items, sent):
            if not self.bus_up:
                raise OSError("private")
            for event_id, body in items:
                self.sent.append(json.loads(body))
                sent(event_id)
        evaluators = inspector.load_evaluators(HERE / "evaluators.toml")
        evaluators["conversation-signals"]["ledger"] = self.root / "state.db"
        self.inspector = inspector.Inspector(evaluators, self.root / "own" / "assessments.db", publisher, retry=.05)
        self.path = self.root / "run" / "inspector.sock"
        server = inspector.Server(self.path, self.inspector)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    async def watch(self, events):
        worker = runtime.Worker(db_path=self.root / "state.db", buckets_dir=WATCHER / "buckets", classifier=FakeJev(.1),
                                stream="TEST", durable="test", project_resolver=lambda _: "infra")
        worker.js = Mock(publish=AsyncMock(return_value=Mock(stream="TEST")))
        for event in events:
            await worker.handle(Mock(subject=event["type"].replace("bloodbank.", "bloodbank.evt.", 1), data=signals.canonical(event),
                                     ack_sync=AsyncMock(), nak=AsyncMock(), term=AsyncMock()))
        worker.db.close()

    def call(self, path, body=None):
        connection = Connection(self.path)
        connection.request("GET" if body is None else "POST", path, None if body is None else json.dumps(body))
        response = connection.getresponse()
        value = json.loads(response.read())
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        connection.close()
        return response.status, value

    def judge(self, **changes):
        body = {"assessment_id": str(uuid.uuid4()), "revision": 1, "bucket_id": "pushback", "verdict": "invalid",
                "rationale": "private words", "supersedes": None, **changes}
        return body, *self.call(f"/evaluations/{self.id}/assessments", body)

    def test_only_this_user_can_open_it(self):
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.path.parent.stat().st_mode & 0o777, 0o700)
        self.assertEqual((self.root / "own" / "assessments.db").stat().st_mode & 0o777, 0o600)

    def test_configured_and_health(self):
        self.assertEqual(self.call("/health")[1]["status"], "ok")
        item, = self.call("/evaluators")[1]["evaluators"]
        self.assertIn("pushback", {b["id"] for b in item["buckets"] if b["enabled"]})
        self.assertEqual({s["carrier"]: s["support"] for s in item["sources"]}["copilot"], "unsupported")
        self.assertIsNotNone(item["activated_at"])

    def test_model_input_is_separate_from_its_surroundings(self):
        status, detail = self.call(f"/evaluations/{self.id}")
        self.assertEqual(status, 200)
        self.assertEqual([r["status"] for r in detail["revisions"]], ["invalidated", "completed"])
        request, = detail["model_inputs"]
        self.assertEqual(request["request"]["state"]["conversation"]["prompt"], "private source text")
        self.assertEqual(request["bucket_ids"], ["pushback"])
        used = next(b for b in detail["definitions"] if b["id"] == "pushback")
        result = next(r for r in detail["run"]["results"] if r["bucket_id"] == "pushback")
        self.assertEqual((used["sha256"], used["threshold"]), (result["bucket_sha256"], result["threshold"]))
        self.assertEqual([(s["role"], s["state"], s["conflicted"]) for s in detail["sources"]],
                         [("trigger", "available", False), ("start", "available", True), ("conflict", "available", True)])

    def test_missing_source_is_labelled(self):
        import sqlite3
        with sqlite3.connect(self.root / "state.db") as db:
            db.execute("DELETE FROM sources WHERE id=?", (self.start["id"],))
        row = next(s for s in self.call(f"/evaluations/{self.id}")[1]["sources"] if s["event_id"] == self.start["id"] and s["role"] != "conflict")
        self.assertEqual((row["state"], row["content"]), ("missing", None))

    def test_judgment_is_stored_once_and_its_words_stay_here(self):
        before = self.call(f"/evaluations/{self.id}")[1]["run"]
        body, status, first = self.judge()
        self.assertEqual((status, first["duplicate"], first["published"]), (200, False, True))
        again = self.call(f"/evaluations/{self.id}/assessments", body)[1]
        self.assertEqual((again["duplicate"], again["assessment"]), (True, first["assessment"]))
        self.assertEqual(self.call(f"/evaluations/{self.id}/assessments", {**body, "verdict": "valid"}), (409, {"error": "assessment_conflict"}))
        event, = self.sent
        journal.validate(event)
        self.assertNotIn("private words", json.dumps(event))
        detail = self.call(f"/evaluations/{self.id}")[1]
        self.assertEqual((detail["run"], detail["assessments"][0]["rationale"]), (before, "private words"))

    def test_judgment_can_replace_an_earlier_one(self):
        body, *_ = self.judge()
        self.assertEqual(self.judge(supersedes=body["assessment_id"], verdict="valid")[1], 200)
        self.assertEqual(self.judge(supersedes=str(uuid.uuid4()))[1:], (400, {"error": "unknown_superseded_assessment"}))
        self.assertEqual(self.judge(supersedes=body["assessment_id"], bucket_id=None)[1], 400)

    def test_judgment_must_name_something_that_exists(self):
        for changes, code in (({"revision": 9}, "unknown_revision"), ({"bucket_id": "nope"}, "unknown_bucket"), ({"verdict": "ok"}, "invalid_assessment"),
                              ({"assessment_id": "x"}, "invalid_assessment"), ({"rationale": "x" * 4001}, "invalid_assessment"), ({"extra": 1}, "invalid_assessment")):
            with self.subTest(changes=changes):
                self.assertEqual(self.judge(**changes)[1:], (400, {"error": code}))
        self.assertEqual(self.call(f"/evaluations/{uuid.uuid4()}/assessments", {**self.judge()[0], "assessment_id": str(uuid.uuid4())})[0], 404)
        self.assertEqual(self.judge(bucket_id=None, rationale=None)[1], 200)

    def test_bus_outage_saves_first_and_sends_later(self):
        self.bus_up = False
        _, status, answer = self.judge()
        self.assertEqual((status, answer["published"]), (200, False))
        self.bus_up = True
        deadline = time.monotonic() + 5
        while not self.sent and time.monotonic() < deadline:
            time.sleep(.02)
        self.assertEqual(len(self.sent), 1)

    def test_unknown_paths_and_unreadable_ledger(self):
        self.assertEqual(self.call(f"/evaluations/{uuid.uuid4()}"), (404, {"error": "evaluation_not_found"}))
        self.assertEqual(self.call("/evaluations/../state.db")[0], 404)
        self.inspector.evaluators["conversation-signals"]["ledger"] = self.root / "gone.db"
        self.assertEqual(self.call(f"/evaluations/{self.id}"), (503, {"error": "ledger_unavailable"}))
        self.assertEqual(self.call("/health")[1]["status"], "degraded")


if __name__ == "__main__":
    unittest.main()
