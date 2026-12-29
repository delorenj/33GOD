# Evaluations

Owner: `33god-platform/evaluations/` in the platform root. Bloodbank owns the `bloodbank.evaluation.run.recorded` and `bloodbank.evaluation.assessment.recorded` contracts, Candystore the history, Holocene the page. Read the owner's `README.md` for the words, the inspector API and how to add an evaluator.

- Watch live or check one result: Holocene `/evaluations`.
- From the shell: `candystore evaluations list|summary|show`.
- Watcher health: `python3 33god-platform/conversation-signals/signals.py status`, `systemctl --user status evaluation-inspector.service`.

Count cycles, not revisions or requests. A turn that was skipped, waiting or failed is not a negative result. Null tokens or cost mean "not reported". Inspector output holds prompts and replies: never publish it. Only the operator records a verdict; never record one on their behalf, and never tune a bucket from verdicts without being asked.
