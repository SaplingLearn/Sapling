"""A cheap pre-flight over a PDF's streams, before anything parses them (P6-U2).

A PDF stream is stored compressed, and a few MB on the wire can name
gigabytes: a 3 MB file whose one page content stream (FlateDecode) inflates
to 3 GiB made pdfium abort the whole process. pypdf has its own per-stream
ceiling (75 MB); pdfium, and Docling's parser beside it, have none.

:func:`check_pdf_streams` walks the raw bytes for every ``stream`` keyword,
reads the filter chain from the dictionary in front of it, and decodes the
data INCREMENTALLY (``decompressobj().decompress(chunk, max_length)``) only to
count it, never holding more than about one chunk. It refuses, with
:class:`~services.image_safety.ImageTooLarge` (the routes' existing "too large
to scan" answer), a document with one stream past :data:`MAX_STREAM_DECODED`
or all of them past :data:`MAX_TOTAL_DECODED`, and an image declaring more
than :data:`MAX_DECLARED_IMAGE_PIXELS`.

It is a fast early refusal, deliberately not the guarantee. It reads the
bytes, not the object graph, so it cannot tell which streams a page uses, and
pdfium's cost per decoded byte depends on what the bytes say (measured: 2x
for blank content, ~22x for dense path operators; an image stream is decoded
only to its declared size, but the same stream named as a page's contents is
parsed in full). Any allowance that lets a real scanned document through
therefore leaves room for a page pdfium cannot afford, so every pdfium render
also runs in a memory-capped child process (``services/pdf_sandbox.py``).
What the pre-flight cannot measure (an encrypted stream, a filter it does not
know) it leaves to that sandbox rather than refusing the document.
"""
from __future__ import annotations

import base64
import bisect
import re
import zlib
from collections.abc import Callable, Iterator

from services.image_safety import ImageTooLarge

MiB = 1024 * 1024

#: Largest one stream may decode to. Legitimate streams measured under it: a
#: 300 dpi letter RGB page image is 25 MB, a 600 dpi one 101 MB, an 8000 x
#: 8000 RGB image (the 64 MP photo ceiling) 192 MB, and a text-heavy page's
#: content stream tens of KB. The 3 GiB bomb is 12x this.
MAX_STREAM_DECODED = 256 * MiB
#: Largest every stream together may decode to. Bounds the pre-flight's own
#: work (it inflates to count: ~1.5 s per GB, so ~6 s at worst) and the
#: amplification of a whole file. Measured: 40 pages of lossless 300 dpi
#: colour scans (a 20 MB file) decode to 963 MB, so this admits ~165 such
#: pages; JPEG scans decode to nothing here (their images are not inflated).
MAX_TOTAL_DECODED = 4096 * MiB
#: An image declaring more pixels than this is refused without decoding:
#: 16k x 16k. The largest real scan (600 dpi tabloid) is ~67 MP.
MAX_DECLARED_IMAGE_PIXELS = 256_000_000
#: Input the filters decoded in Python (LZW, RunLength, ASCIIHex, ASCII85)
#: may consume across the whole document. Their bombs are tiny (LZW reaches
#: ~1300:1 within 6 KB), so this bounds only the pre-flight's CPU.
SLOW_INPUT_LIMIT = 8 * MiB
_CHUNK = MiB
_WINDOW = 64 * 1024

#: pdfium skips to the end of the line after the keyword, so blanks may sit there.
_STREAM = re.compile(rb"stream[ \t\f\0]*(?:\r\n|\r|\n)")
_OBJ_HEADER = re.compile(rb"\d+\s+\d+\s+obj\b")
_NAME_ESCAPE = re.compile(rb"#([0-9A-Fa-f]{2})")
_FILTER = re.compile(rb"/Filter\s*(?:\[(?P<arr>[^\]]*)\]|/(?P<one>[^\s/\[\]<>(){}%]+))")
_NAME = re.compile(rb"/([^\s/\[\]<>(){}%]+)")
_INT = {k: re.compile(rb"/" + k + rb"\s+(\d{1,12})\b") for k in (b"Width", b"Height", b"EarlyChange")}
_IMAGE = re.compile(rb"/Subtype\s*/Image\b")
_NOT_HEX = re.compile(rb"[^0-9A-Fa-f]")
_NOT_A85 = re.compile(rb"[^!-uz]")

_ALIASES = {
    b"Fl": b"FlateDecode", b"AHx": b"ASCIIHexDecode", b"A85": b"ASCII85Decode",
    b"LZW": b"LZWDecode", b"RL": b"RunLengthDecode",
}


class _Over(Exception):
    pass


def check_pdf_streams(
    pdf_bytes: bytes,
    *,
    max_stream: int = MAX_STREAM_DECODED,
    max_total: int = MAX_TOTAL_DECODED,
) -> None:
    """Raise :class:`ImageTooLarge` when ``pdf_bytes`` holds a stream that
    decodes past ``max_stream``, streams that together decode past
    ``max_total``, or an image declaring more than
    :data:`MAX_DECLARED_IMAGE_PIXELS`. Never parses the document."""
    _Scan(pdf_bytes, max_stream, max_total).run()


class _Scan:
    def __init__(self, pdf: bytes, max_stream: int, max_total: int):
        self.pdf = pdf
        self.max_stream = max_stream
        self.max_total = max_total
        self.total = 0
        self.slow_left = SLOW_INPUT_LIMIT

    def run(self) -> None:
        # ONE pass (code review of #980): each `stream` keyword is examined
        # once, the search resumes after that stream's `endstream`, and the
        # dictionary lookup never reaches back past the previous stream. The
        # old loop re-scanned to the end of the file (and back through a
        # 64 KB window) for EVERY `stream` token, so a few hundred KB of
        # `stream\n` took minutes of CPU before any limit applied.
        view = memoryview(self.pdf)
        headers = [m.end() for m in _OBJ_HEADER.finditer(self.pdf)]
        pos = floor = 0
        while (match := _STREAM.search(self.pdf, pos)) is not None:
            start = match.start()
            if self.pdf[max(0, start - 3):start] == b"end":
                pos = match.end()
                continue
            head = _dictionary_before(self.pdf, start, headers, floor)
            _check_declared_pixels(head)
            end = self.pdf.find(b"endstream", match.end())
            raw = view[match.end():end if end >= 0 else len(self.pdf)]
            budget = min(self.max_stream, self.max_total - self.total)
            try:
                self.total += self._decoded_size(raw, head, budget)
            except _Over:
                if budget < self.max_stream:
                    raise ImageTooLarge(
                        f"the PDF's streams decode to more than {self.max_total // MiB} MB"
                    ) from None
                raise ImageTooLarge(
                    f"a PDF stream decodes to more than {self.max_stream // MiB} MB"
                ) from None
            if end < 0:
                return  # the last stream ran to the end of the file
            pos = floor = end + len(b"endstream")

    def _decoded_size(self, raw: memoryview, head: bytes, budget: int) -> int:
        """What the stream's filter chain decodes ``raw`` to, raising
        :class:`_Over` past ``budget``. Data no filter expands (none, or an
        image codec first) counts as nothing: it is already in the file."""
        stages = self._stages(raw, head)
        if not stages:
            return 0
        source: Iterator[bytes] = _chunks(raw)
        for stage in stages:
            source = _capped(stage(source), budget)
        return sum(len(chunk) for chunk in source)

    def _stages(self, raw: memoryview, head: bytes) -> list[Callable[[Iterator[bytes]], Iterator[bytes]]]:
        filters = _filters(head)
        if filters is None:
            # No direct /Filter (absent, or an indirect reference): count what
            # a zlib header says is there, and again while the output still
            # starts like zlib (a chain hidden behind the reference).
            return [_flate_if_zlib] * 4 if _looks_zlib(raw[:2]) else []
        stages: list[Callable[[Iterator[bytes]], Iterator[bytes]]] = []
        for name in filters:
            if name == b"FlateDecode":
                stages.append(_flate)
            elif name == b"LZWDecode":
                early = _int(head, b"EarlyChange")
                stages.append(lambda src, e=(1 if early is None else early): _lzw(self._slow(src), e))
            elif name in _SLOW_DECODERS:
                decode = _SLOW_DECODERS[name]
                stages.append(lambda src, d=decode: d(self._slow(src)))
            else:
                # An image codec (DCT, JPX, JBIG2, CCITT: decoded only to the
                # image's declared size), Crypt, or a name pdfium would not
                # know: measured up to here, the rest is the sandbox's.
                break
        return stages

    def _slow(self, source: Iterator[bytes]) -> Iterator[bytes]:
        for chunk in source:
            if len(chunk) > self.slow_left:
                return
            self.slow_left -= len(chunk)
            yield chunk


def _dictionary_before(pdf: bytes, stream_at: int, headers: list[int], floor: int = 0) -> bytes:
    """The text between the object header and ``stream``, names unescaped
    (``/Fl#61teDecode`` is ``/FlateDecode`` to pdfium).

    ``headers`` are the end offsets of every ``N N obj`` header, found once
    for the whole file; ``floor`` is where the previous stream ended, which
    a dictionary can never reach back past. Both keep the scan linear."""
    lo = max(floor, stream_at - _WINDOW)
    i = bisect.bisect_right(headers, stream_at) - 1
    start = headers[i] if i >= 0 and headers[i] >= lo else lo
    return _NAME_ESCAPE.sub(lambda m: bytes([int(m.group(1), 16)]), pdf[start:stream_at])


def _check_declared_pixels(head: bytes) -> None:
    if not _IMAGE.search(head):
        return
    w, h = _int(head, b"Width"), _int(head, b"Height")
    if w is not None and h is not None and w * h > MAX_DECLARED_IMAGE_PIXELS:
        raise ImageTooLarge(f"a PDF image declares {w}x{h} pixels")


def _int(head: bytes, key: bytes) -> int | None:
    m = _INT[key].search(head)
    return int(m.group(1)) if m else None


def _filters(head: bytes) -> list[bytes] | None:
    """The declared chain, or None when there is no direct ``/Filter``."""
    m = _FILTER.search(head)
    if not m:
        return None
    names = _NAME.findall(m.group("arr")) if m.group("arr") is not None else [m.group("one")]
    return [_ALIASES.get(n, n) for n in names]


def _chunks(raw: memoryview) -> Iterator[bytes]:
    for i in range(0, len(raw), _CHUNK):
        yield bytes(raw[i:i + _CHUNK])


def _capped(source: Iterator[bytes], budget: int) -> Iterator[bytes]:
    n = 0
    for chunk in source:
        n += len(chunk)
        if n > budget:
            raise _Over
        yield chunk


def _looks_zlib(head) -> bool:
    if len(head) < 2:
        return False
    cmf, flg = head[0], head[1]
    return cmf & 0x0F == 8 and cmf >> 4 <= 7 and (cmf * 256 + flg) % 31 == 0


def _flate(source: Iterator[bytes]) -> Iterator[bytes]:
    d = zlib.decompressobj()
    try:
        for chunk in source:
            out = d.decompress(chunk, _CHUNK)
            while True:
                if out:
                    yield out
                # AUD-P5-10: the stream's end is an exit of its own. Some
                # CPython 3.13 patch releases keep the bytes after the end
                # of the zlib data as `unconsumed_tail` for ever.
                if d.eof or not d.unconsumed_tail:
                    break
                out = d.decompress(d.unconsumed_tail, _CHUNK)
            if d.eof:
                return
    except zlib.error:
        return  # pdfium stops at the damage too; what decoded so far counts


def _flate_if_zlib(source: Iterator[bytes]) -> Iterator[bytes]:
    """Inflate data that starts like zlib; pass anything else through."""
    first = next(source, b"")
    rest = _prepend(first, source)
    yield from _flate(rest) if _looks_zlib(first[:2]) else rest


def _prepend(first: bytes, rest: Iterator[bytes]) -> Iterator[bytes]:
    yield first
    yield from rest


def _ascii_hex(source: Iterator[bytes]) -> Iterator[bytes]:
    pending = b""
    for chunk in source:
        end = chunk.find(b">")
        text = pending + _NOT_HEX.sub(b"", chunk if end < 0 else chunk[:end])
        cut = len(text) - len(text) % 2
        pending = text[cut:]
        yield bytes.fromhex(text[:cut].decode())
        if end >= 0:
            break
    if pending:
        yield b"\0"


def _ascii85(source: Iterator[bytes]) -> Iterator[bytes]:
    pending = b""
    for chunk in source:
        end = chunk.find(b"~")
        text = pending + _NOT_A85.sub(b"", chunk if end < 0 else chunk[:end]).replace(b"z", b"!!!!!")
        cut = len(text) if end >= 0 else len(text) - len(text) % 5
        pending = text[cut:]
        try:
            yield base64.a85decode(text[:cut])
        except ValueError:
            return
        if end >= 0:
            return


def _run_length(source: Iterator[bytes]) -> Iterator[bytes]:
    buf = b""
    for chunk in source:
        buf += chunk
        out = bytearray()
        i = 0
        while i < len(buf):
            n = buf[i]
            if n == 128:
                yield bytes(out)
                return
            step = 2 + n if n < 128 else 2
            if i + step > len(buf):
                break
            out += buf[i + 1:i + step] if n < 128 else buf[i + 1:i + 2] * (257 - n)
            i += step
            if len(out) >= _CHUNK:
                yield bytes(out)
                out = bytearray()
        buf = buf[i:]
        yield bytes(out)


def _lzw(source: Iterator[bytes], early: int) -> Iterator[bytes]:
    """PDF's LZW (MSB first, 9-12 bit codes, 256 = clear, 257 = end)."""
    table = [bytes([i]) for i in range(256)] + [b"", b""]
    width, bits, nbits, prev = 9, 0, 0, b""
    out = bytearray()
    for chunk in source:
        for byte in chunk:
            bits, nbits = (bits << 8) | byte, nbits + 8
            while nbits >= width:
                nbits -= width
                code = (bits >> nbits) & ((1 << width) - 1)
                bits &= (1 << nbits) - 1
                if code == 256:
                    del table[258:]
                    width, prev = 9, b""
                    continue
                if code == 257 or code > len(table) or (code == len(table) and not prev):
                    yield bytes(out)
                    return
                entry = table[code] if code < len(table) else prev + prev[:1]
                if prev and len(table) < 4096:
                    table.append(prev + entry[:1])
                out += entry
                prev = entry
                if len(table) + early >= (1 << width) and width < 12:
                    width += 1
                if len(out) >= _CHUNK:
                    yield bytes(out)
                    out = bytearray()
    yield bytes(out)


_SLOW_DECODERS: dict[bytes, Callable[[Iterator[bytes]], Iterator[bytes]]] = {
    b"ASCIIHexDecode": _ascii_hex,
    b"ASCII85Decode": _ascii85,
    b"RunLengthDecode": _run_length,
}
