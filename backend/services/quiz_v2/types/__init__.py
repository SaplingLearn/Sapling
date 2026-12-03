"""The 26 question types (spec §4), one module each.

Every module exports the same five names — ``KEY``, ``Payload``, ``Key``,
``Answer``, ``validate_item``, ``answered`` — so the rest of the system reads
a type through this registry and never through an ``if type == ...`` chain.
Adding the 27th type means adding a module and a catalog row, and nothing
else has to learn about it.

The registry is checked against the catalog at import: a type in one and not
the other is a programming error that would otherwise surface as an item the
planner can make and the grader cannot read.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any

from pydantic import BaseModel, ValidationError

from services.quiz_v2.catalog import TYPE_KEYS
from services.quiz_v2.types import (
    base,
    build,
    calc,
    case,
    compare,
    connect,
    data,
    design,
    dialogue,
    explain,
    fill,
    flaw,
    highlight,
    label,
    manip,
    mc,
    passage,
    position,
    predict,
    scenario,
    sequence,
    short,
    sketch,
    sort,
    steps,
    tf,
    why,
)
from services.quiz_v2.types.base import ItemInvalid

#: type key -> the module that defines it.
MODULES: dict[str, ModuleType] = {
    m.KEY: m
    for m in (
        mc, tf, fill, short,
        data, passage, design, scenario, why, case,
        explain, connect, compare, flaw, dialogue,
        label, sequence, sketch, sort, highlight, position,
        calc, steps, manip, predict, build,
    )
}

# The registry and the catalog describe the same 26 types or neither is
# trustworthy: the planner reads the catalog and the grader reads this.
if set(MODULES) != set(TYPE_KEYS):  # pragma: no cover - import-time guard
    missing = sorted(TYPE_KEYS - set(MODULES))
    extra = sorted(set(MODULES) - TYPE_KEYS)
    raise RuntimeError(
        f"quiz v2 types and catalog disagree (missing modules: {missing}; "
        f"modules with no catalog row: {extra})"
    )


class UnknownType(KeyError):
    """A type key no module implements."""


def module_for(type_key: str) -> ModuleType:
    try:
        return MODULES[type_key]
    except KeyError:
        raise UnknownType(type_key) from None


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


def _shape(model) -> str:
    """One model as a compact field list for the writer's brief.

    The Pydantic JSON schema rather than a hand-written shape per type: 26
    types x 2 shapes is 52 descriptions that would drift from their models
    the first time a field moved, and a brief that describes a shape the
    validator then rejects wastes a whole batch.

    Compact on purpose — the brief is repeated once per slot, and a full
    JSON Schema per slot is most of the prompt.
    """
    schema = model.model_json_schema()
    required = set(schema.get("required") or ())
    fields = []
    for name, spec in (schema.get("properties") or {}).items():
        kind = spec.get("type") or (
            "enum" if spec.get("enum") else spec.get("$ref", "object").rsplit("/", 1)[-1]
        )
        if kind == "array":
            inner = (spec.get("items") or {}).get("type") or "object"
            kind = f"{inner}[]"
        fields.append(f"{name}: {kind}" + ("" if name in required else "?"))
    return "{" + ", ".join(fields) + "}"


def payload_shape(type_key: str) -> str:
    """What this type's `payload_json` must look like (spec §4)."""
    return _shape(module_for(type_key).Payload)


def key_shape(type_key: str) -> str:
    """What this type's `key_json` must look like (spec §4)."""
    return _shape(module_for(type_key).Key)


__all__ = [
    "MODULES",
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
    "validate_item",
]
