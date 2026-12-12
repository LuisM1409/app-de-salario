# Contrato de API — Finanzas Mamá (FastAPI + App Móvil)

Este documento define las rutas, métodos, formatos de datos, tipos y respuestas exactas entre el backend en Python (FastAPI + DeepSeek) y la aplicación móvil Android.

---

## 1. Convenciones Globales

* **Content-Type:** `application/json`
* **Autenticación opcional:** Si se configura `API_KEY` en el servidor, enviar header `X-API-Key: <token>`.
* **Precisión numérica:** Los montos se serializan como `number` con 2 decimales (`15.50`). Internamente el backend opera exclusivamente con `Decimal`.
* **Fechas y horas (ISO-8601):**
  * Fechas (`date`): `"YYYY-MM-DD"` (ej. `"2026-12-12"`).
  * Timestamps (`datetime`): `"YYYY-MM-DDTHH:MM:SSZ"` en UTC (ej. `"2026-12-12T14:30:00Z"`).
* **Enums permitidos:**
  * `currency`: `"USD"` | `"VES"`
  * `type`: `"income"` | `"expense"` | `"goal_contribution"`
  * `category`: `"comida"` | `"transporte"` | `"servicios"` | `"salud"` | `"hogar"` | `"personal"` | `"sueldo"` | `"otros"`

---

## 2. Formato Estándar de Error

Todas las respuestas de error (`400`, `404`, `422`, `502`, `500`) siguen esta estructura:

```json
{
  "error": {
    "code": "AI_PARSE_UNAVAILABLE",
    "message": "No se pudo interpretar el mensaje automáticamente. Puedes registrarlo de forma manual."
  }
}