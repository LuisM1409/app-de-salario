from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _create_goal(client, name="Fondo de emergencia"):
    response = client.post(
        "/goals",
        json={
            "name": name,
            "target_amount": "1000.00",
            "target_date": None,
            "note": "Para imprevistos del hogar",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_goal_contribution_is_idempotent(client, configure):
    configure(client)
    goal_id = _create_goal(client)
    client_id = str(uuid4())
    payload = {
        "client_id": client_id,
        "amount": "100.00",
        "currency": "USD",
        "note": "Ahorro de la semana",
        "occurred_on": _today(),
        "is_roundup": False,
    }

    first = client.post(f"/goals/{goal_id}/contribute", json=payload)
    assert first.status_code == 201, first.text
    first_body = first.json()
    assert Decimal(str(first_body["goal"]["current_amount_usd"])) == Decimal("100.00")

    replay = client.post(f"/goals/{goal_id}/contribute", json=payload)
    assert replay.status_code == 200, replay.text
    replay_body = replay.json()
    assert replay_body["id"] == first_body["id"]
    assert Decimal(str(replay_body["goal"]["current_amount_usd"])) == Decimal("100.00")

    goal = client.get(f"/goals/{goal_id}")
    assert goal.status_code == 200
    assert Decimal(str(goal.json()["current_amount_usd"])) == Decimal("100.00")


def test_contribution_replay_against_another_goal_returns_409(client, configure, decode_json):
    configure(client)
    first_goal = _create_goal(client, "Viaje")
    second_goal = _create_goal(client, "Computadora")
    client_id = str(uuid4())
    payload = {
        "client_id": client_id,
        "amount": "25.00",
        "currency": "USD",
        "occurred_on": _today(),
    }

    first = client.post(f"/goals/{first_goal}/contribute", json=payload)
    assert first.status_code == 201, first.text

    conflict = client.post(f"/goals/{second_goal}/contribute", json=payload)
    assert conflict.status_code == 409
    assert decode_json(conflict)["error"]["code"] == "IDEMPOTENCY_CONFLICT"