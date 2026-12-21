"""Reading a saved `documents` row back out for a client (#116 review).

One decrypt for the upload routes' idempotent replay (routes/documents.py::
_existing_doc_by_request_id, through services/documents/persistence.py):
summary and concept notes in plaintext, never `extracted_text`.
"""
from __future__ import annotations

from services.encryption import bind, decrypt_if_present, decrypt_json


def decrypt_document_row(row: dict) -> dict:
    """A copy of a documents row with `summary` and `concept_notes` decrypted
    (a concept-notes blob that will not decrypt reads as no notes) and
    `extracted_text` dropped."""
    out = dict(row)
    out.pop("extracted_text", None)
    out["summary"] = decrypt_if_present(out.get("summary"), bind=bind("documents", "summary", row))
    notes = out.get("concept_notes")
    if isinstance(notes, str):
        try:
            out["concept_notes"] = decrypt_json(notes, bind=bind("documents", "concept_notes", row))
        except Exception:
            out["concept_notes"] = []
    return out
