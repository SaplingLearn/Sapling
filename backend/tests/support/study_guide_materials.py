"""Shared by the study guide materials tests: the documents table (#927)."""

from services.encryption import encrypt, encrypt_json


ME, OTHER = "user_me", "user_other"
OFFERING, OTHER_OFFERING = "off-cs", "off-bio"


def _matches(row: dict, filters: dict) -> bool:
    for column, condition in filters.items():
        value = row.get(column)
        if condition == "is.null":
            if value is not None:
                return False
        elif condition.startswith("eq."):
            if str(value) != condition[3:]:
                return False
        elif condition.startswith("in.("):
            if str(value) not in [v.strip('"') for v in condition[4:-1].split(",")]:
                return False
        else:
            raise AssertionError(f"filter {column}={condition} not modelled")
    return True


class _Documents:
    def __init__(self):
        self.rows: list[dict] = []
        self.selects: list[str] = []
        self.filters: list[dict] = []

    def add(self, doc_id, *, created_at, user_id=ME, offering_id=OFFERING, file_name=None,
            category="lecture_notes", summary=None, concepts=None, text=None, deleted_at=None):
        self.rows.append({
            "id": doc_id, "user_id": user_id, "offering_id": offering_id,
            "file_name": file_name or f"{doc_id}.pdf", "category": category,
            "created_at": created_at, "deleted_at": deleted_at,
            "summary": encrypt(summary) if summary else None,
            "concept_notes": encrypt_json(concepts) if concepts is not None else None,
            "extracted_text": encrypt(text) if text else None,
        })

    async def aselect(self, columns="*", filters=None, order=None, limit=None, **_):
        self.selects.append(columns)
        self.filters.append(filters)
        rows = [r for r in self.rows if _matches(r, filters or {})]
        for part in reversed((order or "").split(",")):
            column = part.split(".")[0]
            if column:
                rows.sort(key=lambda r: r[column])
        return [{c: r.get(c) for c in columns.split(",")} for r in rows][:limit]
