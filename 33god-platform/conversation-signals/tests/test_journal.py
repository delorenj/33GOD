"""The watcher's journal: every completed turn leaves a cycle, whatever happened to it."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock, Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT.parent / "evaluations"), str(Path(__file__).resolve().parent)]
if "BLOODBANK_HOOKS_DIR" not in os.environ:
    common = subprocess.check_output(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT, text=True).strip()
    os.environ["BLOODBANK_HOOKS_DIR"] = str(Path(common).parent / "bloodbank/services/agent-hooks")
import journal
import runtime
import signals
from test_runtime import FakeJev, pair

PRIVATE = (b"private source text", b"private reply", b"private error", b"substantive operator objection")


class JournalCase(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.buckets = self.root / "buckets"
        shutil.copytree(ROOT / "buckets", self.buckets)
        self.jev = FakeJev(.1)
        self.projects = lambda _: "infra"
        self.bus = []
        self.open()
        self.addCleanup(lambda: self.worker.db.close())

    def open(self):
        self.worker = runtime.Worker(db_path=self.root / "state.db", buckets_dir=self.buckets, classifier=self.jev,
                                     stream="TEST", durable="test", project_resolver=lambda e: self.projects(e))

        async def publish(subject, body, headers):
            self.bus.append((subject, json.loads(body)))
            return Mock(stream="TEST")
        self.worker.js = Mock(publish=publish)

    async def deliver(self, event, subject=None):
        raw = event if isinstance(event, bytes) else signals.canonical(event)
        subject = subject or event["type"].replace("bloodbank.", "bloodbank.evt.", 1)
        msg = Mock(subject=subject, data=raw, ack_sync=AsyncMock(), nak=AsyncMock(), term=AsyncMock())
        await self.worker.handle(msg)
        return msg

    async def turn(self, *args, **changes):
        a, b = pair(*args)
        for event in (a, b):
            event["data"].update(changes.get(event["type"].rsplit(".")[-1], {}))
        await self.deliver(a)
        await self.deliver(b)
        return a, b

    def runs(self, trigger=None):
        """Every published run revision, each checked against the real contract and for private text."""
        found = []
        for subject, envelope in self.bus:
            if subject.endswith("evaluation.run.recorded"):
                journal.validate(envelope)
                for text in PRIVATE:
                    self.assertNotIn(text, signals.canonical(envelope))
                if trigger in (None, envelope["data"]["trigger"]["event_id"]):
                    found.append(envelope["data"])
        self.assertEqual(self.worker.journal.status()["invalid_revisions"], 0)
        return found

    def add_buckets(self, count):
        template = (self.buckets / "pushback.toml").read_text()
        for i in range(count):
            (self.buckets / f"extra{i}.toml").write_text(template.replace('id = "pushback"', f'id = "extra{i}"'))


class JournalTests(JournalCase):
    async def test_no_match_is_recorded_with_usage_and_unknown_cost(self):
        _, end = await self.turn()
        run, = self.runs()
        self.assertEqual((run["status"], run["revision"], run["trigger"]["event_id"]), ("completed", 1, end["id"]))
        self.assertEqual({r["bucket_id"]: r["disposition"] for r in run["results"]},
                         {"pushback": "no_match", "dependency": "disabled", "important-fact": "disabled"})
        self.assertEqual((run["usage"]["input_tokens"], run["usage"]["cost_usd"], run["usage"]["attempts_with_cost"]), (100, None, 0))
        self.assertEqual((run["source"]["carrier"], run["source"]["project_id"]), ("test", "infra"))
        self.assertEqual(run["attempts"][0]["returned_model"], "test-model-1")

    async def test_match_names_its_signal(self):
        self.jev.value = .9
        await self.turn()
        signal = next(e for s, e in self.bus if s.endswith("signal.detected"))
        self.assertEqual(self.runs()[0]["results"][-1]["signal_id"], signal["id"])

    async def test_waiting_then_completed_and_duplicates_add_nothing(self):
        a, b = pair()
        await self.deliver(b)
        await self.deliver(b)
        self.assertEqual([(r["status"], r["reason"]) for r in self.runs()], [("waiting", "missing_start")])
        await self.deliver(a)
        await self.deliver(a)
        await self.deliver(b)
        self.assertEqual([(r["revision"], r["status"]) for r in self.runs()], [(1, "waiting"), (2, "completed")])

    async def test_skipped_turns_say_why_and_are_not_negatives(self):
        cases = [(("one", "[crank] go on"), {}, "excluded", "automation_excluded"),
                 (("note", "<task-notification>\n<task-id>1</task-id>"), {}, "excluded", "automation_excluded"),
                 (("agent", '<agent-message from="a1">\nDone'), {}, "excluded", "automation_excluded"),
                 (("two",), {"completed": {"reply_text": ""}}, "gap", "missing_content"),
                 (("three",), {"completed": {"outcome": "cancelled"}}, "gap", "turn_not_completed"),
                 (("four",), {"started": {"prompt_truncated": True}}, "gap", "source_truncated"),
                 (("five", "x" * 13000), {}, "gap", "excerpt_too_large")]
        for args, changes, status, reason in cases:
            _, end = await self.turn(*args, **changes)
            run, = self.runs(end["id"])
            with self.subTest(reason=reason):
                self.assertEqual((run["status"], run["reason"], run["source"]["project_id"]), (status, reason, "infra"))
                self.assertEqual(run["results"][-1]["disposition"], "not_evaluated")
        self.assertEqual(self.jev.calls, 0)

    async def test_later_chunk_failure_keeps_the_first_and_never_double_counts(self):
        self.add_buckets(26)
        self.jev.value = lambda call: signals.ClassifierError("timeout") if call == 2 else .1
        _, end = await self.turn()
        partial = self.runs()[-1]
        self.assertEqual((partial["status"], partial["retrying"]), ("partial", True))
        self.assertEqual(sorted(r["disposition"] for r in partial["results"]).count("no_match"), 25)
        await self.deliver(end)
        done = self.runs()[-1]
        self.assertEqual((done["status"], done["revision"]), ("completed", 2))
        self.assertEqual([len(ids) for ids in self.jev.sent], [25, 2, 2])
        self.assertEqual([(a["chunk_index"], a["outcome"], a["error_code"]) for a in done["attempts"]],
                         [(0, "succeeded", None), (1, "failed", "timeout"), (1, "succeeded", None)])
        self.assertEqual((done["usage"]["input_tokens"], done["usage"]["attempts_with_tokens"], done["usage"]["attempts"]), (200, 2, 3))

    async def test_crash_after_sending_leaves_an_unknown_attempt(self):
        def crash(body, ids):
            raise KeyboardInterrupt
        self.jev.send = crash
        a, b = pair()
        await self.deliver(a)
        with self.assertRaises(KeyboardInterrupt):
            await self.deliver(b)
        del self.jev.send
        self.worker.db.close()
        self.open()
        await self.deliver(b)
        run = self.runs()[-1]
        self.assertEqual((run["status"], run["usage"]["unknown"], run["usage"]["succeeded"]), ("completed", 1, 1))
        self.assertEqual((run["usage"]["input_tokens"], run["usage"]["attempts_with_tokens"]), (100, 1))

    async def test_a_long_outage_does_not_flood(self):
        self.jev.value = signals.ClassifierError("http_503")
        _, end = await self.turn()
        for _ in range(69):
            await self.deliver(end)
        self.assertEqual([r["usage"]["attempts"] for r in self.runs()], [1, 2, 4, 8, 16, 32, 64])
        self.jev.value = .1
        await self.deliver(end)
        last = self.runs()[-1]
        self.assertEqual((last["status"], last["usage"]["attempts"], len(last["attempts"])), ("completed", 71, 64))

    async def test_conflict_after_settling_invalidates_but_keeps_the_result(self):
        a, b = await self.turn()
        await self.deliver({**a, "producer": "other"})
        first, last = self.runs()
        self.assertEqual((last["status"], last["reason"], last["revision"]), ("invalidated", "source_conflict", 2))
        self.assertEqual((first["results"], first["timing"]["settled_at"]), (last["results"], last["timing"]["settled_at"]))

    async def test_two_starts_are_a_gap_that_lists_all_of_them(self):
        (a, b), (c, _) = pair(), pair()
        for event in (a, c, b):
            await self.deliver(event)
        run, = self.runs()
        self.assertEqual((run["status"], run["reason"]), ("gap", "ambiguous_source"))
        self.assertEqual(set(run["source"]["event_ids"]), {a["id"], b["id"], c["id"]})

    async def test_a_new_conflict_after_a_gap_invalidates_once(self):
        (a, b), (c, _) = pair(), pair()
        for event in (a, c, b):
            await self.deliver(event)
        for event in ({**a, "producer": "other"}, c, {**a, "producer": "other"}):
            await self.deliver(event)
        self.assertEqual([(r["status"], r["reason"]) for r in self.runs()],
                         [("gap", "ambiguous_source"), ("invalidated", "source_conflict")])
        self.assertEqual(self.runs()[-1]["results"], self.runs()[0]["results"])

    async def test_both_ends_of_the_prior_turn_are_listed_and_can_invalidate(self):
        a, b = await self.turn("first")
        c, d = pair("second")
        c["causationid"] = b["id"]
        await self.deliver(c)
        await self.deliver(d)
        run, = self.runs(d["id"])
        self.assertEqual(set(run["source"]["event_ids"]), {e["id"] for e in (a, b, c, d)})
        await self.deliver({**a, "producer": "other"})
        self.assertEqual(self.runs(d["id"])[-1]["status"], "invalidated")

    async def test_a_readable_id_names_the_rejected_cycle_but_never_touches_another(self):
        a, b = pair()
        broken = {**b, "data": {"thread_id": 5}}
        await self.deliver(broken)
        run, = self.runs(b["id"])
        self.assertEqual((run["status"], run["trigger"]["key"]), ("rejected", b["id"]))
        await self.deliver(a)
        await self.deliver(b)
        good = self.runs(b["id"])[-1]
        self.assertEqual((good["evaluation_id"], good["status"], good["source"]["carrier"]), (run["evaluation_id"], "completed", "test"))
        await self.deliver(broken)
        self.assertEqual(self.runs(b["id"])[-1], good)
        self.assertEqual((self.runs()[-1]["status"], self.runs()[-1]["trigger"]["key"][:7]), ("rejected", "sha256:"))

    async def test_malformed_input_is_rejected_once_without_its_content(self):
        for raw, subject in ((b'{"private reply": NaN}', runtime.END), (b"\xff", runtime.START), (b"x" * (runtime.MAX_INPUT + 1), runtime.END)):
            msg = await self.deliver(raw, subject)
            await self.deliver(raw, subject)
            msg.term.assert_awaited_once()
        self.assertEqual([(r["status"], r["reason"], r["taxonomy"]) for r in self.runs()],
                         [("rejected", "invalid_source", None)] * 2 + [("rejected", "source_too_large", None)])

    async def test_broken_definitions_are_visible_and_then_recover(self):
        a, b = pair()
        await self.deliver(a)
        path = self.buckets / "pushback.toml"
        good = path.read_text()
        path.write_text("broken = [")
        await self.deliver(b)
        self.assertEqual([(r["status"], r["reason"], r["retrying"]) for r in self.runs()], [("failed", "config_invalid", True)])
        path.write_text(good)
        await self.deliver(b)
        self.assertEqual((self.runs()[-1]["status"], self.runs()[-1]["taxonomy"]["bucket_count"]), ("completed", 3))

    async def test_project_lookup_failure_is_visible(self):
        def pending(_):
            raise runtime.Retryable("project_lookup_pending")
        self.projects = pending
        _, end = await self.turn()
        self.projects = lambda _: None
        await self.deliver(end)
        self.assertEqual([(r["status"], r["reason"], r["source"]["project_state"]) for r in self.runs()],
                         [("failed", "project_lookup_pending", "not_checked"), ("completed", None, "none")])

    async def test_bus_failure_keeps_the_revision_queued(self):
        self.worker.js.publish, publish = AsyncMock(side_effect=OSError), self.worker.js.publish
        a, b = pair()
        await self.deliver(a)
        (await self.deliver(b)).nak.assert_awaited_once()
        self.assertEqual(self.worker.journal.status()["unsent_revisions"], 1)
        self.worker.js.publish = publish
        (await self.deliver(b)).ack_sync.assert_awaited_once()
        self.assertEqual((len(self.runs()), self.jev.calls), (1, 1))

    async def test_exact_request_is_kept_once_and_privately(self):
        self.jev.value = lambda call: signals.ClassifierError("timeout") if call == 1 else .1
        _, end = await self.turn()
        await self.deliver(end)
        blobs = [json.loads(b) for b, in self.worker.db.execute("SELECT b.body FROM ej_blobs b JOIN ej_attempts a ON a.body_sha=b.sha")]
        self.assertEqual(len(blobs), 2)
        self.assertEqual(blobs[0], blobs[1])
        self.assertEqual(blobs[0]["state"]["conversation"]["prompt"], "private source text")
        self.assertEqual(self.worker.db.execute("SELECT count(*) FROM ej_blobs").fetchone()[0], 2)  # request + definitions

    async def test_a_ledger_from_before_the_journal_is_kept_and_not_invented(self):
        await self.turn("old")
        a, b = pair("open")
        await self.deliver(b)
        for table in ("runs", "revisions", "attempts", "blobs", "meta"):
            self.worker.db.execute(f"DROP TABLE ej_{table}")
        self.worker.db.commit()
        self.worker.db.close()
        self.bus.clear()
        self.open()
        self.assertEqual(self.worker.status()["turns"], {"done": 1, "waiting": 1})
        self.assertEqual(self.worker.journal.status()["cycles"], {})
        await self.deliver(a)
        self.assertEqual([r["status"] for r in self.runs()], ["completed"])

    async def test_answers_stored_before_the_journal_are_adopted(self):
        self.add_buckets(26)
        self.jev.value = lambda call: signals.ClassifierError("timeout") if call == 2 else .9
        _, end = await self.turn()
        for table in ("runs", "revisions", "attempts", "blobs", "meta"):
            self.worker.db.execute(f"DROP TABLE ej_{table}")
        self.worker.db.commit()
        self.worker.db.close()
        self.bus.clear()
        self.open()
        await self.deliver(end)
        run, = self.runs()
        enabled = [r for r in run["results"] if r["disposition"] != "disabled"]
        self.assertEqual((run["status"], run["usage"]["attempts"], len(enabled)), ("completed", 1, 27))
        self.assertEqual({(r["disposition"], r["probability"], r["signal_id"] is None) for r in enabled}, {("matched", .9, False)})


class RepeatedTurnIdTests(JournalCase):
    """One turn id, several prompts or replies: the order of events decides, and doubt stays doubt."""

    def event(self, kind, second, turn="turn", **data):
        event = pair(turn)[0 if kind == "started" else 1]
        event["time"] = f"2026-12-30T10:00:{second:02d}.000Z"
        event["data"].update(data)
        return event

    async def send(self, *events):
        for event in events:
            await self.deliver(event)

    def last(self, end):
        run = self.runs(end["id"])[-1]
        return run["status"], run["reason"]

    async def test_a_reply_without_a_prompt_does_not_disturb_the_first_one(self):
        start, first, second, third = (self.event(k, i) for i, k in enumerate(("started", "completed", "completed", "completed")))
        await self.send(start, first, second, third)
        self.assertEqual([self.last(e) for e in (first, second, third)],
                         [("completed", None), ("excluded", "unprompted_reply"), ("excluded", "unprompted_reply")])
        self.assertEqual((self.jev.calls, len(self.runs(first["id"]))), (1, 1))

    async def test_a_number_used_twice_makes_two_turns(self):
        a, b, c, d = (self.event(k, i) for i, k in enumerate(("started", "completed", "started", "completed")))
        await self.send(a, b, c, d)
        self.assertEqual([self.last(b), self.last(d), self.jev.calls], [("completed", None), ("completed", None), 2])
        self.assertEqual(self.runs(d["id"])[-1]["source"]["event_ids"], [c["id"], d["id"]])

    async def test_a_prompt_that_arrives_late_opens_its_reply_again(self):
        a, b, c, d = (self.event(k, i) for i, k in enumerate(("started", "completed", "started", "completed")))
        await self.send(a, b, d)
        self.assertEqual(self.last(d), ("excluded", "unprompted_reply"))
        await self.send(c)
        self.assertEqual(self.last(d), ("completed", None))
        self.assertEqual([r["disposition"] for r in self.runs(d["id"])[-1]["results"] if r["disposition"] != "disabled"], ["no_match"])

    async def test_a_result_on_the_wrong_prompt_is_invalidated_for_good(self):
        a, b, c = (self.event(k, i) for i, k in enumerate(("started", "started", "completed")))
        await self.send(a, c)
        self.assertEqual(self.last(c), ("completed", None))
        await self.send(b, c)
        self.assertEqual((self.last(c), self.jev.calls), (("invalidated", "ambiguous_source"), 1))

    async def test_doubt_is_not_resolved(self):
        doubtful = {
            "another prompt came between": [self.event("started", 1), self.event("completed", 2), self.event("started", 3, "next"), self.event("completed", 4)],
            "same moment": [self.event("started", 1), self.event("completed", 2), self.event("started", 3), self.event("completed", 3)],
            "no prompt seen": [self.event("completed", 1), self.event("completed", 2)],
        }
        for name, events in doubtful.items():
            with self.subTest(name):
                for event in events:
                    event["data"]["thread_id"] = name
                await self.send(*events)
                doubted = events[0] if name == "no prompt seen" else events[-1]
                self.assertEqual(self.last(doubted), ("gap", "ambiguous_source"))

    async def test_the_producer_can_say_that_nobody_asked(self):
        reply = self.event("completed", 1, unprompted=True)
        await self.send(reply)
        self.assertEqual((self.last(reply), self.jev.calls), (("excluded", "unprompted_reply"), 0))
        self.assertEqual(self.runs(reply["id"])[-1]["source"]["project_id"], "infra")

    async def test_a_notification_does_not_hide_the_prompt_it_followed(self):
        note = "<task-notification>done</task-notification>"
        earlier, reply = self.event("started", 1, "t1"), self.event("completed", 2, "t1")
        asked, noise, answer = self.event("started", 3, "t2"), self.event("started", 4, "t3", prompt_text=note), self.event("completed", 5, "t3")
        alone, silent = self.event("started", 6, "t4", prompt_text=note), self.event("completed", 7, "t4")
        await self.send(earlier, reply, asked, noise, answer, alone, silent)
        run = self.runs(answer["id"])[-1]
        self.assertEqual((run["status"], run["source"]["event_ids"]), ("completed", [asked["id"], answer["id"]]))
        self.assertIn("messages_in_between", run["input"]["gaps"])
        self.assertEqual(self.last(silent), ("excluded", "automation_excluded"))
        await self.send({**asked, "producer": "other"})
        self.assertEqual(self.last(answer), ("invalidated", "source_conflict"))

    async def test_a_prompt_that_arrives_after_the_notification_and_reply_counts(self):
        asked, answer = self.event("started", 1, "t2"), self.event("completed", 5, "t3")
        noise = self.event("started", 4, "t3", prompt_text="<task-notification>done</task-notification>")
        await self.send(noise, answer)
        self.assertEqual(self.last(answer), ("excluded", "automation_excluded"))
        await self.send(asked)
        self.assertEqual((self.last(answer), self.runs(answer["id"])[-1]["source"]["event_ids"]), (("completed", None), [asked["id"], answer["id"]]))

    async def test_a_retry_reads_the_prompt_that_is_right_by_then(self):
        a, b, c = (self.event(k, i) for i, k in enumerate(("started", "started", "completed")))
        self.jev.value = RuntimeError("private error")
        await self.send(a, c)
        self.jev.value = .1
        await self.send(b)
        run = self.runs(c["id"])[-1]
        self.assertEqual((run["status"], run["source"]["event_ids"]), ("completed", [b["id"], c["id"]]))

    async def test_doubt_does_not_replace_a_source_conflict(self):
        a, b, c, end = self.event("started", 3), self.event("started", 3), self.event("started", 4), self.event("completed", 5)
        a["data"]["prompt_text"] = "<task-notification>done</task-notification>"
        await self.send(a, end, {**a, "producer": "other"}, b, c, end)
        self.assertEqual((self.last(end)[1], self.jev.calls), ("source_conflict", 0))

    async def test_changed_source_is_never_opened_again(self):
        a, b, c, d = (self.event(k, i) for i, k in enumerate(("started", "completed", "started", "completed")))
        await self.send(a, b, {**b, "producer": "other"}, c, d, b)
        self.assertEqual((self.last(b), self.last(d)), (("invalidated", "source_conflict"), ("completed", None)))

    async def test_recheck_judges_what_the_old_rule_gave_up_on(self):
        a, b, c, d, e = (self.event(k, i) for i, k in enumerate(("started", "completed", "started", "completed", "completed")))
        with patch.object(runtime.Worker, "pairing", lambda w, ident: [
                (json.loads(body), None, "ambiguous_source") for body, in w.db.execute("SELECT body FROM cs_events WHERE kind='end'")]):
            await self.send(a, b, c, d, e)
        self.assertEqual([self.last(x)[1] for x in (b, d, e)], ["ambiguous_source"] * 3)
        cli = lambda: json.loads(subprocess.check_output(  # noqa: E731
            [sys.executable, str(ROOT / "signals.py"), "--buckets", str(self.buckets), "--state", str(self.root / "state.db"), "recheck"]))
        self.assertEqual(cli(), {"queued": 1, "waiting": 1})
        self.jev.value = RuntimeError("private error")
        with self.assertRaises(runtime.Retryable):
            await self.worker.recheck()
        self.jev.value = .1
        await self.worker.recheck()
        await self.worker.drain_outbox()
        self.assertEqual([self.last(x) for x in (b, d, e)], [("completed", None)] * 2 + [("excluded", "unprompted_reply")])
        self.assertEqual(self.runs(b["id"])[0]["status"], "gap")  # the first verdict stays on record
        said = len(self.runs())
        cli()
        await self.worker.recheck()
        await self.worker.drain_outbox()
        self.assertEqual(len(self.runs()), said)  # asking again says nothing new


if __name__ == "__main__":
    unittest.main()
