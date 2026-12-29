# Conversation signals — implementation in progress

This directory is an **offline foundation**, not a deployed worker. Do not install it as a service or rely on it for detection. The intended scope is source-bound, independently classified conversation buckets; Pushback is a candidate signal, not an accepted assessment or operator score. It does not replace Bloodbank's turn-enricher, which publishes Jev/Clairic annotations for a different purpose.

`python3 33god-platform/conversation-signals/signals.py list` displays strict TOML bucket definitions and canonical fingerprints; replace a complete registry snapshot only after `validate` succeeds. Pushback is enabled in the shipped data, while dependency and important-fact examples are disabled. The local primitives check exact source identity, reject missing or truncated text, produce deterministic candidate IDs, validate independent Jev probabilities, and record source conflicts in a restricted SQLite file. The provided API alone does not classify or emit any event.

Run tests: `python3 -m unittest discover -s 33god-platform/conversation-signals/tests -v`.

## Not yet implemented

JetStream consumer and cursor validation, exact source pairing and prior context, Candystore attribution and reads, exclusion and coverage policies, secret-reference resolution, persistent inference cache/retry/outbox and publisher, reload/add/copy commands, candidate and review views, component registration, packaging, and live deployment/readback are all outstanding. The current source matching logic must be tested against actual carrier events before use. The signal ID namespace and payload contract must be checked against the Bloodbank owner. Do not send source text to any public report. This is not evidence of harness coverage.
