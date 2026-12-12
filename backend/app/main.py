from __future__ import annotations

import hmac

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.errors import error_body, register_exception_handlers
from app.json_response import json_response
from app.routes.api import router as api_router

APP_VERSION = "1.0.0"
PUBLIC_GET_PATHS = frozenset(
    {"/health", "/docs", "/docs/", "/docs/oauth2-redirect", "/openapi.json"}
)


def _is_public_request(request: Request) -> bool:
    if request.method == "OPTIONS":
        return True
    if request.method != "GET":
        return False
    return request.url.path in PUBLIC_GET_PATHS


def create_app(*, init_database: bool = True) -> FastAPI:
    """Construye la aplicacion FastAPI y permite desactivar la BD en pruebas."""
    application = FastAPI(
        title=settings.app_name,
        version=APP_VERSION,
        debug=settings.debug,
    )
    register_exception_handlers(application)

    @application.middleware("http")
    async def api_key_middleware(request: Request, call_next):
        configured_key = settings.api_key
        if configured_key and not _is_public_request(request):
            supplied_key = request.headers.get("X-API-Key")
            if supplied_key is None or not hmac.compare_digest(
                supplied_key.encode("utf-8"), configured_key.encode("utf-8")
            ):
                return json_response(
                    error_body(
                        "UNAUTHORIZED",
                        "Clave de acceso inválida o faltante.",
                    ),
                    status_code=401,
                )
        return await call_next(request)

    origins = settings.cors_origins or ["*"]
    application.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials="*" not in origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(api_router)
    if init_database:
        init_db()
    return application


app = create_app()
