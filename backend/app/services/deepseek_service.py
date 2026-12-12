from __future__ import annotations

import json
import re
from decimal import Decimal
from typing import Any

import httpx

from app.config import get_settings
from app.schemas import Currency, WeeklyMetrics


class AIServiceError(Exception):
    """DeepSeek no esta disponible o devolvio datos no utilizables."""


def _strip_code_fence(content: str) -> str:
    cleaned = content.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _parse_json_object(content: str) -> dict[str, Any]:
    cleaned = _strip_code_fence(content)
    try:
        parsed = json.loads(cleaned, parse_float=Decimal)
    except (json.JSONDecodeError, ValueError) as exc:
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if match is None:
            raise AIServiceError("DeepSeek no devolvio JSON valido.") from exc
        try:
            parsed = json.loads(match.group(0), parse_float=Decimal)
        except (json.JSONDecodeError, ValueError) as second_exc:
            raise AIServiceError("DeepSeek no devolvio JSON valido.") from second_exc
    if not isinstance(parsed, dict):
        raise AIServiceError("DeepSeek no devolvio un objeto JSON valido.")
    return parsed


class DeepSeekService:
    async def _chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int,
        temperature: Decimal = Decimal("0"),
    ) -> dict[str, Any]:
        settings = get_settings()
        if not settings.deepseek_api_key:
            raise AIServiceError("DeepSeek no esta configurado.")

        base_url = settings.deepseek_base_url.rstrip("/")
        url = (
            base_url
            if base_url.endswith("/chat/completions")
            else f"{base_url}/chat/completions"
        )
        payload = {
            "model": settings.deepseek_model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": float(temperature),
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
            "stream": False,
        }
        headers = {
            "Authorization": f"Bearer {settings.deepseek_api_key}",
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=settings.deepseek_timeout_seconds) as client:
                response = await client.post(url, headers=headers, json=payload)
                response.raise_for_status()
                body = response.json()
        except (httpx.HTTPError, ValueError, TypeError) as exc:
            raise AIServiceError("No se pudo contactar a DeepSeek.") from exc

        try:
            content = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise AIServiceError("DeepSeek devolvio una respuesta incompleta.") from exc
        if not isinstance(content, str) or not content.strip():
            raise AIServiceError("DeepSeek devolvio una respuesta vacia.")
        return _parse_json_object(content)

    async def parse_expenses(
        self,
        *,
        text: str,
        default_currency: Currency,
        today_iso: str,
    ) -> list[dict[str, Any]]:
        system_prompt = (
            "Eres un extractor de datos para una app de finanzas domesticas. "
            "Devuelve SOLO un objeto JSON valido con la clave items. "
            "No sumes, no conviertas monedas, no redondees y no inventes datos. "
            "Cada item debe tener exactamente: description (texto breve), amount (texto decimal), "
            "currency (USD o VES), category y occurred_on (YYYY-MM-DD). "
            "Categorias permitidas: comida, transporte, servicios, salud, hogar, personal, sueldo, otros. "
            "Si el usuario menciona varios gastos, devuelve varios items. "
            "Si no hay un gasto identificable, devuelve {\"items\": []}."
        )
        user_prompt = (
            f"Fecha de hoy: {today_iso}. Moneda por defecto: {default_currency.value}. "
            "Extrae solo gastos del siguiente mensaje. Manten el monto como texto y no calcules nada:\n"
            f"Mensaje: {text}"
        )
        data = await self._chat_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_tokens=900,
        )
        items = data.get("items")
        if not isinstance(items, list) or not items:
            raise AIServiceError("DeepSeek no identifico gastos en el mensaje.")
        if len(items) > 20:
            raise AIServiceError("DeepSeek devolvio demasiados elementos.")
        return items

    async def weekly_summary(self, metrics: WeeklyMetrics) -> str:
        system_prompt = (
            "Eres una asistente financiera breve y calida para una madre. "
            "Devuelve SOLO JSON valido con la clave summary. "
            "Redacta entre 2 y 4 frases en espanol claro, sin jerga tecnica. "
            "No calcules, no cambies ni inventes cifras: usa exclusivamente los datos ya calculados. "
            "No des consejos de inversion."
        )
        user_prompt = (
            "Resume la semana usando estos datos ya calculados en Python. "
            "Las cifras monetarias estan en USD:\n"
            f"- Periodo: {metrics.start_date.isoformat()} a {metrics.end_date.isoformat()}\n"
            f"- Ingresos: {metrics.income_usd} USD\n"
            f"- Gastos: {metrics.expenses_usd} USD\n"
            f"- Aporte a metas: {metrics.goal_contributions_usd} USD\n"
            f"- Balance neto: {metrics.net_usd} USD\n"
            f"- Cantidad de movimientos: {metrics.transaction_count}\n"
            f"- Categoria con mas gasto: {metrics.top_category.value if metrics.top_category else 'ninguna'}\n"
            f"- Gasto en esa categoria: {metrics.top_category_usd} USD"
        )
        data = await self._chat_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_tokens=350,
            temperature=Decimal("0.2"),
        )
        summary = data.get("summary")
        if not isinstance(summary, str) or not summary.strip():
            raise AIServiceError("DeepSeek no devolvio un resumen utilizable.")
        normalized = summary.strip()
        if len(normalized) > 1200:
            normalized = normalized[:1197].rstrip() + "..."
        return normalized


deepseek_service = DeepSeekService()


def ai_unavailable_message() -> str:
    return (
        "No se pudo interpretar automaticamente en este momento. "
        "Puedes continuar y registrar el movimiento de forma manual."
    )

