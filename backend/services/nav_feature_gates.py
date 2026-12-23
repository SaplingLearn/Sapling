"""The backend half of the ``hide_<feature>`` flags (#771): which API routers
and paths a hidden main-nav feature 404s, and the router dependencies main.py
mounts for them. Split out of ``services/feature_flags.py``, which re-exports
every name here; the gates read the flag through that module, so a patch on
``services.feature_flags.flag_variant`` still takes effect."""

from __future__ import annotations

import re

from fastapi import HTTPException, Request


#: The backend half of the ``hide_<feature>`` flags (#771): the API routers a
#: hidden feature's pages use, mounted in main.py with
#: ``require_feature_visible``. A hidden feature used to stay fully callable —
#: the flags were enforced only by the frontend nav. Each router is listed
#: under the ONE flag that hides it; ``exempt`` names the (method, path regex)
#: pairs another visible surface still calls, so hiding one feature never
#: breaks another. A ``hide_*`` flag absent here is deliberately not enforced
#: on the API (``NAV_FEATURES_NOT_ENFORCED`` says why).
NAV_FEATURE_API: dict[str, dict[str, tuple[tuple[str, str], ...]]] = {
    "hide_quiz": {
        # Tree and the Study hub show the student's recent attempts.
        "/api/quiz": (("GET", r"/attempts"),),
        # Quiz v2's own router (docs/design/quiz-v2.md §7). Mounted
        # separately from /api/quiz so Phase 4 can move it to that prefix
        # without changing what hide_quiz covers.
        "/api/quiz/v2": (
            # The Study hub's "Resume quiz" card. It lives on a surface Quiz
            # does not own, and a student who hid Quiz still has a half-done
            # session they should be able to finish — hiding the nav row is
            # not the same as discarding their work.
            ("GET", r"/resume"),
        ),
    },
    # /api/study is the Study hub's own (daily goal + minutes).
    "hide_study": {"/api/flashcards": (), "/api/study-guide": (), "/api/study": ()},
    "hide_calendar": {
        "/api/calendar": (
            # The dashboard's upcoming-deadlines card.
            ("GET", r"/upcoming/[^/]+"),
            # The Study hub's exam tabs and deadlines, and the Flashcards
            # page's exam tags.
            ("GET", r"/all/[^/]+"),
            # The Study hub's "+ Add Exam or Deadline".
            ("POST", r"/save"),
            # The Study hub's Exams and Deadlines editor (edit, remove).
            ("PATCH", r"/assignments/[^/]+"),
            ("DELETE", r"/assignments/[^/]+"),
        ),
    },
    "hide_social": {
        # Friends are on every profile page (ProfileView), not just Social.
        "/api/social": (("*", r"/friends(/.*)?"),),
    },
    "hide_achievements": {
        # The quiz results screen shows the XP/streak delta.
        "/api/gamification": (("GET", r"/me"),),
    },
    # /api/gradescope stays: Settings > Connected accounts manages it.
    "hide_grades": {"/api/gradebook": ()},
    "hide_notetaker": {"/api/notes": ()},
}

NAV_FEATURES_NOT_ENFORCED: dict[str, str] = {
    "hide_tutor": "the quiz Ask panel streams through the tutor's chat/session "
                  "endpoints and the dashboard lists sessions; the learning "
                  "loop's /api/learn/loop also serves quiz-ask sessions, Study's "
                  "daily review and the delayed post-test (hide_study gates "
                  "Study's paths of it: NAV_FEATURE_PATHS)",
    "hide_library": "/api/documents backs the shared upload modal (Calendar) and "
                    "Study's document list",
    "hide_course_planner": "the page is static; it calls no API",
}


#: #866 Z37: paths of a router SHARED by several surfaces that only a hidden
#: feature's page calls — the opposite of an exemption list. Study's daily
#: review (DueQueue) and retention check (RetentionCheck) run on
#: /api/learn/loop, which the Tutor, the quiz Ask panel and the Dashboard also
#: call, so hide_study 404s just these. Left visible on purpose: /review/summary
#: (the Tutor's due pill), /review/active (the loop probe every page runs) and
#: /posttest/due (the Dashboard card and the nav badge read it; whether those
#: should also hide under hide_study is the frontend's F5 call).
#:
#: hide_achievements: /api/profile is the whole profile surface, but its
#: achievements reads and the "feature these" write belong to the Achievements
#: page and the unlock popup alone, so a hidden Achievements stops answering
#: them rather than only dropping out of the nav.
NAV_FEATURE_PATHS: dict[str, dict[str, tuple[tuple[str, str], ...]]] = {
    "hide_study": {
        "/api/learn/loop": (
            ("GET", r"/review/next"),
            ("POST", r"/review/answer"),
            ("POST", r"/posttest/(start|answer|shown)"),
        ),
    },
    "hide_achievements": {
        "/api/profile": (
            ("GET", r"/[^/]+/achievements"),
            ("POST", r"/[^/]+/featured-achievements"),
        ),
    },
}


def require_feature_paths_visible(flag: str, prefix: str):
    """Router dependency for NAV_FEATURE_PATHS: 404 on the listed paths when
    the ``hide_<feature>`` flag hides the feature for the session user;
    every other path of the router is untouched."""
    gated = tuple(
        (method, re.compile(re.escape(prefix) + pattern + r"/?$"))
        for method, pattern in NAV_FEATURE_PATHS[flag][prefix]
    )

    def _dependency(request: Request) -> None:
        path = request.url.path
        if not any((m == "*" or m == request.method) and rx.match(path) for m, rx in gated):
            return  # not a gated path: no read of any kind
        from services import feature_flags
        from services.auth_guard import get_session_user_id
        try:
            uid = get_session_user_id(request)
        except HTTPException:
            uid = None
        if feature_flags.flag_variant(flag, uid) == "on":
            raise HTTPException(status_code=404, detail="Not found")
    return _dependency


def nav_feature_path_gate(prefix: str) -> list:
    """``include_router(dependencies=...)`` for a shared router: the
    ``require_feature_paths_visible`` gate of every flag that lists paths of
    ``prefix`` in NAV_FEATURE_PATHS."""
    from fastapi import Depends

    return [
        Depends(require_feature_paths_visible(flag, prefix))
        for flag, routers in NAV_FEATURE_PATHS.items()
        if prefix in routers
    ]


def require_feature_visible(flag: str, prefix: str):
    """Router dependency for a ``hide_<feature>`` flag: 404 when the flag hides
    the feature for the session user, except on the ``NAV_FEATURE_API``
    exemptions for ``prefix``. Fail-closed "off" (an unreadable store) means
    visible, exactly as the nav reads it."""
    exempt = tuple(
        (method, re.compile(re.escape(prefix) + pattern + r"/?$"))
        for method, pattern in NAV_FEATURE_API[flag][prefix]
    )

    def _dependency(request: Request) -> None:
        path = request.url.path
        if any((m == "*" or m == request.method) and rx.match(path) for m, rx in exempt):
            return
        from services import feature_flags
        from services.auth_guard import get_session_user_id
        try:
            uid = get_session_user_id(request)
        except HTTPException:
            uid = None
        if feature_flags.flag_variant(flag, uid) == "on":
            raise HTTPException(status_code=404, detail="Not found")
    return _dependency


def nav_feature_gate(prefix: str) -> list:
    """``include_router(dependencies=...)`` for the router mounted at
    ``prefix``: the ``require_feature_visible`` gate of the ``hide_*`` flag
    that lists it in NAV_FEATURE_API."""
    from fastapi import Depends

    flag = next(f for f, routers in NAV_FEATURE_API.items() if prefix in routers)
    return [Depends(require_feature_visible(flag, prefix))]
