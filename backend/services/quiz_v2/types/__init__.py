from __future__ import annotations

import importlib
from types import ModuleType
from typing import Any

from pydantic import BaseModel, ValidationError

from services.quiz_v2.catalog import TYPE_KEYS
from services.quiz_v2.types.base import ItemInvalid

#: type key -> the module that defines it, BY NAME.
#:
#: Names, not modules, and the modules are imported on first use. This
#: package sits on `main.py`'s import graph through `routes/quiz_v2.py`, so
#: an eager registry built all 78 Pydantic models (a Payload, a Key and an
#: Answer per type) at every process boot — including every Railway cold
#: start — for a feature behind a flag that is off. A request that grades an
#: `mc` item needs `mc`; it does not need `sketch`.
#:
#: Measured, because the first guess was wrong: building all 26 costs 184 ms,
#: and the first one costs ~8 ms. It is NOT the two seconds a naive timing
#: shows — that is Pydantic's plugin loader importing logfire when the first
#: model in the PROCESS is created, which FastAPI and the agents already pay
#: at boot whatever this package does.
MODULE_NAMES: dict[str, str] = {
    key: f"{__name__}.{key}"
    for key in (
        "mc", "tf", "fill", "short",
        "data", "passage", "design", "scenario", "why", "case",
        "explain", "connect", "compare", "flaw", "dialogue",
        "label", "sequence", "sketch", "sort", "highlight", "position",
        "calc", "steps", "manip", "predict", "build",
    )
}

# The registry and the catalog describe the same 26 types or neither is
# trustworthy: the planner reads the catalog and the grader reads this. Still
# checked at import — it is a set comparison over strings, and a type in one
# and not the other would otherwise surface as an item the planner can make
# and the grader cannot read.
if set(MODULE_NAMES) != set(TYPE_KEYS):  # pragma: no cover - import-time guard
    missing = sorted(TYPE_KEYS - set(MODULE_NAMES))
    extra = sorted(set(MODULE_NAMES) - TYPE_KEYS)
    raise RuntimeError(
        f"quiz v2 types and catalog disagree (missing modules: {missing}; "
        f"modules with no catalog row: {extra})"
    )

#: Imported modules, by key. Populated by `module_for` on first use.
MODULES: dict[str, ModuleType] = {}


class UnknownType(KeyError):
    """A type key no module implements."""


def module_for(type_key: str) -> ModuleType:
    """The module that defines `type_key`, importing it on first use.

    The cache is the dict rather than `functools.cache` so that `MODULES`
    stays inspectable — a test that wants to know what has been loaded can
    read it, and clearing it is how a reload test starts clean.
    """
    found = MODULES.get(type_key)
    if found is not None:
        return found
    name = MODULE_NAMES.get(type_key)
    if name is None:
        raise UnknownType(type_key)
    module = importlib.import_module(name)
    MODULES[type_key] = module
    return module


def load_all() -> dict[str, ModuleType]:
    """Import every type module and return the registry.

    For the places that genuinely need all 26 — the import-time shape tests,
    and a warm-up a long-lived process can do off the request path — rather
    than making every caller pay for them.
    """
    for key in MODULE_NAMES:
        module_for(key)
    return MODULES


def _parse(model: type[BaseModel], value: Any, what: str) -> BaseModel:
    try:
        return model.model_validate(value)
    except ValidationError as exc:
        raise ItemInvalid(f"{what}: {exc.error_count()} problem(s): {exc.errors()[0]['msg']}") \
            from exc


def parse_payload(type_key: str, value: Any) -> BaseModel:
    """The decrypted ``payload_json`` as its type's model, or ItemInvalid."""
    return _parse(module_for(type_key).Payload, value, f"{type_key} payload")


def parse_key(type_key: str, value: Any) -> BaseModel:
    """The decrypted ``key_json`` as its type's model, or ItemInvalid."""
    return _parse(module_for(type_key).Key, value, f"{type_key} key")


def parse_answer(type_key: str, value: Any) -> BaseModel:
    """A client's answer body as its type's model.

    Raises ItemInvalid, which the route turns into a 400 — spec §7 is explicit
    that a malformed answer is a CLIENT BUG, not a wrong answer, and must
    never be graded as one.
    """
    return _parse(module_for(type_key).Answer, value, f"{type_key} answer")


def repair(type_key: str, payload: dict, key: dict) -> tuple[dict, dict]:
    """A writer's slip that has exactly one reading, put right (spec §6.5).

    Run on what the writer sent, before it is validated. Not a second
    chance at a wrong answer: a type's `repair` changes only the FORM of
    something whose meaning is already fixed (the text of an option where
    its index belongs, a spare entry no key points at), and returns its
    input when it is not sure. Everything else is still `validate_item`'s
    to refuse.
    """
    fix = getattr(module_for(type_key), "repair", None)
    return fix(payload, key) if fix is not None else (payload, key)


def validate_item(type_key: str, payload: Any, key: Any) -> tuple[BaseModel, BaseModel]:
    """Spec §6.5 step 1: parse both halves and run the type's own checks.

    Returns the parsed pair so a caller that validates does not then re-parse.
    Raises ItemInvalid, and the checking step drops the item rather than
    serving a question whose key points at an option that is not there.
    """
    module = module_for(type_key)
    parsed_payload = parse_payload(type_key, payload)
    parsed_key = parse_key(type_key, key)
    module.validate_item(parsed_payload, parsed_key)
    return parsed_payload, parsed_key


def answered(type_key: str, answer: Any) -> bool:
    """Spec §9.2: whether the Check button should be enabled.

    Takes the raw answer so the client and the server agree without the client
    having to know the parsed shape; an answer that will not parse is not an
    answer.
    """
    module = module_for(type_key)
    try:
        parsed = module.Answer.model_validate(answer)
    except ValidationError:
        return False
    return bool(module.answered(parsed))


#: How deep a nested model is spelled out. Two levels covers every shape in
#: §4 (a key holding a map of objects is the deepest), and a bound is what
#: keeps a brief that is repeated once per slot from becoming the prompt.
MAX_SHAPE_DEPTH = 2


def _shape(model, skip: tuple[str, ...] = ()) -> str:
    """One model as a compact field list for the writer's brief.

    The Pydantic JSON schema rather than a hand-written shape per type: 26
    types x 2 shapes is 52 descriptions that would drift from their models
    the first time a field moved, and a brief that describes a shape the
    validator then rejects wastes a whole batch.

    Compact, but NOT shallow. A nested model rendered as its class name —
    `rubric: Criterion[]` — tells the model nothing it can act on, so it
    guesses and the key is rejected for missing fields. Nested shapes are
    spelled out to `MAX_SHAPE_DEPTH`.
    """
    schema = model.model_json_schema()
    return _object(schema, schema.get("$defs") or {}, 0, skip)


def _object(schema: dict, defs: dict, depth: int, skip: tuple[str, ...] = ()) -> str:
    required = set(schema.get("required") or ())
    fields = [
        f"{name}: {_kind(spec, defs, depth + 1)}" + ("" if name in required else "?")
        for name, spec in (schema.get("properties") or {}).items()
        if name not in skip
    ]
    return "{" + ", ".join(fields) + "}"


def _count(spec: dict) -> str:
    """How many items a list must hold, where it is bounded.

    `build` needs four blocks and the model wrote three; nothing in the
    brief had ever mentioned a minimum.
    """
    low, high = spec.get("minItems"), spec.get("maxItems")
    if low and high:
        return f" ({low}-{high})" if low != high else f" (exactly {low})"
    if low:
        return f" ({low}+)"
    return f" (max {high})" if high else ""


#: `^(a|b|c)$` — a closed set written as a regex. Anything more complex is
#: a real constraint the brief cannot usefully summarise.
_CHOICE_RE = r"\^\(?([\w|-]+)\)?\$"


def _range(spec: dict) -> str:
    """The bounds a number must sit inside, where it has any."""
    low = spec.get("minimum", spec.get("exclusiveMinimum"))
    high = spec.get("maximum", spec.get("exclusiveMaximum"))
    if low is not None and high is not None:
        return f" ({_num(low)}-{_num(high)})"
    if low is not None:
        return f" ({_num(low)}+)"
    return f" (max {_num(high)})" if high is not None else ""


def _num(value) -> str:
    return str(int(value)) if isinstance(value, (int, float)) and value == int(value) else str(value)


def _choices(pattern) -> str:
    """The alternatives in a `^(a|b|c)$` pattern, or "" for a real regex."""
    import re as _re

    if not isinstance(pattern, str):
        return ""
    match = _re.fullmatch(_CHOICE_RE, pattern)
    return match.group(1) if match else ""


def _kind(spec: dict, defs: dict, depth: int) -> str:
    """One field's type, as the writer needs to read it.

    **`anyOf` is handled first, and that is the point of this function.**
    An optional field — `str | None`, which every key has at least one of —
    becomes `anyOf: [{string}, {null}]` with NO top-level `type`. Reading
    `type` alone fell through to the `$ref` default and described it as
    `object`, so the writer was told to send `{...}` where a string was
    required and EVERY key it wrote was rejected. One wrong word in the
    brief, twenty-six types unable to generate.
    """
    for union in ("anyOf", "oneOf"):
        branches = [b for b in (spec.get(union) or []) if b.get("type") != "null"]
        if branches:
            # EVERY branch, joined. Taking the first collapsed `fill`'s
            # `(string | BlankSegment)[]` to `string[]`, so the writer was
            # told a fill question is a list of plain strings — and wrote
            # sentences with no gaps in them. It was obeying the brief.
            kinds = dict.fromkeys(_kind(b, defs, depth) for b in branches)
            return "|".join(kinds)

    ref = spec.get("$ref")
    if ref:
        name = ref.rsplit("/", 1)[-1]
        target = defs.get(name) or {}
        # Past the depth bound the NAME is all a reader gets — which is why
        # the bound is generous enough that no §4 shape reaches it.
        if depth <= MAX_SHAPE_DEPTH and target.get("properties"):
            return _object(target, defs, depth)
        if target.get("enum"):
            return "|".join(str(v) for v in target["enum"])
        return name

    # A fixed value — `Literal["slider"]` — is the whole field. Shown as
    # plain `string` the model wrote whatever it liked and the item was
    # refused by a pattern it had never been told about.
    if "const" in spec:
        return f'"{spec["const"]}"'

    kind = spec.get("type")
    if kind == "array":
        inner = _kind(spec.get("items") or {}, defs, depth)
        # Parenthesised when the item type is itself a union, or `a|b[]`
        # reads as "an a, or a list of b" — which is a different shape.
        inner = f"({inner})" if "|" in inner else inner
        return f"{inner}[]{_count(spec)}"
    if kind == "string":
        # A `^(cells|bar|line|text)$` pattern is a closed set the writer
        # must choose from, and "string" does not say so.
        choices = _choices(spec.get("pattern"))
        # No length hint: a cap is CLIPPED on the way in rather than
        # enforced (frontend/CLAUDE.md on Claude's strict JSON), so telling
        # the writer about it spends prompt on every slot and changes
        # nothing it can act on.
        return choices or "string"
    if kind in ("number", "integer"):
        # `sketch`'s points are fractions of the plot, 0..1. Shown as plain
        # "number" the model wrote pixel coordinates — every point out of
        # range, every sketch item refused.
        return f"{kind}{_range(spec)}"
    if kind == "object":
        # A dict field (`dict[str, BlankKey]`) carries its value shape in
        # `additionalProperties`. Rendered bare as "object" the writer has
        # no way to know what goes inside, which is exactly how `fill`'s
        # blanks came back unparseable.
        extra = spec.get("additionalProperties")
        if isinstance(extra, dict):
            return "{<id>: " + _kind(extra, defs, depth) + "}"
        return "object"
    if spec.get("enum"):
        return "|".join(str(v) for v in spec["enum"])
    return str(kind) if kind else "object"


#: Payload fields the SERVER fills in, so the writer is never shown them.
#:
#: `concept` and `source` are overwritten after the model answers
#: (`writing._candidate`) because they route the evidence and name what was
#: actually used — neither is the model's to decide. `explanation` arrives
#: on its own `WrittenItem` field, and `group`/`media` are the planner's.
#: Showing them cost prompt on every slot and invited the model to spend
#: its attention filling fields that were about to be thrown away.
SERVER_OWNED = ("concept", "source", "explanation", "group", "media")

#: Fields one TYPE's server stage owns on top of those.
#:
#: `label`'s diagram is the drawing stage's (§4.16): a generated one never
#: reaches the writer at all, and a curated one has its geometry written
#: back over whatever the writer said. Showing the writer a diagram spec it
#: cannot influence spent most of that slot's brief describing shapes and
#: coordinates, leaving less attention for the one thing it does own — the
#: chips.
SERVER_OWNED_BY_TYPE = {
    "label": ("diagram", "slots", "drawn_by"),
}


def payload_shape(type_key: str) -> str:
    """What this type's `payload_json` must look like (spec §4).

    Only the fields the WRITER owns: see `SERVER_OWNED`.
    """
    skip = SERVER_OWNED + SERVER_OWNED_BY_TYPE.get(type_key, ())
    module = module_for(type_key)
    shape = _shape(module.Payload, skip=skip)
    # A rule the validator enforces in code is not in the schema, so the
    # shape cannot say it. A type states those in `WRITER_RULES`.
    rules = getattr(module, "WRITER_RULES", "")
    return f"{shape}; {rules}" if rules else shape


def key_shape(type_key: str) -> str:
    """What this type's `key_json` must look like (spec §4)."""
    return _shape(module_for(type_key).Key)


__all__ = [
    "MODULES",
    "MODULE_NAMES",
    "load_all",
    "key_shape",
    "payload_shape",
    "ItemInvalid",
    "UnknownType",
    "answered",
    "base",
    "module_for",
    "parse_answer",
    "parse_key",
    "parse_payload",
    "repair",
    "validate_item",
]
