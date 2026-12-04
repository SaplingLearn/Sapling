"""Boston University's public class search as an offerings source.

The search needs no login, only a guest session: one GET of the public entry
page (following its redirects) leaves the cookies the JSON endpoints want.
Then, per term, the options endpoint lists the subjects and the search
endpoint pages through each subject's classes, 100 to a page.

It is somebody else's production system, so the adapter is deliberately slow
and quiet: one connection, a pause before every request
(``OFFERINGS_SYNC_DELAY_S``, default 1 s), a few retries with backoff for a
5xx or a timeout, one fresh session if an answer is not JSON, and a hard stop
(``SourceRefusedError``) on a 403/429 or anything that keeps failing. The
User-Agent names the tool and nothing else.

Guests are shown every room as "TBA", so ``location`` is None on every record
this adapter yields.
"""
from __future__ import annotations

import os
import time
from collections import Counter
from collections.abc import Callable, Iterable, Iterator

import httpx

from services.offerings_sync.errors import (
    OfferingsSyncError,
    SourceRefusedError,
    TermNotPublishedError,
)
from services.offerings_sync.normalize import normalize_class

SESSION_URL = "https://www.bu.edu/phpbin/course-search/"
API_BASE = (
    "https://mybustudent.sa.bu.edu/psc/BUPRDSA/EMPLOYEE/SA/s/"
    "WEBLIB_HCX_CM.H_CLASS_SEARCH.FieldFormula."
)
INSTITUTION = "BU001"
USER_AGENT = "sapling-offerings-sync/1.0"
DEFAULT_DELAY_S = 1.0
MAX_ATTEMPTS = 4
BACKOFF_BASE_S = 5.0
#: No subject is anywhere near this many pages; a feed that says so is broken.
MAX_PAGES = 200
#: The search's page size when the options do not state it.
DEFAULT_PER_PAGE = 100


def delay_from_env() -> float:
    """The pause between requests, from ``OFFERINGS_SYNC_DELAY_S`` (never < 0)."""
    raw = os.getenv("OFFERINGS_SYNC_DELAY_S", "").strip()
    try:
        return max(0.0, float(raw)) if raw else DEFAULT_DELAY_S
    except ValueError:
        return DEFAULT_DELAY_S


class BuClassSearch:
    """Adapter over the class search. Opens nothing until data is asked for."""

    name = "bu-class-search"

    def __init__(
        self,
        *,
        client: httpx.Client | None = None,
        delay_s: float | None = None,
        sleep: Callable[[float], None] = time.sleep,
        on_progress: Callable[[str], None] | None = None,
    ) -> None:
        self._client = client
        self._owns_client = client is None
        self._delay_s = delay_from_env() if delay_s is None else max(0.0, delay_s)
        self._sleep = sleep
        self._on_progress = on_progress
        self._has_session = False
        self._options: dict[str, dict] = {}
        self.stats: dict = {
            "requests": 0,
            "subjects": 0,
            "raw_classes": 0,
            "skipped_by_status": Counter(),
            "skipped_incomplete": 0,
            "repeated": 0,
        }

    # -- lifecycle ----------------------------------------------------------

    def close(self) -> None:
        if self._client is not None and self._owns_client:
            self._client.close()
            self._client = None
            self._has_session = False

    def __enter__(self) -> "BuClassSearch":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    # -- HTTP ---------------------------------------------------------------

    def _http(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(
                headers={"User-Agent": USER_AGENT, "Accept": "application/json, text/html"},
                follow_redirects=True,
                timeout=httpx.Timeout(30.0),
                limits=httpx.Limits(max_connections=1, max_keepalive_connections=1),
            )
        return self._client

    def _request(self, url: str, params: dict | None = None) -> httpx.Response:
        """One polite GET: pause first, retry a 5xx or a timeout with backoff,
        stop for good on a refusal."""
        last = "no attempt made"
        for attempt in range(1, MAX_ATTEMPTS + 1):
            if self.stats["requests"]:
                self._sleep(self._delay_s)
            self.stats["requests"] += 1
            try:
                response = self._http().get(url, params=params)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last = f"{type(exc).__name__}"
            else:
                if response.status_code in (401, 403, 429):
                    raise SourceRefusedError(
                        f"BU class search answered HTTP {response.status_code}; stopping."
                    )
                if response.status_code < 500:
                    return response
                last = f"HTTP {response.status_code}"
            if attempt < MAX_ATTEMPTS:
                self._sleep(BACKOFF_BASE_S * 2 ** (attempt - 1))
        raise SourceRefusedError(
            f"BU class search failed {MAX_ATTEMPTS} times in a row ({last}); stopping."
        )

    def _establish_session(self) -> None:
        response = self._request(SESSION_URL)
        if response.status_code >= 400:
            raise SourceRefusedError(
                f"BU class search entry page answered HTTP {response.status_code}."
            )
        self._has_session = True

    def _get_json(self, endpoint: str, params: dict) -> dict:
        """A JSON endpoint's answer. An answer that is not JSON (the sign-in
        page of an expired guest session) earns one fresh session, once."""
        if not self._has_session:
            self._establish_session()
        for fresh_session_used in (False, True):
            response = self._request(API_BASE + endpoint, params)
            if response.status_code < 400:
                try:
                    data = response.json()
                except ValueError:
                    data = None
                if isinstance(data, dict):
                    return data
            if not fresh_session_used:
                self._establish_session()
        raise SourceRefusedError(
            f"BU class search did not return JSON for {endpoint} "
            f"(HTTP {response.status_code}) even with a fresh session; stopping."
        )

    # -- the source interface -----------------------------------------------

    def options(self, term_code: str | None = None) -> dict:
        """The search's option lists (terms, subjects), cached per term code."""
        key = term_code or ""
        if key not in self._options:
            params = {"institution": INSTITUTION}
            if term_code:
                params["term"] = term_code
            self._options[key] = self._get_json("IScript_ClassSearchOptions", params)
        return self._options[key]

    def resolve_term(self, term_row: dict) -> str:
        """Our term -> BU's term code, by the label the search itself shows.

        The code is looked up, never computed: it is BU's identifier and only
        the published list says which ones exist.
        """
        label = " ".join(str(term_row.get("label") or "").split())
        published = self.options().get("terms") or []
        for t in published:
            if " ".join(str(t.get("descr") or "").split()).casefold() == label.casefold():
                return str(t["strm"])
        names = ", ".join(str(t.get("descr")) for t in published) or "(none)"
        raise TermNotPublishedError(
            f"Term {label!r} is not published by the BU class search yet. "
            f"Published terms: {names}."
        )

    def subjects(self, term_code: str) -> list[str]:
        return [
            str(s["subject"]).upper()
            for s in self.options(term_code).get("subjects") or []
            if s.get("subject")
        ]

    def iter_sections(
        self, term_code: str, subjects: Iterable[str] | None = None
    ) -> Iterator[dict]:
        """Every active section of the term, subject by subject, page by page."""
        available = self.subjects(term_code)
        if subjects is None:
            wanted = available
        else:
            wanted = [s.strip().upper() for s in subjects if s and s.strip()]
            unknown = sorted(set(wanted) - set(available))
            if unknown:
                raise OfferingsSyncError(
                    f"Not subjects of the BU class search: {', '.join(unknown)}."
                )
        try:
            per_page = int(self.options(term_code).get("classes_per_page") or 0)
        except (TypeError, ValueError):
            per_page = 0
        per_page = per_page if per_page > 0 else DEFAULT_PER_PAGE
        seen: set[str] = set()
        for index, subject in enumerate(wanted, start=1):
            kept = 0
            page, page_count = 1, 1
            while True:
                data = self._get_json(
                    "IScript_ClassSearch",
                    {
                        "institution": INSTITUTION,
                        "term": term_code,
                        "subject": subject,
                        "page": str(page),
                    },
                )
                # Only page 1 carries the real pageCount; later pages say 0.
                # So the count can only grow, and a FULL page is never taken
                # as the last one, whatever the count says: only a short page
                # ends a subject.
                try:
                    page_count = max(page_count, int(data.get("pageCount") or 0))
                except (TypeError, ValueError):
                    # An unreadable count is no count: keep the one we have.
                    pass
                classes = data.get("classes") or []
                for raw in classes:
                    self.stats["raw_classes"] += 1
                    record = normalize_class(raw)
                    if record is None:
                        status = str(raw.get("class_stat") or "").strip().upper()
                        if status and status != "A":
                            self.stats["skipped_by_status"][status] += 1
                        else:
                            self.stats["skipped_incomplete"] += 1
                        continue
                    if record["source_ref"] in seen:
                        self.stats["repeated"] += 1
                        continue
                    seen.add(record["source_ref"])
                    kept += 1
                    yield record
                if not classes or page >= MAX_PAGES:
                    break
                if page >= page_count and len(classes) < per_page:
                    break
                page += 1
            self.stats["subjects"] += 1
            if self._on_progress:
                self._on_progress(
                    f"[{index}/{len(wanted)}] {subject}: {kept} sections "
                    f"({self.stats['requests']} requests so far)"
                )
