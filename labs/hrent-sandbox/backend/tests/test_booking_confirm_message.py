from __future__ import annotations

from fastapi.testclient import TestClient
import pytest

from app.main import create_app

LAYOUT_ID = "wutong-co-living-02"
SLOT = "周六上午 10:00"


@pytest.fixture()
def client(tmp_path) -> TestClient:
    app = create_app(tmp_path / "booking-confirm-test.db", seed=True)
    with TestClient(app) as test_client:
        yield test_client


def _create(client: TestClient, name: str, slot: str = SLOT):
    return client.post(
        "/api/v1/tour-bookings",
        json={
            "layoutId": LAYOUT_ID,
            "layoutName": "梧桐里 · 合租公寓 02",
            "slot": slot,
            "name": name,
        },
    )


def _system_messages(client: TestClient):
    tenant = client.get("/api/v1/tenants/tenant-zhou/threads").json()
    thread = next(item for item in tenant["threads"] if item["id"] == "thread-zhou")
    return [item for item in thread["messages"] if item["sender"] == "system"]


def test_confirmation_writes_one_system_message_with_slot(client: TestClient) -> None:
    booking = _create(client, "钱女士").json()
    response = client.patch(
        f"/api/v1/tour-bookings/{booking['id']}", json={"status": "CONFIRMED"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "CONFIRMED"
    assert body["notifiedThreadId"] == "thread-zhou"
    assert body["systemMessageId"]

    messages = _system_messages(client)
    assert len(messages) == 1
    notice = messages[0]
    assert notice["id"] == body["systemMessageId"]
    assert notice["kind"] == "system"
    assert SLOT in notice["content"]
    assert notice["meta"]["bookingId"] == booking["id"]
    assert notice["meta"]["source"] == "tour-confirm"
    assert notice["meta"]["systemGenerated"] is True
    assert notice["meta"]["businessEffects"] is False


def test_repeated_confirmation_is_idempotent(client: TestClient) -> None:
    booking = _create(client, "孙先生").json()
    first = client.patch(
        f"/api/v1/tour-bookings/{booking['id']}", json={"status": "CONFIRMED"}
    ).json()
    second = client.patch(
        f"/api/v1/tour-bookings/{booking['id']}", json={"status": "CONFIRMED"}
    ).json()
    assert second["status"] == "CONFIRMED"
    assert second["systemMessageId"] is None
    assert len(_system_messages(client)) == 1
    assert first["systemMessageId"] != second["systemMessageId"]


def test_third_booking_hits_slot_capacity(client: TestClient) -> None:
    assert _create(client, "甲").status_code == 201
    assert _create(client, "乙").status_code == 201
    third = _create(client, "丙")
    assert third.status_code == 409
    assert third.json()["detail"]["code"] == "TOUR_SLOT_FULL"


def test_identity_boundaries_stay_forbidden(client: TestClient) -> None:
    forged = client.post(
        "/api/v1/threads/thread-zhou/messages",
        json={"sender": "system", "content": "伪造确认"},
    )
    assert forged.status_code == 403
    assert forged.json()["detail"]["code"] == "SYSTEM_ACTOR_FORBIDDEN"

    cross = client.post(
        "/api/v1/threads/thread-zhou/messages",
        json={"sender": "tenant", "content": "越权"},
        headers={"X-Actor-Role": "tenant", "X-Actor-Id": "tenant-lu"},
    )
    assert cross.status_code == 403
    assert cross.json()["detail"]["code"] == "ACTOR_TENANT_MISMATCH"

    effects = client.post(
        "/api/v1/threads/thread-zhou/messages",
        json={
            "sender": "tenant",
            "content": "带副作用",
            "effects": {"rent": {"action": "REMIND"}},
        },
    )
    assert effects.status_code == 403
    assert effects.json()["detail"]["code"] == "TENANT_EFFECTS_FORBIDDEN"
