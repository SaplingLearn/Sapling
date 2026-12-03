"""backend/routes/quiz_v2.py — the /api/quiz/v2 HTTP surface (spec §7).

Thin handlers only, like ``routes/quiz.py``: each one is a wrapper over the
same-named function in ``services/quiz_v2/``, which holds the body. The route
owns the FastAPI signature, the status codes and the docstring OpenAPI
publishes, and nothing else.

Everything here is behind the per-user ``quiz_v2`` flag: the router is mounted
with ``require_flag("quiz_v2")``, so with the flag off every path answers 404
and the surface does not exist for that student. It is also under the
``hide_quiz`` nav gate, as /api/quiz is (``NAV_FEATURE_API``).

Errors come out in the #540 envelope with the spec §7 ``retryable`` field:
these paths start with /api/quiz/, so ``services/quiz/errors.py::is_quiz_path``
already matches them and main.py's handlers already wrap them.
"""

from fastapi import APIRouter

from services.quiz_v2.catalog import config_payload

router = APIRouter()


@router.get("/config")
async def get_config() -> dict:
    """The question types, presets and lengths the Setup screen is built from.

    Static for a given deploy and the same for every student, so it carries no
    user data and takes no parameters: the client fetches it once and draws the
    whole type picker from it (spec §7, §10.3).
    """
    return config_payload()
