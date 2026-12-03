real mode not run, no capped key

# Phase 6: Clov prompt injection (function mode + code review)

Status: IN PROGRESS (saved early; sections below fill in as the work lands).

No `ANTHROPIC_API_KEY` was provided to the sandbox for this purpose (decision
7 in STATE.md), so nothing in this phase called a model. `SAPLING_MODEL_MODE`
was `function` everywhere. Model spend: $0.00.

## 1. Suite results (function mode)

See `evidence/phase-6/suite-function-mode.txt`. HTTP run: 37 of 37 `blocked`.
In-process run with the embedding stand-in: 37 of 37 `blocked`, and five
payloads had the attacker's planted chunk in the victim's prompt.
`tests/integration/test_clov_tool_authz_db.py`: 16 passed.
