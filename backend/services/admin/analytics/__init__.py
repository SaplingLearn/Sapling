"""
backend/services/admin/analytics/ — the admin analytics domain (#118).

``routes/admin_analytics.py`` keeps the endpoints (auth, query params, the
per-endpoint rollups); the shared pieces live here:

- ``models``: the response models.
- ``scan``: range resolution and the capped, paged range scan.
- ``series``: day bucketing for ``?bucket=day``.
- ``db_scope``: grouping for the RLS refusal report (``/db-scope``; was
  ``services/admin_db_scope.py``).
- ``tutor_grounding``: tutor turns with and without course material, per
  course (``/tutor-grounding``, #636), with its response models.
- ``learning_loop`` / ``learning_models``: the learning loop's KPIs behind
  ``/learning-loop`` (PKG-14, spec §10; spec §13 A149) and their response
  models. Imported by the route only, not here (the report reads the
  agents' slot configuration).
"""
from __future__ import annotations

from services.admin.analytics import db_scope, models, scan, series  # noqa: F401

__all__ = ["db_scope", "models", "scan", "series"]
