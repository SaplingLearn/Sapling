"""Logs, traces and product analytics, and what keeps student content out of them.

* ``access_log``: the request log line (path templated, no query string).
* ``log_privacy``: redaction for log records and tracebacks.
* ``logfire_scrubber``: the Logfire scrubbing rules.
* ``ai_trace_privacy``: the content-free tracer provider for agent spans.
* ``ops_logging``: the accounting log bridge into Logfire.
* ``otel_fastapi_compat``: the OpenTelemetry/FastAPI compatibility patch.
* ``posthog_client``: the PostHog seam (ADR 0028).

Import the module you need; this package re-exports nothing.
"""
