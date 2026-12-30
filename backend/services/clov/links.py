"""
backend/services/clov/links.py

"Show me where": the words of a document an answer rests on. Clov marks them in
its reply; only words that are really in that document become a link.
"""
from __future__ import annotations

import re
import unicodedata

from services.clov.sources import Source

MAX_LINKS = 4
_MIN_QUOTE = 12
_MAX_QUOTE = 200

#: What Clov is asked to write: [[2: the exact words]]
_MARK = re.compile(r"\s*\[\[\s*(\d+)\s*:\s*(.*?)\s*\]\]", re.DOTALL)
#: Any other double bracket it leaves behind, such as one cut short.
_LEFT = re.compile(r"\s*\[\[\s*\d+\s*:[^\]]*(?:\]\]?)?\s*$")

INSTRUCTIONS = (
    "\nWhen a statement rests on one of the documents above, end it with the exact words of "
    "that document that show it, as [[number: exact words]], with the document's number. Copy "
    "5 to 20 words in a row from it, unchanged. Use at most three, only for documents and "
    "never for the student's notes. Do not mention these marks.\n"
)


def _plain(text: str) -> str:
    """A text to compare: no case, no layout, no Markdown, plain quotes."""
    text = unicodedata.normalize("NFKC", text).lower()
    text = re.sub(r"[-\u00ad\u2010\u2011]\s*\n\s*", "", text)
    return " ".join(re.sub(r"[^\w%$+=<>/.]+", " ", text.replace("_", " ")).split())


def _clean(quote: str) -> str:
    """The words as they are shown and searched for."""
    return " ".join(re.sub(r"[*_`#|]+", " ", quote).split()).strip("\"“”' ")


def take(reply: str, sources: list[Source]) -> tuple[str, list[dict]]:
    """The reply without its marks, and the ones that hold."""
    links: list[dict] = []
    texts: dict[int, str] = {}
    for number, words in _MARK.findall(reply):
        at, quote = int(number) - 1, _clean(words)[:_MAX_QUOTE]
        if not (0 <= at < len(sources)) or sources[at].view != "original":
            continue
        if len(quote) < _MIN_QUOTE or len(links) >= MAX_LINKS:
            continue
        if _plain(quote) not in texts.setdefault(at, _plain(sources[at].whole)):
            continue
        link = {"document_id": sources[at].document_id, "name": sources[at].name, "quote": quote}
        if link not in links:
            links.append(link)
    return _LEFT.sub("", _MARK.sub("", reply)).strip(), links
