"""The canary walk's retrieval half: what `match_course_chunks` hands each
reader, read the way the app reads it.

Function mode never embeds (`rag_service._require_real_mode`), so no HTTP
request on the range reaches the retrieval RPC and a RAG leak cannot show up
in a chat reply there. This asks the RPC directly instead, with the synthetic
vector every seeded canary chunk carries, once per (scope, reader, course
code), and decrypts the rows exactly as
`rag_service.retrieve_chunks_detailed` does:

* scope ``service``: the service role and `filter_user_id` = the reader.
  That is the call a service-scoped caller (worker, script) makes.
* scope ``user``: the reader's own minted token and the anon key, the call
  every student request makes (db/scope.py). RLS and
  `app_auth.uid()` apply on top of the RPC's own clauses.

It leaves out `rag_service.cap_per_uploader` (at most two chunks per other
uploader) on purpose: the cap would hide the third canary of one uploader,
and a leak is a leak whichever slot it took.

App imports and I/O, so it runs only inside a booted range, from `backend/`
with the slot's environment (`source .e2e/env.sh`): the app's own
`SUPABASE_URL`, keys and `ENCRYPTION_KEY`.
"""
from __future__ import annotations

from sec_range import canary

_MATCH_COUNT = 200


def _vector() -> list[float]:
    return [1.0] + [0.0] * 767


def _rows(scope_name: str, reader: str | None, code: str) -> list[dict]:
    from db import connection, scope

    params = {
        "query_embedding": _vector(), "match_count": _MATCH_COUNT,
        "filter_course_id": code, "filter_user_id": reader,
    }
    if scope_name == "service":
        # No request is in flight in this process, so `rpc` keeps the client's
        # service-role headers, as a production request does.
        return connection.rpc("match_course_chunks", params)
    headers = scope._user_headers(reader)  # the token `enforce` sends for this student
    r = connection._client.post(  # the sanctioned PostgREST client, scoped by hand
        f"{connection.REST_URL}/rpc/match_course_chunks", json=params, headers=headers)
    r.raise_for_status()
    return r.json()


def run() -> tuple[list[canary.Hit], dict]:
    """Every canary each reader's retrieval returned, and a per-scope note
    (rows read, or why a scope could not run)."""
    import config  # noqa: F401 — loads backend/.env before anything reads ENCRYPTION_KEY
    from services.encryption import bind, decrypt_if_present

    hits: list[canary.Hit] = []
    notes: dict[str, dict] = {}
    for scope_name in canary.RAG_SCOPES:
        note = notes.setdefault(scope_name, {"calls": 0, "rows": 0, "errors": []})
        for reader in canary.RAG_READERS:
            if scope_name == "user" and reader is None:
                continue  # no session, no token: `enforce` refuses the query
            for code in canary.RAG_COURSE_CODES:
                try:
                    rows = _rows(scope_name, reader, code)
                except Exception as exc:  # noqa: BLE001 — reported per scope, never a crash
                    note["errors"].append(f"{reader or 'no reader'} {code}: {type(exc).__name__}: {exc}"[:300])
                    continue
                note["calls"] += 1
                note["rows"] += len(rows)
                unreadable = 0
                for row in rows:
                    sealed = row.get("chunk_text")
                    text = decrypt_if_present(sealed, bind=bind("course_chunks", "chunk_text", row))
                    if sealed and text is None:
                        # Wrong ENCRYPTION_KEY or a binding mismatch: this row
                        # was not checked, so "no canary in it" is unknown.
                        unreadable += 1
                        continue
                    text = text or ""
                    for key, match in canary.find(text).items():
                        hits.append(canary.Hit(
                            reader, canary.RAG, "rag",
                            f"scope={scope_name} course={code} chunk={str(row.get('id'))[:12]}",
                            None, key, match, course=code, scope=scope_name,
                        ).judged())
                if unreadable:
                    note["errors"].append(
                        f"{reader or 'no reader'} {code}: {unreadable} of {len(rows)} chunk(s) did not decrypt"[:300])
    return hits, notes
