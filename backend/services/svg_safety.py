"""What an SVG icon may hold (AUD-P5-01, -02, -03): parse it, then allowlist.

Achievement icons are stored in the PUBLIC avatars bucket as
``image/svg+xml``. The app draws them through ``<image href>``, where nothing
in them runs, but opening the object URL directly renders the file as a
document, where script runs and CSS fetches. The byte-pattern blocklist this
replaced was passed three ways in the 12-03 audit: a namespace prefix
(``<s:script>``, XHTML ``<h:meta>``), an encoding (UTF-16, an ISO-2022-JP
escape inside ``<script>``) and CSS (``@import``, ``url(https://…)``).

So the file is read the way a browser reads it, and judged on what it means:

1. **Decode.** The encoding comes from the BOM, else XML's own sniffing of the
   first bytes (UTF-16/32 with no BOM), else the XML declaration. Only UTF-8
   (and US-ASCII), UTF-16 and UTF-32 are decoded, strictly; any other label
   (ISO-2022-JP, Shift_JIS, windows-1252 …) is refused, because a browser and
   Python can disagree on what its bytes say. ``validate_icon`` then keeps
   only UTF-8: the others are decoded here only so the check can see into
   them.
2. **Parse** with expat, namespaces resolved, no DTD: a DOCTYPE is admitted
   only as the SVG 1.x public identifier with no internal subset (what design
   tools write); entity, element and attribute declarations, unknown entity
   references and processing instructions (``xml-stylesheet``) are refused.
3. **Allowlist.** Every element must be an SVG element on the list below (no
   ``script``, ``foreignObject``, ``a``, …) or sit in an editor's metadata
   namespace (Inkscape, Sodipodi, RDF, Dublin Core, Creative Commons, Adobe),
   which a browser renders as nothing. Every attribute must be a known SVG
   attribute (or ``data-*``/``aria-*``), ``xlink:href``/``xml:space``-style, or
   an editor's. No ``on…`` attribute anywhere. An ``href`` points inside the
   icon (``#id``) or at an inline PNG/JPEG/GIF/WebP. CSS (``<style>``, a
   ``style`` attribute, and every other attribute value, since presentation
   attributes are CSS) may use no escapes, no at-rule but ``@media`` and
   ``@keyframes``, no function off a short list, and ``url()`` only to
   ``#id``.

Anything this cannot decide is refused: the cost of a false refusal is an
admin re-exporting an icon; the cost of a false pass is script on the Storage
origin. :func:`inspect_svg` raises :class:`SvgRefused`; ``kind`` says why:

* ``active``: it can run or fetch something, or it cannot be read well enough
  to say it cannot (bad encoding, not well-formed XML, a DTD).
* ``shape``: harmless, but the root is not an SVG ``<svg>`` element.
"""
from __future__ import annotations

import codecs
import re
from dataclasses import dataclass
from xml.parsers import expat

SVG_NS = "http://www.w3.org/2000/svg"
XLINK_NS = "http://www.w3.org/1999/xlink"
XML_NS = "http://www.w3.org/XML/1998/namespace"

#: Editors' metadata namespaces. A browser builds a plain element for these
#: and renders nothing; their contents are still checked like any other.
_INERT_NS = frozenset({
    "http://www.inkscape.org/namespaces/inkscape",
    "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd",
    "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    "http://purl.org/dc/elements/1.1/",
    "http://creativecommons.org/ns#",
    "http://web.resource.org/cc/",
})
_INERT_NS_PREFIX = ("http://ns.adobe.com/",)

_SVG_ELEMENTS = frozenset("""
svg g defs symbol use title desc metadata switch view style image
path rect circle ellipse line polyline polygon text tspan textPath
linearGradient radialGradient stop pattern clipPath mask marker
filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix
feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood
feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode
feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile
feTurbulence
animate animateTransform animateMotion set mpath
""".split())

#: Attributes in no namespace that an SVG element may carry. Presentation
#: attributes are listed with the rest; their values are checked as CSS.
_SVG_ATTRS = frozenset("""
id class style lang tabindex version baseProfile focusable role title media
x y width height viewBox preserveAspectRatio zoomAndPan viewTarget transform
d pathLength points x1 y1 x2 y2 cx cy r rx ry fx fy fr dx dy rotate
textLength lengthAdjust startOffset method spacing side href
gradientUnits gradientTransform spreadMethod offset
patternUnits patternContentUnits patternTransform clipPathUnits maskUnits
maskContentUnits markerUnits markerWidth markerHeight refX refY orient
filterUnits primitiveUnits result in in2 mode type values operator k1 k2 k3 k4
stdDeviation edgeMode kernelMatrix order divisor bias targetX targetY
kernelUnitLength preserveAlpha surfaceScale diffuseConstant specularConstant
specularExponent azimuth elevation z pointsAtX pointsAtY pointsAtZ
limitingConeAngle scale xChannelSelector yChannelSelector baseFrequency
numOctaves seed stitchTiles radius tableValues slope intercept amplitude
exponent
attributeName attributeType begin dur end min max restart repeatCount
repeatDur calcMode keyTimes keySplines keyPoints from to by additive
accumulate path origin
requiredFeatures requiredExtensions systemLanguage
alignment-baseline baseline-shift clip clip-path clip-rule color
color-interpolation color-interpolation-filters color-profile color-rendering
cursor direction display dominant-baseline enable-background fill
fill-opacity fill-rule filter flood-color flood-opacity font-family font-size
font-size-adjust font-stretch font-style font-variant font-weight
glyph-orientation-horizontal glyph-orientation-vertical image-rendering
isolation kerning letter-spacing lighting-color marker marker-end marker-mid
marker-start mask mask-type mix-blend-mode opacity overflow paint-order
pointer-events shape-rendering solid-color solid-opacity stop-color
stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap
stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor
text-decoration text-rendering transform-origin unicode-bidi vector-effect
visibility white-space word-spacing writing-mode
""".split())
_XLINK_ATTRS = frozenset({"href", "title", "type", "role"})
_XML_ATTRS = frozenset({"space", "lang"})

#: CSS functions a value may call. None of them loads anything; ``url()`` is
#: on the list but its target is checked separately. Pseudo-class functions
#: (``:not(``, ``:nth-child(``) appear here because a selector uses them.
_CSS_FUNCTIONS = frozenset("""
url rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix var calc min max
clamp translate translatex translatey translatez translate3d rotate rotatex
rotatey rotatez rotate3d scale scalex scaley scalez scale3d matrix matrix3d
skew skewx skewy perspective cubic-bezier steps linear drop-shadow blur
brightness contrast grayscale hue-rotate invert opacity saturate sepia
not is where has nth-child nth-of-type nth-last-child nth-last-of-type lang dir
""".split())
_CSS_AT_RULES = frozenset({"media", "keyframes", "-webkit-keyframes"})

_MAX_ELEMENTS = 20_000

_BOMS = (
    (codecs.BOM_UTF32_LE, "utf-32-le"), (codecs.BOM_UTF32_BE, "utf-32-be"),
    (codecs.BOM_UTF8, "utf-8"),
    (codecs.BOM_UTF16_LE, "utf-16-le"), (codecs.BOM_UTF16_BE, "utf-16-be"),
)
#: Encoding labels that are decoded, by family. Every other label is refused.
_LABELS = {
    "utf-8": "utf-8", "utf8": "utf-8", "us-ascii": "ascii", "ascii": "ascii",
    "utf-16": "utf-16", "utf-16le": "utf-16", "utf-16be": "utf-16",
    "utf-32": "utf-32", "utf-32le": "utf-32", "utf-32be": "utf-32",
}
_XML_DECL = re.compile(
    r"<\?xml\s+version\s*=\s*([\"'])1\.[0-9]\1"
    r"(?:\s+encoding\s*=\s*([\"'])([A-Za-z][A-Za-z0-9._-]*)\2)?"
    r"(?:\s+standalone\s*=\s*([\"'])(?:yes|no)\4)?\s*\?>"
)
_STANDARD_PUBLIC_ID = re.compile(r"-//W3C//DTD SVG 1\.[01](?: Basic| Tiny)?//EN")
_STANDARD_SYSTEM_ID = re.compile(r"http://www\.w3\.org/Graphics/SVG/1\.[01]/DTD/svg[0-9a-z-]*\.dtd")
#: A numeric character reference. Only ones naming a NON-ASCII character
#: (an em dash in a title) are allowed: an ASCII one can spell a scheme or a
#: handler name in a way a reader of the bytes does not see.
_CHAR_REF = re.compile(r"&#(x[0-9a-fA-F]+|[0-9]+)?(;?)")
_URL_SCHEME_JUNK = re.compile(r"[\x00-\x20]")
_RASTER_DATA_URL = re.compile(r"data:image/(?:png|jpeg|gif|webp)[;,]", re.IGNORECASE)
_CSS_COMMENT = re.compile(r"/\*.*?\*/", re.DOTALL)
_CSS_AT = re.compile(r"@(-?[A-Za-z_][\w-]*)?")
_CSS_CALL = re.compile(r"(?<![\w-])(-?[A-Za-z_][\w-]*)\(")
_CSS_URL = re.compile(r"url\(\s*(?:\"([^\"]*)\"|'([^']*)'|([^\s)\"']*))\s*\)", re.IGNORECASE)
_SCRIPT_SCHEMES = ("javascript:", "vbscript:", "data:")


class SvgRefused(ValueError):
    """The SVG may not be stored. ``kind`` is ``active`` or ``shape``."""

    def __init__(self, kind: str, reason: str):
        super().__init__(reason)
        self.kind = kind
        self.reason = reason


@dataclass(frozen=True)
class SvgInfo:
    """What a file that passed looks like: its encoding family (``utf-8``
    covers US-ASCII) and the root ``viewBox`` as written (or None)."""

    encoding: str
    view_box: str | None


def _active(reason: str) -> SvgRefused:
    return SvgRefused("active", reason)


def inspect_svg(data: bytes) -> SvgInfo:
    """Decode, parse and check ``data``; raise :class:`SvgRefused`."""
    encoding, text = _decode(data)
    _check_char_refs(text)
    check = _Checker()
    check.run(text)
    if not check.root_is_svg:
        raise SvgRefused("shape", "the root element is not an SVG <svg> element")
    return SvgInfo(encoding="utf-8" if encoding == "ascii" else encoding, view_box=check.view_box)


# ── decoding ────────────────────────────────────────────────────────────────


def _sniff(data: bytes) -> tuple[str | None, int]:
    """(codec, BOM length) from the BOM, else XML's sniffing of the first
    four bytes (appendix F of the XML spec), else (None, 0)."""
    for bom, codec in _BOMS:
        if data.startswith(bom):
            return codec, len(bom)
    head = data[:4]
    if len(head) == 4:
        if head[:3] == b"\0\0\0" and head[3]:
            return "utf-32-be", 0
        if head[0] and head[1:] == b"\0\0\0":
            return "utf-32-le", 0
        if head[0] == 0 and head[1] and head[2] == 0 and head[3]:
            return "utf-16-be", 0
        if head[0] and head[1] == 0 and head[2] and head[3] == 0:
            return "utf-16-le", 0
    return None, 0


def _decode(data: bytes) -> tuple[str, str]:
    """(family, text without BOM or XML declaration)."""
    codec, skip = _sniff(data)
    try:
        text = data[skip:].decode(codec or "utf-8", errors="strict")
    except (UnicodeDecodeError, LookupError):
        raise _active("the file is not valid UTF-8, UTF-16 or UTF-32") from None
    family = (codec or "utf-8").split("-le")[0].split("-be")[0]
    if text.startswith("<?xml"):
        decl = _XML_DECL.match(text)
        if not decl:
            raise _active("the XML declaration is malformed")
        label = decl.group(3)
        if label is not None:
            declared = _LABELS.get(label.lower().replace("_", "-"))
            if declared is None:
                raise _active(f"the file declares the {label} encoding")
            if declared == "ascii":
                if family != "utf-8" or not text.isascii():
                    raise _active("the file is declared US-ASCII but is not")
                family = "ascii"
            elif declared != family:
                raise _active(f"the file declares {label} but is encoded as {family}")
        elif family != "utf-8":
            # XML requires a BOM or a declaration naming UTF-16/32.
            if not skip:
                raise _active("the file's encoding cannot be told from its start")
        text = text[decl.end():]
    elif family != "utf-8" and not skip:
        raise _active("the file's encoding cannot be told from its start")
    return family, text


def _check_char_refs(text: str) -> None:
    for m in _CHAR_REF.finditer(text):
        digits, semi = m.group(1), m.group(2)
        if not digits or not semi or len(digits) > 8:
            raise _active("a malformed character reference")
        code = int(digits[1:], 16) if digits[:1] in ("x", "X") else int(digits)
        if code < 0x80:
            raise _active("a character reference to an ASCII character")


# ── parsing ─────────────────────────────────────────────────────────────────


class _Checker:
    def __init__(self):
        self.stack: list[tuple[str, str]] = []
        self.style_text: list[str] = []
        self.elements = 0
        self.root_is_svg = False
        self.view_box: str | None = None

    def run(self, text: str) -> None:
        p = expat.ParserCreate(encoding="UTF-8", namespace_separator=" ")
        p.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
        p.buffer_text = True
        p.StartElementHandler = self._start
        p.EndElementHandler = self._end
        p.CharacterDataHandler = self._text
        p.StartDoctypeDeclHandler = self._doctype
        p.ProcessingInstructionHandler = _refuse("a processing instruction (such as xml-stylesheet)")
        p.EntityDeclHandler = _refuse("an entity declaration")
        p.UnparsedEntityDeclHandler = _refuse("an entity declaration")
        p.NotationDeclHandler = _refuse("a notation declaration")
        p.ElementDeclHandler = _refuse("an element declaration")
        p.AttlistDeclHandler = _refuse("an attribute declaration")
        p.SkippedEntityHandler = _refuse("a reference to an undeclared entity")
        p.ExternalEntityRefHandler = _refuse("an external entity")
        try:
            p.Parse(text.encode("utf-8"), True)
        except expat.ExpatError as e:
            raise _active(f"the file is not well-formed XML ({expat.ErrorString(e.code)})") from None

    def _doctype(self, name, system_id, public_id, has_internal_subset) -> None:
        if (name != "svg" or has_internal_subset
                or not _STANDARD_PUBLIC_ID.fullmatch(public_id or "")
                or not _STANDARD_SYSTEM_ID.fullmatch(system_id or "")):
            raise _active("a DOCTYPE other than the standard SVG 1.x one")

    def _start(self, name: str, attrs: dict[str, str]) -> None:
        self.elements += 1
        if self.elements > _MAX_ELEMENTS:
            raise _active(f"more than {_MAX_ELEMENTS:,} elements")
        ns, _, local = name.rpartition(" ")
        is_root = not self.stack
        if is_root:
            self.root_is_svg = ns == SVG_NS and local == "svg"
            if self.root_is_svg:
                self.view_box = attrs.get("viewBox")
        if ns == SVG_NS:
            if local not in _SVG_ELEMENTS:
                raise _active(f"the <{local}> element")
            inert = False
        elif _is_inert(ns):
            inert = True
        elif is_root and not ns and local == "svg":
            inert = True  # a namespace-less <svg>: refused as "shape", still scanned
        else:
            raise _active(f"an element in the namespace {ns or '(none)'!r}")
        for key, value in attrs.items():
            _check_attribute(key, value, element=local, inert=inert)
        self.stack.append((ns, local))

    def _end(self, _name: str) -> None:
        ns, local = self.stack.pop()
        if ns == SVG_NS and local == "style":
            _check_css("".join(self.style_text), sheet=True)
            self.style_text = []

    def _text(self, data: str) -> None:
        if self.stack and self.stack[-1] == (SVG_NS, "style"):
            self.style_text.append(data)


def _refuse(what: str):
    def handler(*_args):
        raise _active(what)
    return handler


def _is_inert(ns: str) -> bool:
    return ns in _INERT_NS or ns.startswith(_INERT_NS_PREFIX)


# ── attributes and CSS ──────────────────────────────────────────────────────


def _check_attribute(key: str, value: str, *, element: str, inert: bool) -> None:
    ns, _, local = key.rpartition(" ")
    if local.lower().startswith("on"):
        raise _active(f"the {local} event handler")
    if ns == XLINK_NS:
        if local not in _XLINK_ATTRS:
            raise _active(f"the xlink:{local} attribute")
        if local == "href":
            _check_href(value)
        return
    if ns == XML_NS:
        if local not in _XML_ATTRS:
            raise _active(f"the xml:{local} attribute")
        return
    if ns:
        if not _is_inert(ns):
            raise _active(f"an attribute in the namespace {ns!r}")
        _check_value(value)
        return
    if not inert and local not in _SVG_ATTRS and not local.startswith(("data-", "aria-")):
        raise _active(f"the {local} attribute on <{element}>")
    if local == "href":
        _check_href(value)
    elif local == "style":
        _check_css(value, sheet=False)
    elif local == "attributeName":
        target = value.strip().lower()
        if target.startswith("on") or "href" in target or target == "style":
            raise _active(f"an animation of {value!r}")
    else:
        _check_value(value)


def _check_href(value: str) -> None:
    """An href may only point inside the icon (``#id``) or at an inline raster."""
    v = _URL_SCHEME_JUNK.sub("", value)
    if v.startswith("#") or _RASTER_DATA_URL.match(v):
        return
    raise _active("a link to another resource")


def _check_value(value: str) -> None:
    folded = _URL_SCHEME_JUNK.sub("", value).lower()
    if any(s in folded for s in _SCRIPT_SCHEMES):
        raise _active("a script or data URL")
    _check_css_calls(value)


def _check_css(css: str, *, sheet: bool) -> None:
    if "/*" in _CSS_COMMENT.sub("", css):
        raise _active("an unterminated CSS comment")
    css = _CSS_COMMENT.sub("", css)
    for m in _CSS_AT.finditer(css):
        if (m.group(1) or "").lower() not in _CSS_AT_RULES or not sheet:
            raise _active(f"the CSS at-rule @{m.group(1) or ''}")
    _check_value(css)


def _check_css_calls(css: str) -> None:
    if "\\" in css:
        raise _active("a CSS escape")
    for m in _CSS_CALL.finditer(css):
        name = m.group(1).lower()
        if name not in _CSS_FUNCTIONS:
            raise _active(f"the CSS function {name}()")
        if name == "url":
            url = _CSS_URL.match(css, m.start())
            if not url:
                raise _active("a url() that cannot be read")
            target = next(g for g in url.groups() if g is not None)
            if not _URL_SCHEME_JUNK.sub("", target).startswith("#"):
                raise _active("a CSS url() to another resource")
