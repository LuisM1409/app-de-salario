from __future__ import annotations

import json
from dataclasses import asdict, is_dataclass
from datetime import date, datetime, timezone
from decimal import Decimal
from enum import Enum
from typing import Any
from uuid import UUID

from fastapi.responses import JSONResponse
from pydantic import BaseModel


def _encode_json(value: Any) -> str:
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("No se puede serializar un decimal no finito")
        return format(value, "f")
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return json.dumps(value, allow_nan=False)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, UUID):
        return json.dumps(str(value))
    if isinstance(value, Enum):
        return _encode_json(value.value)
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        rendered = value.astimezone(timezone.utc).isoformat(timespec="seconds")
        return json.dumps(rendered.replace("+00:00", "Z"))
    if isinstance(value, date):
        return json.dumps(value.isoformat())
    if isinstance(value, BaseModel):
        return _encode_json(value.model_dump(mode="python"))
    if is_dataclass(value) and not isinstance(value, type):
        return _encode_json(asdict(value))
    if isinstance(value, dict):
        chunks: list[str] = []
        for key, item in value.items():
            encoded_key = json.dumps(str(key), ensure_ascii=False)
            chunks.append(f"{encoded_key}:{_encode_json(item)}")
        return "{" + ",".join(chunks) + "}"
    if isinstance(value, (list, tuple, set)):
        return "[" + ",".join(_encode_json(item) for item in value) + "]"
    raise TypeError(f"Tipo no soportado al serializar JSON: {type(value)!r}")


def exact_json_dumps(value: Any) -> str:
    """Serializa Decimal como numero JSON exacto, sin convertirlo a float."""
    return _encode_json(value)


class ExactJSONResponse(JSONResponse):
    def render(self, content: Any) -> bytes:
        return exact_json_dumps(content).encode("utf-8")


def json_response(content: Any, *, status_code: int = 200) -> ExactJSONResponse:
    return ExactJSONResponse(content=content, status_code=status_code)