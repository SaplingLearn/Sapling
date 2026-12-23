"""Bounds on what an uploaded zip (an .apkg, .docx, .pptx, .xlsx) may expand to.

Every one of those formats is a zip, and every parser we hand them to
(``zipfile``, mammoth, python-pptx, openpyxl) inflates members without a size
limit of its own. A few MB of upload can name gigabytes of deflated zeros, so
the central directory is checked BEFORE any parser runs: the declared
uncompressed sizes are summed and the entry count is capped.

The declared size is a bound worth trusting: ``zipfile`` stops a member's
stream at its declared ``file_size`` (and fails its CRC past it), so no reader
built on ``zipfile`` ever inflates more than this check admitted.
"""
from __future__ import annotations

import io
import posixpath
import re
import zipfile
import zlib
from collections.abc import Iterator
from contextlib import contextmanager
from urllib.parse import unquote
from xml.parsers import expat

#: Default ceiling on the uncompressed total of one archive. A dense lecture
#: deck with images expands to tens of MB; 200 MB is far past any real file.
MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024
#: Default ceiling on members. A big Office file or Anki deck with media has
#: a few thousand; past this the central directory itself is the attack.
MAX_ENTRIES = 10_000


class ArchiveTooLarge(ValueError):
    """The archive would expand past a bound. A ValueError so the parsers'
    existing "bad file" handling answers it as a 4xx, not a 500."""


def check_zip_bounds(
    source: bytes | zipfile.ZipFile,
    *,
    max_uncompressed: int = MAX_UNCOMPRESSED_BYTES,
    max_entries: int = MAX_ENTRIES,
) -> None:
    """Raise :class:`ArchiveTooLarge` when ``source`` has more than
    ``max_entries`` members or their declared sizes sum past
    ``max_uncompressed``. Bytes that are not a zip at all pass: the caller's
    own parser reports that in its own words."""
    if isinstance(source, zipfile.ZipFile):
        _check(source, max_uncompressed, max_entries)
        return
    try:
        zf = zipfile.ZipFile(io.BytesIO(source))
    except (zipfile.BadZipFile, ValueError, OSError):
        return
    with zf:
        _check(zf, max_uncompressed, max_entries)


def _check(zf: zipfile.ZipFile, max_uncompressed: int, max_entries: int) -> None:
    infos = zf.infolist()
    if len(infos) > max_entries:
        raise ArchiveTooLarge(f"The file has too many parts (over {max_entries}).")
    total = 0
    for info in infos:
        total += max(0, info.file_size)
        if total > max_uncompressed:
            raise ArchiveTooLarge(
                f"The file expands to more than {max_uncompressed // (1024 * 1024)} MB."
            )


# ── Office XML (P6-U1) ───────────────────────────────────────────────────────
#
# The zip bound above caps BYTES, but an Office parser's memory follows the
# number of XML elements: mammoth builds a minidom tree at ~1 KB per tag
# (measured: 4 MB of `<w:p/>` -> 0.66 GB, 16 MB -> 2.5 GB, 32 MB -> MemoryError
# at a 4 GiB cap; a 179 KB .docx can hold 60 MB of it), python-pptx's lxml
# tree ~0.35 KB per tag. So every XML part is streamed out of the archive
# before the parser sees it, counting its markup ('<') and bytes.

#: Markup a document's XML may hold across all its parts. mammoth needs
#: ~1 KB per tag, so this bounds it near 0.5 GB and ~8 s. Real files are far
#: under (counted in tests/test_parser_bombs.py's legit samples).
MAX_XML_MARKUP = 500_000
#: The same ~0.5 GB memory bound for a .pptx: python-pptx's lxml tree needs
#: ~0.35 KB per tag, so a deck may carry ~2.8x mammoth's markup. With the
#: docx figure, long real decks were refused (code review of #980).
MAX_PPTX_MARKUP = 1_400_000
#: The same bound for an .xlsx read by document extraction: openpyxl's
#: read-only mode streams each sheet (iterparse), so a workbook's cost per tag
#: is below python-pptx's; a real grade or data sheet runs to many thousands
#: of cells at ~3 tags each.
MAX_XLSX_MARKUP = 1_400_000
#: Bytes a document's XML may inflate to across all its parts (text without
#: markup is cheap per byte, but not free).
MAX_XML_BYTES = 64 * 1024 * 1024
_XML_CHUNK = 1024 * 1024
#: Parts that START like these are media or embedded files, never parsed as
#: XML by mammoth/python-pptx/openpyxl, so their bytes are not counted.
_BINARY_MAGIC = (
    b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"BM", b"II*\x00", b"MM\x00*",
    b"\x01\x00\x00\x00", b"\xd7\xcd\xc6\x9a", b"PK\x03\x04", b"\xd0\xcf\x11\xe0",
    b"%PDF", b"\x00\x01\x00\x00", b"OTTO", b"wOFF", b"wOF2", b"RIFF", b"ID3",
    b"OggS", b"fLaC",
)
#: XML encodings no Office writer emits and expat/libxml2 still read, in
#: which '<' is not the byte 0x3C (UCS-4, EBCDIC): refused, not counted.
_FOREIGN_XML = (b"\x00\x00\x00<", b"<\x00\x00\x00", b"\x00\x00\xfe\xff", b"\xff\xfe\x00\x00",
                b"\x4c\x6f\xa7\x94")
_UTF16_XML = re.compile(rb"^(?:\xff\xfe|\xfe\xff)|^(?:[ \t\r\n]\x00)*<\x00|^(?:\x00[ \t\r\n])*\x00<")
#: Media parts (``word/media/``, ``ppt/media/``, ``xl/media/``) and SVG images
#: are copied through untouched by the parsers when a relationship names them
#: as media, and an SVG from a design tool often carries `<!DOCTYPE svg ...>`,
#: which would otherwise refuse a normal deck with a logo (code review of
#: #980). They are skipped ONLY then: a part any other relationship names
#: (``officeDocument``, styles, footnotes, a slide …) is what the parser reads
#: as XML wherever it lives, so it is counted (AUD-P5-07), and so is every
#: ``.rels`` part, which is how the parsers find the rest.
_MEDIA_PART = re.compile(r"(?:^|/)media/|\.svg$", re.IGNORECASE)
#: Relationship types (the last segment of the Type URI) whose target a
#: parser keeps as bytes: images and other media, embedded objects, fonts,
#: thumbnails, hyperlinks.
_MEDIA_RELATIONSHIPS = frozenset({
    "image", "media", "video", "audio", "oleobject", "package", "font",
    "thumbnail", "hdphoto", "hyperlink", "embeddedfont", "wdpimage",
})
#: Most bytes one ``.rels`` part may hold for this check to read it. A real
#: one is a few KB; a slide-heavy deck's presentation.xml.rels tens of KB.
_MAX_RELS_BYTES = 4 * 1024 * 1024
#: A DTD: OOXML never has one, and its entities expand past any byte count.
_DOCTYPE = re.compile(rb"<\x00?!\x00?D")


def check_office_xml(
    source: bytes,
    *,
    max_uncompressed: int = MAX_UNCOMPRESSED_BYTES,
    max_markup: int = MAX_XML_MARKUP,
    max_xml_bytes: int = MAX_XML_BYTES,
) -> None:
    """:func:`check_zip_bounds`, then every part that is XML streamed out of
    the archive (so a member's ``file_size`` is verified, not trusted): raise
    :class:`ArchiveTooLarge` past ``max_markup`` tags or ``max_xml_bytes``
    bytes of XML in all, for a DTD, or for a part whose data does not match
    its directory entry. Bytes that are not a zip pass, as above."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(source))
    except (zipfile.BadZipFile, ValueError, OSError):
        return
    with zf:
        _check(zf, max_uncompressed, MAX_ENTRIES)
        parsed = _parts_named_for_parsing(zf)
        budget = _XmlBudget(max_markup, max_xml_bytes)
        for info in zf.infolist():
            if info.is_dir() or _skippable(info.filename, parsed):
                continue
            with _reading(info):
                with zf.open(info) as part:
                    budget.read_part(part)


def _skippable(name: str, parsed: set[str]) -> bool:
    lower = name.lower()
    return (bool(_MEDIA_PART.search(name)) and not lower.endswith(".rels")
            and lower not in parsed)


_DAMAGE = (zipfile.BadZipFile, EOFError, RuntimeError, NotImplementedError, zlib.error, OSError)


@contextmanager
def _reading(info: zipfile.ZipInfo) -> Iterator[None]:
    """Turn a damaged member into :class:`ArchiveTooLarge`, naming it."""
    try:
        yield
    except _DAMAGE as e:
        raise ArchiveTooLarge(f"The file is damaged ({info.filename}).") from e


def _parts_named_for_parsing(zf: zipfile.ZipFile) -> set[str]:
    """Lower-cased names of every part a ``.rels`` part names with a
    relationship that is not media (AUD-P5-07): the package's main document
    (``_rels/.rels``) and everything a part's own relationships hand its
    parser (styles, numbering, footnotes, comments, slides, sheets).

    Each ``.rels`` part is read with expat after the same refusals as the
    budget (a foreign encoding, a DTD), so a relationship cannot hide from
    this read in a form the parser would still follow."""
    parsed: set[str] = set()
    for info in zf.infolist():
        name = info.filename
        if info.is_dir() or not name.lower().endswith(".rels"):
            continue
        if info.file_size > _MAX_RELS_BYTES:
            raise ArchiveTooLarge(f"The file's relationships are too large ({name}).")
        with _reading(info):
            with zf.open(info) as part:
                data = part.read(_MAX_RELS_BYTES + 1)
        if len(data) > _MAX_RELS_BYTES:
            raise ArchiveTooLarge(f"The file's relationships are too large ({name}).")
        base = _rels_base(name)
        for rel_type, target, mode in _relationships(name, data):
            if mode.lower() == "external" or rel_type.rsplit("/", 1)[-1].lower() in _MEDIA_RELATIONSHIPS:
                continue
            parsed.add(_resolve(base, target).lower())
    return parsed


def _rels_base(rels_name: str) -> str:
    """The folder a ``.rels`` part's relative targets resolve against:
    ``word/_rels/document.xml.rels`` -> ``word``; ``_rels/.rels`` -> ``""``."""
    folder = posixpath.dirname(rels_name)
    if posixpath.basename(folder) == "_rels":
        return posixpath.dirname(folder)
    return folder


def _resolve(base: str, target: str) -> str:
    target = unquote(target.split("#", 1)[0])
    path = target.lstrip("/") if target.startswith("/") else posixpath.join(base, target)
    return posixpath.normpath(path).lstrip("/")


def _relationships(name: str, data: bytes) -> list[tuple[str, str, str]]:
    if not data.strip():
        return []
    _is_xml(data[:_XML_CHUNK])  # refuses UCS-4/EBCDIC, as for every part
    if _DOCTYPE.search(data):
        raise ArchiveTooLarge("The file declares a DTD, which Office files never do.")
    found: list[tuple[str, str, str]] = []

    def start(element: str, attrs: dict[str, str]) -> None:
        if element.rpartition(" ")[2] == "Relationship":
            found.append((attrs.get("Type", ""), attrs.get("Target", ""), attrs.get("TargetMode", "")))

    def refuse(*_args):
        raise ArchiveTooLarge("The file declares a DTD, which Office files never do.")

    p = expat.ParserCreate(namespace_separator=" ")
    p.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    p.StartElementHandler = start
    p.StartDoctypeDeclHandler = refuse
    p.EntityDeclHandler = refuse
    p.SkippedEntityHandler = refuse
    p.ExternalEntityRefHandler = refuse
    try:
        p.Parse(data, True)
    except expat.ExpatError as e:
        raise ArchiveTooLarge(f"The file is damaged ({name}).") from e
    return found


class _XmlBudget:
    def __init__(self, max_markup: int, max_bytes: int):
        self.markup_left = max_markup
        self.bytes_left = max_bytes
        self.max_markup = max_markup
        self.max_bytes = max_bytes

    def read_part(self, part) -> None:
        chunk = part.read(_XML_CHUNK)
        if not _is_xml(chunk):
            return  # media or an embedded file: no parser reads it as XML
        tail = b""
        while chunk:
            self.markup_left -= chunk.count(b"<")
            self.bytes_left -= len(chunk)
            if self.markup_left < 0:
                raise ArchiveTooLarge(
                    f"The file's text has too much markup (over {self.max_markup:,} tags).")
            if self.bytes_left < 0:
                raise ArchiveTooLarge(
                    f"The file's text expands past {self.max_bytes // (1024 * 1024)} MB.")
            if _DOCTYPE.search(tail + chunk[:16]) or _DOCTYPE.search(chunk):
                raise ArchiveTooLarge("The file declares a DTD, which Office files never do.")
            tail = chunk[-8:]
            chunk = part.read(_XML_CHUNK)


def _is_xml(head: bytes) -> bool:
    """Whether a parser would read a part starting with ``head`` as XML
    (UTF-8 or UTF-16, the encodings OOXML allows). A part that starts with
    whitespace only is counted too: the markup may follow it."""
    if head[4:8] == b"ftyp":  # MP4/MOV: its box size can read as UCS-4 '<'
        return False
    if head.startswith(_FOREIGN_XML):
        raise ArchiveTooLarge("The file's text uses an encoding Office never writes.")
    if head.startswith(_BINARY_MAGIC):
        return False
    text = head[3:] if head.startswith(b"\xef\xbb\xbf") else head
    stripped = text.lstrip(b" \t\r\n")
    return not stripped or stripped.startswith(b"<") or bool(_UTF16_XML.match(text))
