"""Pure value helpers of the account bundle (`services/account_bundle.py`):
the ciphertext shape test and the two walkers over a JSON value. No I/O."""
from __future__ import annotations

import base64
import binascii
from typing import Any, Iterable, Iterator

from services import encryption

# base64(nonce || ciphertext || tag): 12-byte nonce + 16-byte GCM tag at least.
_MIN_CIPHERTEXT_BYTES = 12 + 16


def _looks_like_ciphertext(value: str) -> bool:
    if encryption.is_v2(value):
        return True
    try:
        raw = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        return False
    return len(raw) >= _MIN_CIPHERTEXT_BYTES


def _strings(value: Any, path: str, skip_keys: Iterable[str]) -> Iterator[tuple[str, str]]:
    """(path, string) for every string in a JSON value, except under `skip_keys`."""
    if isinstance(value, str):
        yield path, value
    elif isinstance(value, dict):
        for key, item in value.items():
            if key not in skip_keys:
                yield from _strings(item, f"{path}.{key}", skip_keys)
    elif isinstance(value, list):
        for i, item in enumerate(value):
            yield from _strings(item, f"{path}[{i}]", skip_keys)


def _map_nested(value: Any, keys: Iterable[str], fn) -> Any:
    """`value` with `fn(key, v)` applied to every non-null value under `keys`."""
    if isinstance(value, dict):
        return {
            k: (fn(k, v) if k in keys and v is not None else _map_nested(v, keys, fn))
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_map_nested(v, keys, fn) for v in value]
    return value
