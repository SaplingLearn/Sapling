"""The public profile projection (#118, moved from ``routes/profile.py``):
what ``GET /api/profile/{user_id}`` reveals to a given viewer."""
from typing import Optional

from db.connection import table
from services.academics import school_peer_user_ids
from services.profile.achievements import _get_featured_achievements
from services.profile.cosmetics import _get_equipped_cosmetics, _strip_role_cosmetics
from services.profile.users import (
    _get_user_roles,
    _get_user_stats,
    _public_user_or_404,
    _read_settings,
)


#: School-bearing enrollments read; the first one with a school answers.
_SCHOOL_SCAN_LIMIT = 5


#: `detail.code` of the 422 a settings PATCH answers when a student with no
#: listed school asks for "school" profile visibility (nobody would see it).
NO_LISTED_SCHOOL = "no_listed_school"


def listed_school(user_id: str) -> str | None:
    """The school id of one of the student's school-bearing (catalog)
    enrollments (enrollments.offering_id → course_offerings.course_id →
    courses.school_id), or None. Filtered to school-bearing courses BEFORE
    the limit (inner embeds), so typed courses can never crowd a catalog
    enrollment out of the page. A typed school name is not a listed school:
    nobody shares it, so "school" visibility would show the profile to no one."""
    enrollments = table("enrollments").select(
        "course_offerings!inner(courses!inner(school_id))",
        filters={"user_id": f"eq.{user_id}",
                 "course_offerings.courses.school_id": "not.is.null"},
        limit=_SCHOOL_SCAN_LIMIT,
    ) or []
    for row in enrollments:
        offering = row.get("course_offerings") or {}
        course = (offering.get("courses") or {}) if isinstance(offering, dict) else {}
        if isinstance(course, dict) and course.get("school_id"):
            return course["school_id"]
    return None


def public_profile(user_id: str, viewer_id: Optional[str]) -> dict:
    """``user_id``'s profile as ``viewer_id`` (None = anonymous) may see it.
    Raises :class:`UserNotFound` for a missing or deleted account.

    Read-only, including for the owner (#678 item 2): this projection used to
    CREATE the target's missing `user_profiles`/`user_settings` rows before it
    looked at the viewer at all, so any viewer — anonymous included — could
    drive two writes per account id. Both rows read as their defaults when
    absent (`_read_profile` / `_read_settings`), which is what the created
    rows held. One key reads differently for an account with no profile row
    yet — `name` is "" where the freshly created row made it null — and "" is
    already this projection's no-name value (the private stub below sets it);
    every other key defaulted to exactly what the empty row gave. The owner's
    own rows are created by the paths that write them: onboarding,
    GET /settings, the PATCHes.
    """
    user = _public_user_or_404(user_id)
    settings = _read_settings(user_id)
    # Roles say who is staff/admin (#115): signed-in viewers only, the same
    # audience as GET /{user_id}/roles. The app renders profiles only behind
    # sign-in (frontend middleware), so anonymous gets [] — and skips the read.
    roles = _get_user_roles(user_id) if viewer_id is not None else []
    equipped = _get_equipped_cosmetics(settings)
    if viewer_id is None:
        # ...nor through the cosmetics: the featured role IS a role, and a
        # role-granted cosmetic (role_cosmetics, e.g. a staff title) names it.
        equipped = _strip_role_cosmetics(equipped)

    is_owner = viewer_id is not None and viewer_id == user_id

    # Effective visibility. The owner always sees everything. 'school' (0031)
    # reveals the extended profile only to viewers sharing a school with the
    # owner — resolved through services/academics.py, the same boundary the
    # #342 school directory uses — and otherwise behaves as 'private'.
    # Fail-closed: anonymous viewer / no shared school → private.
    visibility = settings.get("profile_visibility") or "public"
    if not is_owner and visibility == "school":
        same_school = (
            viewer_id is not None and viewer_id in school_peer_user_ids(user_id)
        )
        visibility = "public" if same_school else "private"

    profile = {
        "id": user["id"],
        "username": user.get("username"),
        "avatar_url": user.get("avatar_url"),
        "created_at": user.get("created_at"),
        "roles": roles,
        "equipped_cosmetics": equipped,
    }

    if not is_owner and visibility == "private":
        # Minimal stub: identity-adjacent decoration only. name/year/majors/
        # minors/school are personal data and stay hidden alongside
        # bio/location/website/featured/stats (#134). Keys are kept (nulled)
        # so the frontend's response shape is unchanged.
        profile.update({
            "name": "",
            "year": None,
            "majors": [],
            "minors": [],
            "school": None,
            "bio": None,
            "location": None,
            "website": None,
            "featured_achievements": [],
            "stats": {},
        })
        return profile

    # School: the school of a catalog enrollment; a course the student typed
    # is schoolless. With none, the school the student typed, if any.
    school = catalog_school = listed_school(user_id)
    if school is None:
        school = (user.get("school_name") or "").strip() or None

    profile.update({
        "name": user.get("name", ""),
        "year": user.get("year"),
        "majors": user.get("majors") or [],
        "minors": user.get("minors") or [],
        "school": school,
        "bio": user.get("bio"),
        "location": user.get("location"),
        "website": user.get("website"),
        "featured_achievements": _get_featured_achievements(user_id),
        "stats": _get_user_stats(user_id),
    })
    if is_owner:
        # The owner's own typed school, as Settings edits it (None = none).
        profile["school_name"] = (user.get("school_name") or "").strip() or None
        # Whether the student is enrolled at a catalog school: what "school"
        # profile visibility needs (the settings PATCH refuses it otherwise).
        profile["school_listed"] = catalog_school is not None
    return profile
