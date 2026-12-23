"""services/offerings_sync + scripts/sync_offerings.py: the per-school, per-term
course-offerings sync. Hermetic: the registrar is an httpx.MockTransport and the
database is never reached."""
import importlib
import json
import sys

import httpx
import pytest

from services.offerings_sync import (
    SOURCES,
    SourceRefusedError,
    TermNotPublishedError,
    UnknownSchoolError,
    apply_plan_to_rows,
    build_plan,
    course_code_for,
    get_source,
    is_well_formed_code,
    normalize_class,
    recode_sections,
    term_from_id,
)
from services.offerings_sync.bu import API_BASE, SESSION_URL, USER_AGENT, BuClassSearch
from services.offerings_sync.normalize import merge_meetings

TERM = "spring-2027"
SOURCE = "bu-class-search"
NOW = "2026-12-03T10:00:00+00:00"


def _meeting(days, start, end, room="TBA", instructor="David Sullivan"):
    return {
        "days": days,
        "start_time": start,
        "end_time": end,
        "facility_id": room,
        "facility_descr": room,
        "instructor": instructor,
    }


def _raw(**over):
    """One class as the BU class search returns it (cut down to what is read)."""
    raw = {
        "crse_id": "102500",
        "strm": "2271",
        "class_section": "A1",
        "class_stat": "A",
        "class_nbr": 4360,
        "component": "LEC",
        "subject": "CASCS",
        "catalog_nbr": "111",
        "acad_group": "CAS",
        "descr": "Introduction to Computer Science 1",
        "units": "4",
        "instructors": [{"name": "David Sullivan", "email": ""}],
        "meetings": [
            _meeting("We", "18.30.00.000000", "19.45.00.000000"),
            _meeting("MoWeFr", "12.20.00.000000", "13.10.00.000000"),
        ],
    }
    raw.update(over)
    return raw


# -- normalize ----------------------------------------------------------------


def test_normalize_maps_a_class_to_a_section_record():
    assert normalize_class(_raw()) == {
        "course_code": "CAS CS 111",
        "subject": "CASCS",
        "catalog_nbr": "111",
        "title": "Introduction to Computer Science 1",
        "credits": 4,
        "section": "A1",
        "component": "LEC",
        "instructor_name": "David Sullivan",
        "meeting_times": "MWF 12:20 pm-1:10 pm; W 6:30 pm-7:45 pm",
        "location": None,
        "source_ref": "2271:4360",
        "status": "A",
        "acad_group": "CAS",
    }


def test_meetings_merge_distinct_patterns_in_day_then_time_order():
    meetings = [
        _meeting("TuTh", "15.30.00.000000", "16.45.00.000000"),
        _meeting("MoWeFr", "09.05.00.000000", "09.55.00.000000"),
        _meeting("MoWeFr", "09.05.00.000000", "09.55.00.000000"),  # repeated
        _meeting("Mo", "08.00.00.000000", "08.50.00.000000"),
        _meeting("Sa", "00.00.00.000000", "12.00.00.000000"),
    ]
    assert merge_meetings(meetings) == (
        "M 8:00 am-8:50 am; MWF 9:05 am-9:55 am; TuTh 3:30 pm-4:45 pm; Sa 12:00 am-12:00 pm"
    )
    # The feed's order is not a change.
    assert merge_meetings(list(reversed(meetings))) == merge_meetings(meetings)


@pytest.mark.parametrize(
    "meetings",
    [
        [],
        None,
        [_meeting("", "12.20.00.000000", "13.10.00.000000")],          # no days
        [_meeting("MoWe", "", "")],                                     # no times
        [_meeting("Mo", "00.00.00.000000", "00.00.00.000000")],        # padded "arranged"
        [_meeting("TBA", "TBA", "TBA")],
    ],
)
def test_no_readable_meeting_is_none(meetings):
    assert merge_meetings(meetings) is None


@pytest.mark.parametrize("name", ["", "Staff", "STAFF", "TBA", " tba ", "To Be Announced", "-", "--"])
def test_placeholder_instructor_is_none(name):
    raw = _raw(instructors=[{"name": name, "email": ""}],
               meetings=[_meeting("Mo", "09.05.00.000000", "09.55.00.000000", instructor=name)])
    assert normalize_class(raw)["instructor_name"] is None


def test_instructors_are_distinct_and_comma_joined():
    raw = _raw(instructors=[
        {"name": "Ada Lovelace", "email": ""},
        {"name": "Staff", "email": ""},
        {"name": "-", "email": ""},
        {"name": "Alan  Turing", "email": ""},
        {"name": "Ada Lovelace", "email": ""},
    ])
    assert normalize_class(raw)["instructor_name"] == "Ada Lovelace, Alan Turing"


def test_instructor_falls_back_to_the_meetings_when_the_list_is_empty():
    raw = _raw(instructors=[],
               meetings=[_meeting("Mo", "09.05.00.000000", "09.55.00.000000",
                                  instructor="Grace Hopper")])
    assert normalize_class(raw)["instructor_name"] == "Grace Hopper"


def test_location_is_none_for_tba_and_joined_when_real():
    assert normalize_class(_raw())["location"] is None
    raw = _raw(meetings=[
        _meeting("Mo", "09.05.00.000000", "09.55.00.000000", room="CAS 522"),
        _meeting("We", "09.05.00.000000", "09.55.00.000000", room="TBA"),
        _meeting("Fr", "09.05.00.000000", "09.55.00.000000", room="CAS 522"),
        _meeting("Th", "18.30.00.000000", "19.45.00.000000", room="LSE B01"),
    ])
    assert normalize_class(raw)["location"] == "CAS 522; LSE B01"


@pytest.mark.parametrize(
    "units, expected",
    [("4", 4), ("0", 0), (2, 2), ("4.00", 4), ("0.5", None), ("1-4", None), ("", None), (None, None)],
)
def test_credits_are_whole_units_or_unknown(units, expected):
    assert normalize_class(_raw(units=units))["credits"] == expected


@pytest.mark.parametrize("status", ["X", "T", "S", "", None])
def test_only_an_active_class_is_kept(status):
    assert normalize_class(_raw(class_stat=status)) is None


def test_a_class_without_a_section_or_number_is_skipped():
    assert normalize_class(_raw(class_section="")) is None
    assert normalize_class(_raw(class_nbr=None)) is None


# -- course codes ---------------------------------------------------------------

KNOWN = {"CAS CS 111", "QST AC 221", "ENG EK 125", "CFA AR 101", "SPH PH 700", "LAW JD 801"}


def test_code_split_prefers_a_split_that_is_a_real_course():
    assert course_code_for("CASCS", "111", KNOWN) == "CAS CS 111"
    assert course_code_for("ENGEK", "125", KNOWN) == "ENG EK 125"
    # A catalog that splits somewhere other than three letters wins over the fallback.
    assert course_code_for("ABCDE", "101", {"AB CDE 101"}) == "AB CDE 101"
    assert course_code_for("ABCDE", "101", {"ABCD E 101"}) == "ABCD E 101"


def test_code_split_uses_a_known_college_department_pair_for_a_new_number():
    assert course_code_for("QSTAC", "999", KNOWN) == "QST AC 999"
    assert course_code_for("ABCDE", "555", {"AB CDE 101"}) == "AB CDE 555"


def test_code_split_falls_back_to_the_feed_college_then_three_letters():
    assert course_code_for("CASCS", "111") == "CAS CS 111"
    assert course_code_for("ABCDE", "101", KNOWN, acad_group="AB") == "AB CDE 101"
    # The feed's college is only believed when the subject starts with it.
    assert course_code_for("GRSCS", "611", KNOWN, acad_group="CAS") == "GRS CS 611"
    assert course_code_for("  cas cs ", " 111 ") == "CAS CS 111"


def test_code_split_finds_a_graduate_course_filed_under_the_undergraduate_subject():
    known = {"GRS AA 688", "CAS AA 112", "CAS CS 111"}
    # The subject says CAS, the feed's college says GRS, and the catalog has the GRS code.
    assert course_code_for("CASAA", "688", known, acad_group="GRS") == "GRS AA 688"
    # A code under the subject's own prefix still wins when the catalog has it.
    assert course_code_for("CASAA", "112", known, acad_group="GRS") == "CAS AA 112"
    # The college is never trusted on its own: unknown to the catalog, the subject stands.
    assert course_code_for("CASAA", "999", known, acad_group="GRS") == "CAS AA 999"
    assert course_code_for("GMSMH", "701", known, acad_group="MED") == "GMS MH 701"


def test_recode_rederives_codes_and_keeps_the_raw_subject():
    scraped = [normalize_class(_raw(subject="ABCDE", catalog_nbr="101", acad_group="XYZ"))]
    assert scraped[0]["course_code"] == "ABC DE 101"
    recoded = recode_sections(scraped, {"AB CDE 101"})
    assert recoded[0]["course_code"] == "AB CDE 101"
    assert (recoded[0]["subject"], recoded[0]["catalog_nbr"]) == ("ABCDE", "101")
    assert scraped[0]["course_code"] == "ABC DE 101"  # input not mutated


@pytest.mark.parametrize("code", ["CAS CS 111", "CAS AA 307E", "MET CS 521", "SAR HS 300S", "QST AC 221"])
def test_well_formed_codes(code):
    assert is_well_formed_code(code)


@pytest.mark.parametrize("code", ["", "CAS 111", "CASCS 111", "CAS CS", "cas cs 111", "CAS CS  111"])
def test_malformed_codes(code):
    assert not is_well_formed_code(code)


# -- sources and term resolution ---------------------------------------------------

OPTIONS = {
    "terms": [
        {"strm": "2271", "descr": "Spring 2027"},
        {"strm": "2268", "descr": "Fall 2026"},
    ],
    "subjects": [{"subject": "CASCS"}, {"subject": "CASMA"}],
    "classes_per_page": 100,
}


def _fake_bu(pages=None, *, fail=None, log=None, options=None):
    """A BuClassSearch over a MockTransport. `pages` is {(subject, page): body};
    `fail(request, n)` may return a Response to answer the nth request instead."""
    calls = log if log is not None else []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if fail:
            response = fail(request, len(calls))
            if response is not None:
                return response
        url = str(request.url)
        if url.startswith(SESSION_URL):
            return httpx.Response(200, text="<html>guest</html>")
        params = dict(request.url.params)
        if "IScript_ClassSearchOptions" in url:
            return httpx.Response(200, json=options or OPTIONS)
        body = (pages or {}).get((params["subject"], int(params["page"])),
                                 {"pageCount": 0, "classes": []})
        return httpx.Response(200, json=body)

    client = httpx.Client(transport=httpx.MockTransport(handler),
                          headers={"User-Agent": USER_AGENT}, follow_redirects=True)
    sleeps = []
    return BuClassSearch(client=client, delay_s=1.0, sleep=sleeps.append), calls, sleeps


def test_unknown_school_names_the_supported_ones():
    with pytest.raises(UnknownSchoolError, match="boston-university"):
        get_source("mit")
    assert SOURCES["boston-university"] is BuClassSearch
    assert get_source("Boston-University").name == SOURCE


def test_constructing_a_source_opens_no_connection():
    source = get_source("boston-university")
    assert source._client is None and source.stats["requests"] == 0


def test_term_from_id_derives_the_label_without_a_database():
    assert term_from_id("spring-2027") == {
        "id": "spring-2027", "term": "spring", "year": 2027, "label": "Spring 2027"
    }
    assert term_from_id("Fall 2026")["id"] == "fall-2026"
    with pytest.raises(ValueError, match="spring-2027"):
        term_from_id("2271")


def test_resolve_term_matches_the_published_label_case_insensitively():
    source, calls, _ = _fake_bu()
    assert source.resolve_term({"label": "spring 2027"}) == "2271"
    assert source.resolve_term(term_from_id("fall-2026")) == "2268"
    # One guest session, one options read (cached).
    assert [str(r.url).startswith(SESSION_URL) for r in calls] == [True, False]


def test_resolve_term_never_computes_a_code_for_an_unpublished_term():
    source, _, _ = _fake_bu()
    with pytest.raises(TermNotPublishedError) as exc:
        source.resolve_term(term_from_id("fall-2027"))
    assert "Fall 2027" in str(exc.value)
    assert "Spring 2027, Fall 2026" in str(exc.value)


def test_iter_sections_walks_every_page_of_every_subject_politely():
    pages = {
        ("CASCS", 1): {"pageCount": 2, "classes": [
            _raw(class_nbr=1, class_section="A1"),
            _raw(class_nbr=2, class_section="A2", class_stat="X"),
        ]},
        # As the live search answers: only page 1 states the page count.
        ("CASCS", 2): {"pageCount": 0, "classes": [
            _raw(class_nbr=3, class_section="A3"),
            _raw(class_nbr=1, class_section="A1"),  # the feed repeating itself
        ]},
        ("CASMA", 1): {"pageCount": 1, "classes": [
            _raw(class_nbr=9, subject="CASMA", catalog_nbr="123"),
        ]},
    }
    source, calls, sleeps = _fake_bu(pages)
    sections = list(source.iter_sections("2271"))
    assert [(s["course_code"], s["source_ref"]) for s in sections] == [
        ("CAS CS 111", "2271:1"), ("CAS CS 111", "2271:3"), ("CAS MA 123", "2271:9"),
    ]
    assert source.stats["skipped_by_status"] == {"X": 1}
    assert source.stats["repeated"] == 1
    # session + options + 2 CASCS pages + 1 CASMA page, a pause before all but the first.
    assert len(calls) == 5 and sleeps == [1.0] * 4
    assert {r.headers["user-agent"] for r in calls} == {"sapling-offerings-sync/1.0"}
    assert all("@" not in r.headers["user-agent"] for r in calls)
    searches = [dict(r.url.params) for r in calls if "IScript_ClassSearch?" in str(r.url)]
    assert searches[0] == {"institution": "BU001", "term": "2271", "subject": "CASCS", "page": "1"}


def test_later_pages_reporting_no_page_count_do_not_cut_a_subject_short():
    """Regression: page 1 says pageCount 3, pages 2 and 3 say 0. Taking the
    latest answer stopped every large subject after page 2."""
    def page(count, numbers):
        return {"pageCount": count,
                "classes": [_raw(class_nbr=n, class_section=f"S{n}") for n in numbers]}

    pages = {("CASCS", 1): page(3, [1, 2]), ("CASCS", 2): page(0, [3, 4]),
             ("CASCS", 3): page(0, [5])}
    source, calls, _ = _fake_bu(pages, options={**OPTIONS, "classes_per_page": 2})
    assert [s["source_ref"] for s in source.iter_sections("2271", ["CASCS"])] == [
        f"2271:{n}" for n in (1, 2, 3, 4, 5)
    ]
    assert [dict(r.url.params)["page"] for r in calls if "IScript_ClassSearch?" in str(r.url)] \
        == ["1", "2", "3"]


def test_a_full_page_is_never_the_last_one_even_when_the_count_says_so():
    def page(count, numbers):
        return {"pageCount": count,
                "classes": [_raw(class_nbr=n, class_section=f"S{n}") for n in numbers]}

    # The count is missing or too low; the pages are full until the short one.
    pages = {("CASCS", 1): page(0, [1, 2]), ("CASCS", 2): page(1, [3, 4]),
             ("CASCS", 3): page(0, [5])}
    source, _, _ = _fake_bu(pages, options={**OPTIONS, "classes_per_page": 2})
    assert len(list(source.iter_sections("2271", ["CASCS"]))) == 5
    # An exact multiple costs one empty page, then stops.
    pages = {("CASCS", 1): page(1, [1, 2])}
    source, calls, _ = _fake_bu(pages, options={**OPTIONS, "classes_per_page": 2})
    assert len(list(source.iter_sections("2271", ["CASCS"]))) == 2
    assert sum("IScript_ClassSearch?" in str(r.url) for r in calls) == 2


def test_iter_sections_can_be_limited_to_subjects_and_rejects_unknown_ones():
    pages = {("CASMA", 1): {"pageCount": 1, "classes": [_raw(subject="CASMA", class_nbr=9)]}}
    source, calls, _ = _fake_bu(pages)
    assert len(list(source.iter_sections("2271", ["casma"]))) == 1
    assert not any(dict(r.url.params).get("subject") == "CASCS" for r in calls)
    with pytest.raises(Exception, match="NOPE"):
        list(source.iter_sections("2271", ["NOPE"]))


def test_a_non_json_answer_gets_one_fresh_session_then_the_run_stops():
    state = {"html": 1}

    def expired_once(request, n):
        if str(request.url).startswith(API_BASE) and state["html"]:
            state["html"] -= 1
            return httpx.Response(200, text="<html>Sign in</html>")
        return None

    source, calls, _ = _fake_bu(fail=expired_once)
    assert source.resolve_term({"label": "Spring 2027"}) == "2271"
    assert sum(str(r.url).startswith(SESSION_URL) for r in calls) == 2

    def always_html(request, n):
        if str(request.url).startswith(API_BASE):
            return httpx.Response(200, text="<html>Sign in</html>")
        return None

    source, calls, _ = _fake_bu(fail=always_html)
    with pytest.raises(SourceRefusedError, match="fresh session"):
        source.resolve_term({"label": "Spring 2027"})
    assert sum(str(r.url).startswith(SESSION_URL) for r in calls) == 2


def test_a_server_error_is_retried_with_backoff_and_a_refusal_is_not():
    def flaky(request, n):
        return httpx.Response(503) if n in (2, 3) else None

    source, calls, sleeps = _fake_bu(fail=flaky)
    assert source.resolve_term({"label": "Spring 2027"}) == "2271"
    assert len(calls) == 4
    assert sleeps == [1.0, 5.0, 1.0, 10.0, 1.0]  # pause, backoff, pause, longer backoff, pause

    def refused(request, n):
        return httpx.Response(429) if n == 2 else None

    source, calls, _ = _fake_bu(fail=refused)
    with pytest.raises(SourceRefusedError, match="429"):
        source.resolve_term({"label": "Spring 2027"})
    assert len(calls) == 2

    def down(request, n):
        return httpx.Response(500)

    source, calls, _ = _fake_bu(fail=down)
    with pytest.raises(SourceRefusedError, match="4 times"):
        source.resolve_term({"label": "Spring 2027"})
    assert len(calls) == 4


def test_a_timeout_is_retried():
    def slow_once(request, n):
        if n == 2:
            raise httpx.ReadTimeout("slow", request=request)
        return None

    source, calls, _ = _fake_bu(fail=slow_once)
    assert source.resolve_term({"label": "Spring 2027"}) == "2271"
    assert len(calls) == 3


# -- plan -------------------------------------------------------------------------

COURSES = {"CAS CS 111": "c-111", "CAS CS 112": "c-112"}


def _section(code="CAS CS 111", section="A1", nbr=1, **over):
    s = {
        "course_code": code,
        "section": section,
        "component": "LEC",
        "instructor_name": "David Sullivan",
        "meeting_times": "MWF 12:20 pm-1:10 pm",
        "location": None,
        "source_ref": f"2271:{nbr}",
    }
    s.update(over)
    return s


def _plan(sections, existing=(), courses=COURSES, now=NOW):
    ids = iter(f"new-{i}" for i in range(1, 10_000))
    return build_plan(sections, courses=courses, existing=list(existing), term_id=TERM,
                      source=SOURCE, now=now, new_id=lambda: next(ids))


def _existing(id, course_id="c-111", section="", **over):
    row = {
        "id": id, "course_id": course_id, "term_id": TERM, "section": section,
        "instructor_name": None, "meeting_times": None, "location": None,
        "component": None, "source": None, "source_ref": None, "synced_at": None,
    }
    row.update(over)
    return row


def test_a_class_that_lives_on_a_handmade_section_row_gets_no_sectionless_row():
    """Fall 2026 on staging: an import renamed the sectionless row to a
    section, and the term's enrollments sit on it. A new sectionless row would
    win the app's resolution and split the class, so the plan adds none and
    leaves that row untouched, on every run."""
    held = _existing("legacy-a1", section="A1")
    feed = [_section(section="A1", nbr=1), _section(section="B1", nbr=2, component="LAB")]
    plan = _plan(feed, existing=[held])
    assert plan.sectionless_to_insert == 0
    assert plan.class_rows_kept == ["CAS CS 111"]
    assert plan.updates == []  # not claimed by the feed
    assert [r["section"] for r in plan.inserts] == ["B1"]
    (skipped,) = plan.duplicates_skipped
    assert skipped["section"] == "A1" and "class row" in skipped["reason"]

    again = _plan(feed, existing=apply_plan_to_rows(plan, [held]))
    assert again.nothing_to_do
    assert again.class_rows_kept == ["CAS CS 111"]


def test_a_handmade_section_beside_a_sectionless_row_is_still_claimed():
    """The exception is only for a term with no sectionless row."""
    existing = [_existing("anchor"), _existing("hand-a1", section="A1")]
    plan = _plan([_section(section="A1", nbr=1)], existing=existing)
    assert plan.class_rows_kept == [] and plan.inserts == []
    (claimed,) = plan.updates
    assert claimed["id"] == "hand-a1" and claimed["source"] == SOURCE


def test_plan_inserts_one_sectionless_row_per_course_and_one_row_per_section():
    plan = _plan([
        _section(section="A1", nbr=1),
        _section(section="B1", nbr=2, component="LAB"),
        _section(code="CAS CS 112", section="A1", nbr=3),
        _section(code="CAS ZZ 999", section="A1", nbr=4),
    ])
    assert plan.counts() == {
        "courses_matched": 2,
        "courses_unmatched": ["CAS ZZ 999"],
        "offerings_to_insert": 5,
        "sectionless_to_insert": 2,
        "sections_to_insert": 3,
        "offerings_to_update": 0,
        "unchanged": 0,
        "duplicates_skipped": 0,
        "sections_unmatched": 1,
        "class_rows_kept": 0,
    }
    anchors = [r for r in plan.inserts if r["section"] == ""]
    assert sorted(r["course_id"] for r in anchors) == ["c-111", "c-112"]
    # The anchor is the app's row: no feed provenance, no feed data.
    assert all(r["source"] is None and r["source_ref"] is None and r["synced_at"] is None
               and r["instructor_name"] is None for r in anchors)
    lab = next(r for r in plan.inserts if r["source_ref"] == "2271:2")
    assert lab == {
        "id": lab["id"], "course_id": "c-111", "term_id": TERM, "section": "B1",
        "instructor_name": "David Sullivan", "meeting_times": "MWF 12:20 pm-1:10 pm",
        "location": None, "component": "LAB", "source": SOURCE, "source_ref": "2271:2",
        "synced_at": NOW,
    }
    # One key set across every row: what a bulk write needs.
    assert len({tuple(r) for r in plan.inserts}) == 1


def test_applying_a_plan_then_replanning_has_nothing_to_do():
    sections = [
        _section(section="A1", nbr=1),
        _section(section="B1", nbr=2, component="LAB", instructor_name=None, meeting_times=None),
        _section(section="A1", nbr=7),  # same code, another class number
        _section(code="CAS CS 112", section="A1", nbr=3),
    ]
    existing = [_existing("anchor-111"), _existing("old-b1", section="B1")]
    first = _plan(sections, existing)
    assert not first.nothing_to_do
    after = apply_plan_to_rows(first, existing)

    second = _plan(reversed(sections), after, now="2027-01-01T00:00:00+00:00")
    assert second.nothing_to_do
    assert second.inserts == [] and second.updates == []
    assert second.unchanged == 3
    assert len(second.duplicates_skipped) == 1
    # Nothing was restamped just because time passed.
    assert {r["synced_at"] for r in after if r["source_ref"]} == {NOW}


def test_an_existing_sectionless_row_is_never_touched_or_folded_into_a_section():
    anchor = _existing("enrolled-here", instructor_name="Typed By Hand")
    plan = _plan([_section(section="A1", nbr=1)], [anchor])
    assert [r["section"] for r in plan.inserts] == ["A1"]
    assert plan.updates == []
    assert all(r["id"] != "enrolled-here" for r in plan.inserts + plan.updates)
    after = apply_plan_to_rows(plan, [anchor])
    assert next(r for r in after if r["id"] == "enrolled-here") == anchor


def test_a_sectionless_row_is_not_adopted_even_if_it_carries_the_feed_key():
    anchor = _existing("enrolled-here", source=SOURCE, source_ref="2271:1")
    plan = _plan([_section(section="A1", nbr=1)], [anchor])
    assert plan.updates == []
    assert [(r["section"], r["id"]) for r in plan.inserts] == [("A1", "new-1")]


def test_a_section_with_a_blank_code_cannot_land_on_the_sectionless_row():
    plan = _plan([_section(section="", nbr=1)], [_existing("anchor")])
    assert plan.nothing_to_do
    assert plan.duplicates_skipped[0]["reason"].startswith("no section code")


def test_plan_never_deletes_and_leaves_rows_the_feed_dropped_alone():
    gone = _existing("gone", section="Z9", source=SOURCE, source_ref="2271:99",
                     instructor_name="Was Here")
    other_course = _existing("other", course_id="c-999", section="A1")
    existing = [_existing("anchor"), gone, other_course]
    plan = _plan([_section(section="A1", nbr=1)], existing)
    assert not hasattr(plan, "deletes")
    touched = {r["id"] for r in plan.inserts + plan.updates}
    assert touched.isdisjoint({"gone", "other", "anchor"})
    after = {r["id"]: r for r in apply_plan_to_rows(plan, existing)}
    assert after["gone"] == gone and after["other"] == other_course
    assert len(after) == len(existing) + 1


def test_existing_section_is_updated_in_place_by_section_code_then_by_feed_key():
    by_code = _existing("row-a1", section="A1", instructor_name="Old Name", location="CAS 522")
    by_ref = _existing("row-b1", section="B1", source=SOURCE, source_ref="2271:2",
                       component="LAB", meeting_times="Tu 9:00 am-9:50 am")
    plan = _plan(
        [
            _section(section="A1", nbr=1),
            # The registrar renamed B1 to B7; the class number still names the row.
            _section(section="B7", nbr=2, component="LAB", instructor_name=None),
        ],
        [_existing("anchor"), by_code, by_ref],
    )
    assert plan.inserts == []
    updates = {r["id"]: r for r in plan.updates}
    assert updates["row-a1"] == {
        **by_code, "instructor_name": "David Sullivan",
        "meeting_times": "MWF 12:20 pm-1:10 pm", "component": "LEC",
        "location": "CAS 522",  # the feed has no room: the typed-in one stays
        "source": SOURCE, "source_ref": "2271:1", "synced_at": NOW,
    }
    assert updates["row-b1"]["id"] == "row-b1"
    assert updates["row-b1"]["section"] == "B1"          # ids and section codes are not rewritten
    assert updates["row-b1"]["meeting_times"] == "MWF 12:20 pm-1:10 pm"
    assert updates["row-b1"]["instructor_name"] is None  # nothing to erase, nothing invented


def test_two_feed_sections_with_one_code_keep_the_lowest_class_number_every_run():
    sections = [_section(section="A1", nbr=50, instructor_name="Second"),
                _section(section="A1", nbr=7, instructor_name="First")]
    plan = _plan(sections)
    kept = [r for r in plan.inserts if r["section"] == "A1"]
    assert [(r["source_ref"], r["instructor_name"]) for r in kept] == [("2271:7", "First")]
    assert [d["source_ref"] for d in plan.duplicates_skipped] == ["2271:50"]
    assert len({(r["course_id"], r["term_id"], r["section"]) for r in plan.inserts}) == len(plan.inserts)


def test_a_row_held_by_one_class_number_is_not_taken_by_a_lower_one_that_appears_later():
    held = _existing("row-a1", section="A1", source=SOURCE, source_ref="2271:50",
                     instructor_name="Second", meeting_times="MWF 12:20 pm-1:10 pm",
                     component="LEC")
    plan = _plan(
        [_section(section="A1", nbr=50, instructor_name="Second"),
         _section(section="A1", nbr=7, instructor_name="First")],
        [_existing("anchor"), held],
    )
    assert plan.nothing_to_do and plan.unchanged == 1
    assert [d["source_ref"] for d in plan.duplicates_skipped] == ["2271:7"]


def test_another_terms_rows_are_ignored():
    elsewhere = _existing("fall-a1", section="A1", term_id="fall-2026")
    plan = _plan([_section(section="A1", nbr=1)], [elsewhere])
    assert {r["section"] for r in plan.inserts} == {"", "A1"}
    assert plan.updates == []


# -- the CLI ------------------------------------------------------------------------


@pytest.fixture
def cli(monkeypatch):
    monkeypatch.setattr("dotenv.load_dotenv", lambda *a, **k: False)
    sys.modules.pop("scripts.sync_offerings", None)
    module = importlib.import_module("scripts.sync_offerings")
    yield module
    sys.modules.pop("scripts.sync_offerings", None)


@pytest.mark.parametrize(
    "url",
    ["http://127.0.0.1:54321", "http://localhost:54421", "http://[::1]:54321"],
)
def test_local_urls_are_local(cli, url):
    assert cli.is_local_url(url)
    cli.require_local(url, allow_remote=False)


@pytest.mark.parametrize(
    "url",
    ["https://abcdefgh.supabase.co", "http://127.0.0.1.evil.example", "http://10.0.0.5:54321", ""],
)
def test_import_refuses_a_non_local_database(cli, url):
    assert not cli.is_local_url(url)
    with pytest.raises(SystemExit, match="non-local"):
        cli.require_local(url, allow_remote=False)
    cli.require_local(url, allow_remote=True)


def test_import_command_stops_before_any_read_when_the_database_is_remote(cli, monkeypatch):
    monkeypatch.setattr(cli, "supabase_url", lambda: "https://abcdefgh.supabase.co")

    def no_db(name):
        raise AssertionError(f"read {name} before the locality check")

    monkeypatch.setattr(cli, "_table", no_db)
    with pytest.raises(SystemExit, match="abcdefgh.supabase.co"):
        cli.main(["import", "--school", "boston-university", "--term", TERM])


def test_default_path_is_flat_so_the_repo_ignore_rule_covers_it(cli):
    path = cli.default_path("boston-university", TERM)
    assert path.parent == cli.DATA_DIR
    assert path.name == "offerings_boston-university_spring-2027.json"


def test_scrape_file_is_replaced_atomically(cli, tmp_path):
    target = tmp_path / "out.json"
    cli.write_json_atomic(target, {"count": 1})
    cli.write_json_atomic(target, {"count": 2})
    assert json.loads(target.read_text()) == {"count": 2}
    assert [p.name for p in tmp_path.iterdir()] == ["out.json"]

    class Unserialisable:
        pass

    with pytest.raises(TypeError):
        cli.write_json_atomic(target, {"bad": Unserialisable()})
    assert json.loads(target.read_text()) == {"count": 2}
    assert [p.name for p in tmp_path.iterdir()] == ["out.json"]


def test_scrape_command_writes_the_header_and_sections(cli, monkeypatch, tmp_path):
    pages = {("CASCS", 1): {"pageCount": 1, "classes": [_raw()]}}

    def fake_source(slug, **kwargs):
        assert slug == "boston-university"
        return _fake_bu(pages)[0]

    monkeypatch.setattr(cli, "get_source", fake_source)
    out = tmp_path / "s.json"
    assert cli.main(["scrape", "--school", "boston-university", "--term", TERM,
                     "--subjects", "CASCS", "--out", str(out)]) == 0
    data = json.loads(out.read_text())
    assert {k: data[k] for k in ("school", "term", "source", "source_term", "count")} == {
        "school": "boston-university", "term": TERM, "source": SOURCE,
        "source_term": "2271", "count": 1,
    }
    assert data["scraped_at"] and data["sections"][0]["source_ref"] == "2271:4360"


class _FakeTable:
    def __init__(self, db, name):
        self.db, self.name = db, name

    def select(self, columns="*", filters=None, limit=None, **_):
        rows = self.db[self.name]
        for column, cond in (filters or {}).items():
            if cond == "is.null":
                rows = [r for r in rows if r.get(column) is None]
                continue
            rows = [r for r in rows if f"eq.{r.get(column)}" == cond]
        return [dict(r) for r in rows]

    def upsert(self, data, on_conflict="id", *, ignore_duplicates=False, columns=None):
        keys = on_conflict.split(",")
        for new in data:
            match = next((r for r in self.db[self.name]
                          if all(r.get(k) == new.get(k) for k in keys)), None)
            if match is None:
                self.db[self.name].append(dict(new))
            elif not ignore_duplicates:
                match.update(new)
        self.db["writes"] += 1
        return []


@pytest.fixture
def fake_db(cli, monkeypatch, tmp_path):
    db = {
        "schools": [{"id": "school-bu", "name": "Boston University", "slug": "boston-university"}],
        "terms": [{"id": TERM, "label": "Spring 2027"}],
        "courses": [{"id": "c-111", "school_id": "school-bu", "course_code": "CAS CS 111"}],
        "course_offerings": [_existing("anchor-111")],
        "writes": 0,
    }
    monkeypatch.setattr(cli, "supabase_url", lambda: "http://127.0.0.1:54321")
    monkeypatch.setattr(cli, "_table", lambda name: _FakeTable(db, name))
    monkeypatch.setattr(cli, "_all", lambda name, columns, filters:
                        _FakeTable(db, name).select(columns, filters))
    path = tmp_path / "in.json"
    path.write_text(json.dumps({
        "school": "boston-university", "term": TERM, "scraped_at": NOW,
        "sections": [
            normalize_class(_raw()),
            normalize_class(_raw(class_nbr=4361, class_section="B1", component="LAB", units="0")),
            normalize_class(_raw(class_nbr=7000, subject="CASZZ", catalog_nbr="500",
                                 descr="A New Course", units="2")),
        ],
    }))
    db["path"] = path
    return db


def _import(cli, db, *flags):
    return cli.main(["import", "--school", "boston-university", "--term", "Spring 2027",
                     "--in", str(db["path"]), *flags])


def test_import_is_a_dry_run_by_default(cli, fake_db, capsys):
    assert _import(cli, fake_db) == 0
    out = capsys.readouterr().out
    assert "DRY RUN" in out and "nothing written" in out
    assert "CAS ZZ 500" in out and "--create-missing-courses" in out
    assert fake_db["writes"] == 0
    assert len(fake_db["course_offerings"]) == 1


def test_import_apply_writes_once_and_a_rerun_has_nothing_to_do(cli, fake_db, capsys):
    assert _import(cli, fake_db, "--apply") == 0
    rows = fake_db["course_offerings"]
    assert sorted(r["section"] for r in rows) == ["", "A1", "B1"]
    assert rows[0] == _existing("anchor-111")  # the enrolment anchor is as it was
    assert len(fake_db["courses"]) == 1        # unmatched code only reported
    writes = fake_db["writes"]
    capsys.readouterr()

    assert _import(cli, fake_db, "--apply") == 0
    assert "Nothing to do." in capsys.readouterr().out
    assert fake_db["writes"] == writes
    assert len(fake_db["course_offerings"]) == 3


def test_import_can_create_missing_catalog_courses(cli, fake_db, capsys):
    assert _import(cli, fake_db, "--create-missing-courses") == 0
    assert "courses_to_create" in capsys.readouterr().out
    assert fake_db["writes"] == 0 and len(fake_db["courses"]) == 1

    assert _import(cli, fake_db, "--apply", "--create-missing-courses") == 0
    created = next(c for c in fake_db["courses"] if c["course_code"] == "CAS ZZ 500")
    assert {k: created[k] for k in ("school_id", "course_name", "department", "credits")} == {
        "school_id": "school-bu", "course_name": "A New Course", "department": "ZZ", "credits": 2,
    }
    new_rows = [r for r in fake_db["course_offerings"] if r["course_id"] == created["id"]]
    assert sorted(r["section"] for r in new_rows) == ["", "A1"]
    capsys.readouterr()
    assert _import(cli, fake_db, "--apply", "--create-missing-courses") == 0
    assert "Nothing to do." in capsys.readouterr().out


def test_import_names_a_missing_term_or_school_or_wrong_file(cli, fake_db):
    with pytest.raises(SystemExit, match="No term 'fall-2031'"):
        cli.main(["import", "--school", "boston-university", "--term", "fall-2031",
                  "--in", str(fake_db["path"])])
    fake_db["terms"].append({"id": "fall-2026", "label": "Fall 2026"})
    with pytest.raises(SystemExit, match="not boston-university / fall-2026"):
        cli.main(["import", "--school", "boston-university", "--term", "fall-2026",
                  "--in", str(fake_db["path"])])
    fake_db["schools"].clear()
    with pytest.raises(SystemExit, match="No school with slug"):
        _import(cli, fake_db)
    with pytest.raises(SystemExit, match="No offerings source"):
        cli.main(["import", "--school", "mit", "--term", TERM])
