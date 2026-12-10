"""One raw class from a registrar feed -> one normalized section record. Pure.

The record is what the scrape file stores and what ``plan.build_plan`` reads:

    course_code      "CAS CS 111"   the catalog's code (``courses.course_code``)
    subject          "CASCS"        the feed's raw subject, kept so a code that
    catalog_nbr      "111"          matched nothing can be re-derived and reported
    title            "Introduction to Computer Science 1"
    credits          4 | None       whole units only; 0 for a zero-unit lab
    section          "A1"
    component        "LEC" | "LAB" | "DIS" | ...
    instructor_name  "A Person, B Person" | None   (None for none/Staff/TBA)
    meeting_times    "MWF 12:20 pm-1:10 pm; W 6:30 pm-7:45 pm" | None
    location         "CAS 522" | None              (None when TBA)
    source_ref       "2271:4360"    the feed's own key: term code + class number
    status           "A"            the feed's class status

Plus ``acad_group`` ("CAS"), carried for reporting only.

**Course codes.** The feed names a course by a fused subject ("CASCS") and a
catalog number ("111"); our catalog writes "CAS CS 111". Where the college
prefix ends is not written anywhere in the feed, so it is not guessed when it
can be known: ``course_code_for`` tries every split point against the catalog's
own codes and takes the one that is a real course, then the one whose
"PREFIX DEPT" pair the catalog uses for any course, and only then falls back to
the feed's own college (``acad_group``) or a three-letter prefix.
"""
from __future__ import annotations

import re
from collections.abc import Iterable

#: Feed class statuses that are a class students can take. PeopleSoft also
#: has X (cancelled), S (stop further enrolment) and T (tentative); only an
#: active class becomes an offering.
ACTIVE_STATUSES = frozenset({"A"})

#: Registrar placeholders for "nobody / nowhere assigned yet".
_PLACEHOLDERS = frozenset({"", "staff", "tba", "tbd", "to be announced", "arr", "arranged"})

_DAY_LABELS = (
    ("Mo", "M"),
    ("Tu", "Tu"),
    ("We", "W"),
    ("Th", "Th"),
    ("Fr", "F"),
    ("Sa", "Sa"),
    ("Su", "Su"),
)
_DAY_ORDER = {code: i for i, (code, _) in enumerate(_DAY_LABELS)}
_DAY_TOKEN_RE = re.compile(r"Mo|Tu|We|Th|Fr|Sa|Su")
_TIME_RE = re.compile(r"^(\d{1,2})[.:](\d{2})")

#: "CAS CS 111", "CAS AA 307E", "MET CS 521", "SPH PH 700S": college, department,
#: then a number that may carry letters. Anything else is reported as malformed.
_CODE_RE = re.compile(r"^[A-Z]{2,4} [A-Z]{1,4} [A-Z]{0,2}\d{2,4}[A-Z0-9]{0,3}$")

_FALLBACK_PREFIX_LEN = 3


def is_well_formed_code(code: str) -> bool:
    """True when ``code`` has the catalog's "COLLEGE DEPT NUMBER" shape."""
    return bool(_CODE_RE.match(code or ""))


def _clean(value: object) -> str:
    return " ".join(str(value if value is not None else "").split())


def _is_placeholder(value: str) -> bool:
    """Empty, Staff/TBA, or no letter or digit at all (the BU search writes an
    unassigned instructor as "-")."""
    text = value.strip().lower()
    return text in _PLACEHOLDERS or not any(ch.isalnum() for ch in text)


def known_pairs(known_codes: Iterable[str]) -> set[tuple[str, str]]:
    """Every ("COLLEGE", "DEPT") pair the catalog's codes use."""
    pairs: set[tuple[str, str]] = set()
    for code in known_codes:
        parts = (code or "").split()
        if len(parts) == 3:
            pairs.add((parts[0], parts[1]))
    return pairs


def course_code_for(
    subject: str,
    catalog_nbr: str,
    known_codes: Iterable[str] | None = None,
    *,
    acad_group: str | None = None,
    pairs: set[tuple[str, str]] | None = None,
) -> str:
    """The catalog code for a feed (subject, catalog number).

    Order, most to least certain: a split that makes a code the catalog has;
    the same with the feed's college in place of the subject's prefix (BU files
    graduate courses under the undergraduate subject: subject "CASAA" with
    college "GRS" is the catalog's "GRS AA 688"); a split whose (college,
    department) pair the catalog uses; the feed's own college when the subject
    starts with it; a three-letter college prefix.
    """
    subject = _clean(subject).upper().replace(" ", "")
    number = _clean(catalog_nbr).upper().replace(" ", "")
    known = known_codes if isinstance(known_codes, (set, frozenset)) else set(known_codes or ())
    group = _clean(acad_group).upper()
    if known:
        for i in range(1, len(subject)):
            code = f"{subject[:i]} {subject[i:]} {number}"
            if code in known:
                return code
        if group:
            for i in range(1, len(subject)):
                code = f"{group} {subject[i:]} {number}"
                if code in known:
                    return code
        if pairs is None:
            pairs = known_pairs(known)
        for i in range(1, len(subject)):
            if (subject[:i], subject[i:]) in pairs:
                return f"{subject[:i]} {subject[i:]} {number}"
    if group and subject.startswith(group) and len(subject) > len(group):
        return f"{group} {subject[len(group):]} {number}"
    prefix, dept = subject[:_FALLBACK_PREFIX_LEN], subject[_FALLBACK_PREFIX_LEN:]
    return " ".join(p for p in (prefix, dept, number) if p)


def _credits(units: object) -> int | None:
    """Whole units as an int; a range ("1-4"), a fraction or junk is None.

    ``courses.credits`` is an INTEGER and GPA is credit-weighted, so a half
    unit is stored as unknown rather than rounded either way.
    """
    text = _clean(units)
    if not text:
        return None
    try:
        value = float(text)
    except ValueError:
        return None
    return int(value) if value == int(value) and 0 <= value < 100 else None


def _format_time(raw: object) -> str | None:
    """"12.20.00.000000" -> "12:20 pm"; anything unreadable -> None."""
    m = _TIME_RE.match(_clean(raw))
    if not m:
        return None
    hour, minute = int(m.group(1)), int(m.group(2))
    if hour > 23 or minute > 59:
        return None
    suffix = "am" if hour < 12 else "pm"
    return f"{hour % 12 or 12}:{minute:02d} {suffix}"


def _format_days(raw: object) -> tuple[str, int] | None:
    """"MoWeFr" -> ("MWF", 0): the label and the first day's position."""
    tokens = _DAY_TOKEN_RE.findall(_clean(raw))
    if not tokens:
        return None
    ordered = sorted(dict.fromkeys(tokens), key=_DAY_ORDER.__getitem__)
    labels = dict(_DAY_LABELS)
    return "".join(labels[t] for t in ordered), _DAY_ORDER[ordered[0]]


def merge_meetings(meetings: Iterable[dict] | None) -> str | None:
    """Every distinct meeting pattern of a section as one string, or None.

    A section is often more than one pattern (a MWF lecture plus an evening
    exam block). They are ordered by first day then start time, not by the
    feed's order, so a feed that reshuffles them does not read as a change.
    A pattern with no days, no readable times, or a zero-length slot (the
    registrar's padding for "arranged") is not a meeting time.
    """
    found: dict[str, tuple[int, str]] = {}
    for m in meetings or ():
        days = _format_days(m.get("days"))
        start_raw, end_raw = _clean(m.get("start_time")), _clean(m.get("end_time"))
        start, end = _format_time(start_raw), _format_time(end_raw)
        if not days or not start or not end or start_raw == end_raw:
            continue
        label = f"{days[0]} {start}-{end}"
        found.setdefault(label, (days[1], start_raw.zfill(15)))
    if not found:
        return None
    return "; ".join(sorted(found, key=found.__getitem__))


def merge_locations(meetings: Iterable[dict] | None) -> str | None:
    """Distinct rooms across a section's meetings; None when all are TBA."""
    rooms: list[str] = []
    for m in meetings or ():
        room = _clean(m.get("facility_descr"))
        if not _is_placeholder(room) and room not in rooms:
            rooms.append(room)
    return "; ".join(rooms) or None


def merge_instructors(raw: dict) -> str | None:
    """Distinct instructor names, comma-joined; None for none/Staff/TBA.

    Reads the class's own instructor list, then (only if that names nobody)
    the instructor each meeting carries.
    """
    names: list[str] = []
    for person in raw.get("instructors") or ():
        name = _clean(person.get("name") if isinstance(person, dict) else person)
        if not _is_placeholder(name) and name not in names:
            names.append(name)
    if not names:
        for m in raw.get("meetings") or ():
            name = _clean(m.get("instructor"))
            if not _is_placeholder(name) and name not in names:
                names.append(name)
    return ", ".join(names) or None


def normalize_class(
    raw: dict,
    known_codes: Iterable[str] | None = None,
    *,
    pairs: set[tuple[str, str]] | None = None,
) -> dict | None:
    """One raw feed class -> a normalized section, or None for one to skip.

    Skipped: a class that is not active (cancelled, tentative, closed to
    enrolment by the registrar) and a class with no class number or section,
    which could not be told apart from another on a later run.
    """
    status = _clean(raw.get("class_stat")).upper()
    if status not in ACTIVE_STATUSES:
        return None
    section = _clean(raw.get("class_section")).upper()
    class_nbr, strm = _clean(raw.get("class_nbr")), _clean(raw.get("strm"))
    subject = _clean(raw.get("subject")).upper().replace(" ", "")
    catalog_nbr = _clean(raw.get("catalog_nbr")).upper()
    if not (section and class_nbr and strm and subject and catalog_nbr):
        return None
    acad_group = _clean(raw.get("acad_group")).upper() or None
    return {
        "course_code": course_code_for(
            subject, catalog_nbr, known_codes, acad_group=acad_group, pairs=pairs
        ),
        "subject": subject,
        "catalog_nbr": catalog_nbr,
        "title": _clean(raw.get("descr")) or None,
        "credits": _credits(raw.get("units")),
        "section": section,
        "component": _clean(raw.get("component")).upper() or None,
        "instructor_name": merge_instructors(raw),
        "meeting_times": merge_meetings(raw.get("meetings")),
        "location": merge_locations(raw.get("meetings")),
        "source_ref": f"{strm}:{class_nbr}",
        "status": status,
        "acad_group": acad_group,
    }


def recode_sections(sections: Iterable[dict], known_codes: Iterable[str]) -> list[dict]:
    """Re-derive every section's ``course_code`` against the catalog's codes.

    The scrape runs without a database, so its codes come from the fallback
    split. The importer knows the catalog and calls this before planning; a
    section whose subject matches nothing keeps its fallback code and is
    reported as unmatched.
    """
    known = set(known_codes)
    pairs = known_pairs(known)
    out: list[dict] = []
    for s in sections:
        code = course_code_for(
            s.get("subject") or "",
            s.get("catalog_nbr") or "",
            known,
            acad_group=s.get("acad_group"),
            pairs=pairs,
        ) if s.get("subject") and s.get("catalog_nbr") else s.get("course_code")
        out.append({**s, "course_code": code})
    return out
