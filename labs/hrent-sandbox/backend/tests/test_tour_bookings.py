from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.routers.tours import SLOT_CAPACITY

LAYOUT_ID = "wutong-co-living-02"
SLOT = "周六上午 10:00"


@pytest.fixture()
def client(tmp_path) -> TestClient:
    app = create_app(tmp_path / "tour-test.db", seed=True)
    with TestClient(app) as test_client:
        yield test_client


def create(client: TestClient, name: str, slot: str = SLOT, layout_id: str = LAYOUT_ID):
    return client.post(
        "/api/v1/tour-bookings",
        json={
            "layout_id": layout_id,
            "layout_name": "梧桐里 · 合租公寓 02",
            "slot": slot,
            "name": name,
            "note": "想先看采光",
        },
    )


def test_create_and_list_booking(client: TestClient) -> None:
    response = create(client, "王先生")
    assert response.status_code == 201
    booking = response.json()
    assert booking["status"] == "PENDING"
    assert booking["layoutId"] == LAYOUT_ID
    assert booking["slot"] == SLOT

    listed = client.get("/api/v1/tour-bookings", params={"layoutId": LAYOUT_ID}).json()
    assert len(listed) == 1
    assert listed[0]["name"] == "王先生"


def test_slot_capacity_blocks_third_booking(client: TestClient) -> None:
    assert create(client, "甲").status_code == 201
    assert create(client, "乙").status_code == 201
    third = create(client, "丙")
    assert third.status_code == 409
    detail = third.json()["detail"]
    assert detail["code"] == "TOUR_SLOT_FULL"
    summary = client.get("/api/v1/tour-bookings/slots", params={"layoutId": LAYOUT_ID}).json()
    slot = next(item for item in summary if item["slot"] == SLOT)
    assert slot["taken"] == SLOT_CAPACITY
    assert slot["available"] is False


def test_duplicate_name_same_slot_is_rejected(client: TestClient) -> None:
    assert create(client, "王先生").status_code == 201
    duplicate = create(client, "王先生")
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "TOUR_DUPLICATE"


def test_confirm_then_cancel_frees_the_slot(client: TestClient) -> None:
    first = create(client, "甲").json()
    second = create(client, "乙").json()
    confirmed = client.patch(
        f"/api/v1/tour-bookings/{first['id']}", json={"status": "CONFIRMED"}
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "CONFIRMED"
    assert confirmed.json()["notifiedThreadId"] == "thread-zhou"
    assert confirmed.json()["systemMessageId"]

    cancelled = client.patch(
        f"/api/v1/tour-bookings/{second['id']}", json={"status": "CANCELLED"}
    )
    assert cancelled.status_code == 200
    # 取消后空出一个名额，第三位可以补进来
    assert create(client, "丙").status_code == 201

    closed = client.patch(
        f"/api/v1/tour-bookings/{second['id']}", json={"status": "PENDING"}
    )
    assert closed.status_code == 409


def test_confirm_writes_one_system_message_with_slot(client: TestClient) -> None:
    booking = create(client, "钱女士").json()
    first = client.patch(
        f"/api/v1/tour-bookings/{booking['id']}", json={"status": "CONFIRMED"}
    ).json()

    tenant = client.get("/api/v1/tenants/tenant-zhou/threads").json()
    thread = next(item for item in tenant["threads"] if item["id"] == "thread-zhou")
    notices = [message for message in thread["messages"] if message["sender"] == "system"]
    assert len(notices) == 1
    message = notices[0]
    assert message["id"] == first["systemMessageId"]
    assert SLOT in message["content"]
    assert message["kind"] == "system"
    assert message["meta"]["bookingId"] == booking["id"]
    assert message["meta"]["systemGenerated"] is True
    assert message["meta"]["businessEffects"] is False
    assert "effects" not in message["meta"]

    repeated = client.patch(
        f"/api/v1/tour-bookings/{booking['id']}", json={"status": "CONFIRMED"}
    ).json()
    assert repeated["status"] == "CONFIRMED"
    assert repeated["systemMessageId"] is None
    after = client.get("/api/v1/tenants/tenant-zhou/threads").json()
    thread_after = next(item for item in after["threads"] if item["id"] == "thread-zhou")
    assert len([item for item in thread_after["messages"] if item["sender"] == "system"]) == 1


def test_system_identity_and_cross_tenant_stay_forbidden(client: TestClient) -> None:
    forged = client.post(
        "/api/v1/threads/thread-zhou/messages",
        json={"sender": "system", "content": "伪造的确认消息"},
    )
    assert forged.status_code == 403
    assert forged.json()["detail"]["code"] == "SYSTEM_ACTOR_FORBIDDEN"

    cross = client.post(
        "/api/v1/threads/thread-zhou/messages",
        json={"sender": "tenant", "content": "我是别的租客"},
        headers={"X-Actor-Role": "tenant", "X-Actor-Id": "tenant-lu"},
    )
    assert cross.status_code == 403
    assert cross.json()["detail"]["code"] == "ACTOR_TENANT_MISMATCH"


def test_unknown_layout_is_404(client: TestClient) -> None:
    response = create(client, "王先生", layout_id="missing-layout")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "LAYOUT_NOT_FOUND"


def test_camel_case_payload_from_viewer_is_accepted(client: TestClient) -> None:
    """3D 参观页按前端类型提交 layoutId/layoutName，不应被 422 拦掉。"""
    response = client.post(
        "/api/v1/tour-bookings",
        json={
            "layoutId": LAYOUT_ID,
            "layoutName": "梧桐里 · 合租公寓 02",
            "slot": SLOT,
            "name": "李女士",
            "note": "来自 3D 参观页",
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["layoutId"] == LAYOUT_ID
    assert body["status"] == "PENDING"

def test_get_booking_by_id_for_guest_status(client: TestClient) -> None:
    created = create(client, "赵先生").json()
    response = client.get(f"/api/v1/tour-bookings/{created['id']}")
    assert response.status_code == 200
    assert response.json()["status"] == "PENDING"
    client.patch(f"/api/v1/tour-bookings/{created['id']}", json={"status": "CONFIRMED"})
    confirmed = client.get(f"/api/v1/tour-bookings/{created['id']}").json()
    assert confirmed["status"] == "CONFIRMED"


def test_get_unknown_booking_is_404(client: TestClient) -> None:
    response = client.get("/api/v1/tour-bookings/tour-missing")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "TOUR_NOT_FOUND"
