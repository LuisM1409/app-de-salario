from __future__ import annotations

from app.config import settings


def test_health_remains_public_when_api_key_is_configured(client, monkeypatch):
    monkeypatch.setattr(settings, "api_key", "clave-segura")
    response = client.get("/health")
    assert response.status_code == 200


def test_docs_and_openapi_remain_public_when_api_key_is_configured(
    client, monkeypatch
):
    monkeypatch.setattr(settings, "api_key", "clave-segura")

    assert client.get("/docs").status_code == 200
    assert client.get("/openapi.json").status_code == 200


def test_protected_routes_require_api_key(client, decode_json, monkeypatch):
    monkeypatch.setattr(settings, "api_key", "clave-segura")

    missing = client.get("/config")
    assert missing.status_code == 401
    body = decode_json(missing)
    assert body == {
        "error": {
            "code": "UNAUTHORIZED",
            "message": "Clave de acceso inválida o faltante.",
        }
    }

    wrong = client.get("/config", headers={"X-API-Key": "incorrecta"})
    assert wrong.status_code == 401
    assert decode_json(wrong) == body

    allowed = client.get("/config", headers={"X-API-Key": "clave-segura"})
    assert allowed.status_code == 200
