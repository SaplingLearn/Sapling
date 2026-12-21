"""The local dev app's feature-flag baseline: the trimmed sidebar.

    python -m db.seed_local_dev_flags      (from backend/; local-up.sh and
                                            local-db-reset.sh run it)

Sets GLOBAL defaults on the developer's own stack (:3000/:5000), so every
local account sees the same app:

``HIDDEN_NAV`` are the main-nav destinations the local sidebar leaves out, so
it shows Dashboard, Tutor, Study, Library, Calendar and Notetaker only. A key
this checkout's ``REGISTRY`` does not declare is skipped. E2E never runs
this: its journeys configure the flags they need from the all-off baseline
(``seed_local_rich.seed_feature_flags``). Local only; refuses anything else.
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402,F401  (loads backend/.env)
from db import seed_helpers as h  # noqa: E402
from db.connection import table  # noqa: E402
from services.feature_flags import REGISTRY  # noqa: E402

HIDDEN_NAV: tuple[str, ...] = (
    "hide_social", "hide_achievements", "hide_grades", "hide_course_planner",
)


def seed_dev_flags() -> list[str]:
    """Upsert ``default_variant='on'`` for every declared key; return them."""
    keys = [k for k in HIDDEN_NAV if k in REGISTRY]
    for key in keys:
        table("feature_flags").upsert(
            {"key": key, "default_variant": "on"}, on_conflict="key",
        )
    return keys


def main() -> None:
    if not h.is_local_backend():
        sys.exit("REFUSING: dev flags are for the local stack only "
                 "(APP_ENV=local and a loopback SUPABASE_URL).")
    keys = seed_dev_flags()
    skipped = [k for k in HIDDEN_NAV if k not in keys]
    print(f"  dev flags on: {', '.join(keys)}")
    if skipped:
        print(f"  (not in this checkout's registry, skipped: {', '.join(skipped)})")


if __name__ == "__main__":
    main()
