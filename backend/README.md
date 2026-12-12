+# Finanzas Mamá - Backend REST API

Backend personal para registrar sueldo, gastos, aportes a metas de ahorro y balances en USD/VES. Usa FastAPI, Pydantic v2 y SQLAlchemy 2.x, con SQLite para desarrollo y PostgreSQL para producción.

## Requisitos

- Python 3.11 o superior
- Docker, solo si se va a desplegar o ejecutar en contenedor
- Una clave de DeepSeek si se desean usar la interpretación automática de mensajes y el resumen semanal

## Instalación local en Windows PowerShell

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

La API queda disponible en `http://localhost:8000`. La documentación interactiva está en `http://localhost:8000/docs`, el esquema OpenAPI en `http://localhost:8000/openapi.json` y el chequeo de salud en `http://localhost:8000/health`.

Si PowerShell bloquea la activación del entorno virtual, ejecuta una vez:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## Variables de entorno

Copia `backend/.env.example` a `backend/.env` y ajusta estos valores:

- `DATABASE_URL`: `sqlite:///./finanzas.db` para desarrollo o una URL de PostgreSQL.
- `API_KEY`: opcional. Si tiene valor, todas las rutas requieren `X-API-Key`, excepto `GET /health`, `GET /docs`, `GET /openapi.json` y las solicitudes CORS `OPTIONS`.
- `DEEPSEEK_API_KEY`: clave de DeepSeek. Si falta o falla el servicio, las rutas de IA responden `502 AI_PARSE_UNAVAILABLE` y la app puede continuar manualmente.
- `DEFAULT_EXCHANGE_RATE_VES_PER_USD`: tasa inicial de respaldo para configuración.
- `ENVIRONMENT`, `DEBUG`, `CORS_ORIGINS` y `PORT`: configuración operativa del servicio.

## Seguridad por API Key

Cuando `API_KEY` está configurada, las rutas protegidas deben enviar el encabezado `X-API-Key`:

```bash
curl -H "X-API-Key: mi-clave-segura" http://localhost:8000/config
```

Si la clave falta o no coincide, la API responde `401` con el formato estándar:

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Clave de acceso inválida o faltante."
  }
}
```

Los endpoints públicos son `GET /health`, `GET /docs` y `GET /openapi.json`. Las solicitudes `OPTIONS` se dejan libres para que funcionen los preflight de CORS; no exponen datos financieros.

## Base de datos

SQLite es el valor por defecto para desarrollo. Para PostgreSQL se usa `psycopg` 3 y se aceptan tanto la URL estándar como la URL interna que entregan proveedores cloud:

```env
DATABASE_URL=postgresql://usuario:clave@localhost:5432/finanzas
```

También se acepta `postgres://...`; el backend la normaliza internamente a `postgresql+psycopg://...`. `connect_args={"check_same_thread": False}` se aplica únicamente a SQLite. En PostgreSQL se usa `pool_pre_ping=True`.

El arranque ejecuta `Base.metadata.create_all()` para crear las tablas iniciales. Para cambios de esquema posteriores en producción se recomienda incorporar Alembic antes de modificar modelos existentes.

## Docker

Desde la carpeta `backend/`:

```bash
docker build -t finanzas-mama-api .
docker run --rm -p 8000:8000 \
  -e PORT=8000 \
  -e API_KEY="mi-clave-segura" \
  -e DEEPSEEK_API_KEY="mi-clave-deepseek" \
  -e DATABASE_URL="postgresql://usuario:clave@host:5432/finanzas" \
  finanzas-mama-api
```

El contenedor ejecuta:

```bash
uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}
```

Si usas un archivo `.env`, puedes pasar las variables con `--env-file .env`. No copies secretos reales dentro de la imagen.

## Despliegue en Render

El repositorio incluye `render.yaml` para crear un Blueprint con:

- Un servicio web Docker que construye `backend/Dockerfile`.
- Health check en `/health`.
- Una base de datos PostgreSQL asociada mediante `DATABASE_URL`.
- `API_KEY` y `DEEPSEEK_API_KEY` como secretos que se configuran en el panel de Render.

Pasos:

1. Sube el repositorio a GitHub.
2. En Render, selecciona **New > Blueprint** y apunta al repositorio.
3. Configura `API_KEY` y `DEEPSEEK_API_KEY` cuando Render solicite los valores secretos.
4. Confirma que `DATABASE_URL` apunte a la base PostgreSQL del Blueprint.
5. Despliega y verifica `https://TU-SERVICIO.onrender.com/health`.

El `render.yaml` usa planes gratuitos como punto de partida. Para persistencia de producción, cambia el plan de la base de datos por uno de pago antes de usarla con datos reales. Puedes usar el Dockerfile o, con runtime Python nativo de Render, este comando de inicio:

```bash
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

Configura siempre `ENVIRONMENT=production`, `DEBUG=false`, `API_KEY`, `DEEPSEEK_API_KEY` y una `DATABASE_URL` PostgreSQL persistente. No uses SQLite en el disco efímero de un servicio web de producción.

## Endpoints principales

- `GET /health`
- `GET /config`, `PUT /config`, `PATCH /config`
- `GET /dashboard/summary`
- `GET /summary`, `GET /budget/daily`
- `GET /transactions`, `POST /transactions`, `GET /transactions/{id}`, `DELETE /transactions/{id}`
- `GET /goals`, `POST /goals`, `GET /goals/{id}`, `PATCH /goals/{id}`, `PUT /goals/{id}`, `DELETE /goals/{id}`
- `POST /goals/{id}/contribute`
- `GET /exchange-rates`, `POST /exchange-rates`
- `POST /ai/parse-expense`
- `GET /ai/weekly-summary`

## Reglas financieras

- Todos los montos se validan y calculan en Python con `Decimal`; no se usa `float` para el dinero.
- Los montos se guardan en centavos enteros y las tasas VES/USD en micros enteros para conservar precisión.
- Las conversiones y redondeos usan `ROUND_HALF_UP` y `ROUND_CEILING` de forma explícita.
- `POST /transactions` y `POST /goals/{id}/contribute` son idempotentes por `client_id`. Repetir la misma solicitud devuelve el registro existente con `200`; reutilizar el identificador con datos distintos devuelve `409 IDEMPOTENCY_CONFLICT`.
- Al registrar un gasto se devuelve `suggested_roundup_usd`: la diferencia hasta el siguiente dólar entero, o `0.00` si el monto ya es entero.
- DeepSeek solo extrae datos o redacta texto. Las sumas, conversiones, balances, presupuesto diario y redondeos siempre se calculan en Python.

## Formato de errores

Todas las respuestas de error usan la misma estructura:

```json
{
  "error": {
    "code": "AI_PARSE_UNAVAILABLE",
    "message": "No se pudo interpretar automáticamente. Puedes registrar el movimiento de forma manual."
  }
}
```

## Pruebas

Desde `backend/`:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

La suite usa SQLite en memoria y cubre precisión decimal, conversión USD/VES, redondeo sugerido, idempotencia, metas, configuración, panel, autenticación por API Key, compatibilidad de URLs de base de datos y errores uniformes de la IA.
