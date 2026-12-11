from __future__ import annotations

import base64
import hashlib
import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    app = create_app(tmp_path / "landlord-test.db", seed=True)
    with TestClient(app) as test_client:
        yield test_client


def test_health_and_seeded_layout(client: TestClient) -> None:
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    response = client.get("/api/v1/layouts/wutong-co-living-02")
    assert response.status_code == 200
    payload = response.json()
    assert payload["layoutId"] == "wutong-co-living-02"
    assert payload["version"] == 1
    assert payload["data"]["schemaVersion"] == 5
    assert payload["data"]["utility"] == {"points": [], "routes": []}
    assert len(payload["data"]["rooms"]) == 7
    assert len(payload["data"]["walls"]) == 24
    assert len(payload["data"]["doors"]) == 6
    assert len(payload["data"]["windows"]) == 6
    assert len(payload["data"]["furniture"]) >= 40
    assert any(room["functionType"] == "kitchen" for room in payload["data"]["rooms"])


def test_layout_save_uses_optimistic_lock(client: TestClient) -> None:
    current = client.get("/api/v1/layouts/wutong-co-living-02").json()
    draft = current["data"]
    draft["name"] = "梧桐里 · 测试改名"

    saved = client.put(
        "/api/v1/layouts/wutong-co-living-02",
        json={"version": current["version"], "data": draft},
    )
    assert saved.status_code == 200
    assert saved.json()["version"] == 2
    assert saved.json()["data"]["name"] == "梧桐里 · 测试改名"

    conflict = client.put(
        "/api/v1/layouts/wutong-co-living-02",
        json={"version": 1, "data": draft},
    )
    assert conflict.status_code == 409
    detail = conflict.json()["detail"]
    assert detail["code"] == "VERSION_CONFLICT"
    assert detail["currentVersion"] == 2
    assert detail["latest"]["version"] == 2


def test_layout_save_rejects_pre_v5_payload(client: TestClient) -> None:
    current = client.get("/api/v1/layouts/wutong-co-living-02").json()
    draft = current["data"]
    draft["schemaVersion"] = 4
    response = client.put(
        "/api/v1/layouts/wutong-co-living-02",
        json={"version": current["version"], "data": draft},
    )
    assert response.status_code == 422


def test_layout_save_is_atomic_under_concurrency(client: TestClient) -> None:
    current = client.get("/api/v1/layouts/wutong-co-living-02").json()
    base_data = current["data"]
    workers = 6
    barrier = Barrier(workers)
    names = [f"并发保存 {index}" for index in range(workers)]

    def save_one(index: int):
        draft = json.loads(json.dumps(base_data))
        draft["name"] = names[index]
        barrier.wait(timeout=5)
        return client.put(
            "/api/v1/layouts/wutong-co-living-02",
            json={"version": current["version"], "data": draft},
        )

    with ThreadPoolExecutor(max_workers=workers) as pool:
        responses = list(pool.map(save_one, range(workers)))

    statuses = [response.status_code for response in responses]
    assert statuses.count(200) == 1, statuses
    assert statuses.count(409) == workers - 1, statuses

    final = client.get("/api/v1/layouts/wutong-co-living-02").json()
    assert final["version"] == current["version"] + 1
    assert final["data"]["name"] in names


def test_floorplan_rejects_duplicate_and_dangling_furniture(client: TestClient) -> None:
    current = client.get("/api/v1/layouts/wutong-co-living-02").json()
    base = current["data"]

    duplicate = json.loads(json.dumps(base))
    duplicate["furniture"].append(dict(duplicate["furniture"][0]))
    duplicate_response = client.put(
        "/api/v1/layouts/wutong-co-living-02",
        json={"version": current["version"], "data": duplicate},
    )
    assert duplicate_response.status_code == 422
    duplicate_issues = duplicate_response.json()["detail"]["issues"]
    assert any("ID 重复" in issue for issue in duplicate_issues)

    dangling = json.loads(json.dumps(base))
    sample = dict(dangling["furniture"][0])
    sample.update(
        {
            "id": "furniture-dangling",
            "name": "悬空家具",
            "roomId": "room-missing",
            "wallId": "wall-missing",
        }
    )
    dangling["furniture"].append(sample)
    dangling_response = client.put(
        "/api/v1/layouts/wutong-co-living-02",
        json={"version": current["version"], "data": dangling},
    )
    assert dangling_response.status_code == 422
    dangling_issues = dangling_response.json()["detail"]["issues"]
    assert any("不存在的房间" in issue for issue in dangling_issues)
    assert any("不存在的墙体" in issue for issue in dangling_issues)


def test_floorplan_rejects_furniture_out_of_canvas_after_rotation(client: TestClient) -> None:
    current = client.get("/api/v1/layouts/wutong-co-living-02").json()
    draft = json.loads(json.dumps(current["data"]))
    sample = dict(draft["furniture"][0])
    sample.update(
        {
            "id": "furniture-rotated-edge",
            "name": "旋转越界家具",
            "x": 1990,
            "y": 1990,
            "width": 260,
            "height": 260,
            "rotation": 45,
            "roomId": None,
            "wallId": None,
        }
    )
    draft["furniture"].append(sample)

    response = client.put(
        "/api/v1/layouts/wutong-co-living-02",
        json={"version": current["version"], "data": draft},
    )
    assert response.status_code == 422
    issues = response.json()["detail"]["issues"]
    assert any("旋转后超出图纸边界" in issue for issue in issues)


def test_layout_id_mismatch_and_missing_layout(client: TestClient) -> None:
    current = client.get("/api/v1/layouts/wutong-co-living-02").json()
    mismatch = client.put(
        "/api/v1/layouts/another-layout",
        json={"version": 1, "data": current["data"]},
    )
    assert mismatch.status_code == 422
    assert mismatch.json()["detail"]["code"] == "LAYOUT_ID_MISMATCH"

    missing = client.get("/api/v1/layouts/does-not-exist")
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "LAYOUT_NOT_FOUND"


def test_tenant_roster_and_threads(client: TestClient) -> None:
    roster = client.get("/api/v1/tenants")
    assert roster.status_code == 200
    assert len(roster.json()) == 4
    chen = next(item for item in roster.json() if item["id"] == "tenant-chen")
    assert chen["rentStatus"] == "OVERDUE"
    assert chen["openRepairCount"] == 1

    threads = client.get("/api/v1/tenants/tenant-su/threads")
    assert threads.status_code == 200
    payload = threads.json()
    assert payload["tenant"]["roomLabel"] == "B-201"
    assert payload["threads"][0]["id"] == "thread-su"
    assert payload["repairs"][0]["status"] == "PENDING"


def test_message_is_append_only_and_truncates_sensitive_text(client: TestClient) -> None:
    before = client.get("/api/v1/tenants/tenant-su/threads").json()
    original_count = len(before["threads"][0]["messages"])

    content = "师傅联系我 138-0013-8000，或者加微信 abc12345。"
    response = client.post(
        "/api/v1/threads/thread-su/messages",
        json={"sender": "landlord", "content": content, "kind": "text"},
    )
    assert response.status_code == 200
    payload = response.json()
    message = payload["message"]
    assert message["content"] == "【因触发非正常内容规则已截断】"
    assert message["moderation"]["action"] == "TRUNCATE"
    assert message["moderation"]["displayContent"] == message["content"]
    assert message["evidenceId"]
    assert payload["evidence"]["id"] == message["evidenceId"]
    assert payload["evidence"]["messageId"] == message["id"]
    assert payload["evidence"]["originalContent"] == content
    assert message["flags"]
    assert {flag["label"] for flag in message["flags"]} >= {"疑似手机号", "疑似微信号"}
    assert all(flag["excerpt"] == "【原文已封存】" for flag in message["flags"])
    assert all(hit["excerpt"] == "【原文已封存】" for hit in message["moderation"]["ruleHits"])
    serialized_message = json.dumps(message, ensure_ascii=False)
    assert "138-0013-8000" not in serialized_message
    assert "abc12345" not in serialized_message

    after = client.get("/api/v1/tenants/tenant-su/threads").json()
    assert len(after["threads"][0]["messages"]) == original_count + 1
    assert after["threads"][0]["messages"][-1]["id"] == message["id"]
    assert after["threads"][0]["messages"][-1]["content"] == message["content"]

    roster = client.get("/api/v1/tenants").json()
    su = next(item for item in roster if item["id"] == "tenant-su")
    assert su["lastMessagePreview"] == "【因触发非正常内容规则已截断】"


def test_manual_evidence_chain_list_and_export(client: TestClient) -> None:
    created = client.post(
        "/api/v1/threads/thread-su/evidence",
        json={"trigger": "DISPUTE", "note": "租客与房东对维修责任存在争议"},
    )
    assert created.status_code == 200
    evidence = created.json()
    assert evidence["trigger"] == "DISPUTE"
    assert evidence["status"] == "SEALED"
    assert evidence["action"] == "RETAIN"
    assert evidence["previousHash"] == "GENESIS"
    assert evidence["headHash"] == evidence["chain"][-1]["hash"]
    assert [link["event"] for link in evidence["chain"]] == [
        "EVIDENCE_CREATED",
        "MESSAGE_SNAPSHOT",
        "EVIDENCE_SEALED",
    ]

    listed = client.get("/api/v1/threads/thread-su/evidence")
    assert listed.status_code == 200
    assert listed.json()["count"] >= 1
    assert listed.json()["items"][0]["id"] == evidence["id"]

    exported = client.get(
        f"/api/v1/evidence/{evidence['id']}/export",
        headers={"X-Actor-Role": "landlord", "X-Evidence-Access": "raw"},
    )
    assert exported.status_code == 200
    assert exported.headers["content-disposition"].startswith("attachment;")
    assert exported.headers["x-content-sha256"] == exported.headers["x-content-sha256"].lower()
    body = exported.json()
    assert body["integrity"]["verified"] is True
    assert body["integrity"]["algorithm"] == "SHA-256"
    assert body["integrity"]["digest"] == evidence["headHash"]
    without_integrity = dict(body)
    del without_integrity["integrity"]
    canonical = json.dumps(
        without_integrity,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    canonical_digest = hashlib.sha256(canonical).hexdigest()
    assert canonical_digest == exported.headers["x-canonical-sha256"]
    assert canonical_digest == body["integrity"]["canonicalDigest"]
    # X-Content-SHA256 必须是实际响应字节的摘要，而不是 canonical JSON 摘要。
    assert hashlib.sha256(exported.content).hexdigest() == exported.headers["x-content-sha256"]
    assert body["integrity"]["fileDigestPolicy"] == "sha256(response-bytes)"


def test_repair_room_mismatch_creates_evidence(client: TestClient) -> None:
    response = client.post(
        "/api/v1/threads/thread-su/repairs",
        json={
            "title": "报修到错误房间",
            "faultType": "plumbing",
            "urgency": "MEDIUM",
            "description": "B-201 的租客提交了 A-101 的报修。",
            "roomId": "room-a101",
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["repair"]["roomId"] == "room-a101"
    assert payload["evidence"]["trigger"] == "REPAIR_CONFLICT"
    assert payload["evidence"]["repairId"] == payload["repair"]["id"]
    assert payload["message"]["evidenceId"] == payload["evidence"]["id"]


def test_repair_state_machine_rejects_skipped_state(client: TestClient) -> None:
    skipped = client.post(
        "/api/v1/threads/thread-su/messages",
        json={
            "sender": "landlord",
            "content": "直接关闭工单",
            "kind": "repair_update",
            "effects": {"repair": {"ticketId": "repair-su-pipe", "status": "RESOLVED"}},
        },
    )
    assert skipped.status_code == 409
    assert skipped.json()["detail"]["code"] == "INVALID_REPAIR_TRANSITION"

    accepted = client.post(
        "/api/v1/threads/thread-su/messages",
        json={
            "sender": "landlord",
            "content": "已受理，师傅下午上门",
            "kind": "repair_update",
            "effects": {"repair": {"ticketId": "repair-su-pipe", "status": "IN_PROGRESS"}},
        },
    )
    assert accepted.status_code == 200
    repairs = accepted.json()["repairs"]
    assert repairs[0]["status"] == "IN_PROGRESS"
    assert any(event["type"] == "accepted" for event in repairs[0]["history"])


def test_rent_confirmation_updates_tenant_and_is_idempotent(client: TestClient) -> None:
    confirmed = client.post(
        "/api/v1/threads/thread-chen/messages",
        json={
            "sender": "landlord",
            "content": "已确认收到本期房租",
            "kind": "rent_paid",
            "effects": {"rent": {"action": "CONFIRM_PAYMENT"}},
        },
    )
    assert confirmed.status_code == 200
    payload = confirmed.json()
    assert payload["tenant"]["rentStatus"] == "PAID"
    assert payload["tenant"]["paidAt"]

    repeated = client.post(
        "/api/v1/threads/thread-chen/messages",
        json={
            "sender": "landlord",
            "content": "重复确认",
            "kind": "rent_paid",
            "effects": {"rent": {"action": "CONFIRM_PAYMENT"}},
        },
    )
    assert repeated.status_code == 409
    assert repeated.json()["detail"]["code"] == "RENT_ALREADY_PAID"


def test_create_repair_creates_ticket_and_system_message(client: TestClient) -> None:
    response = client.post(
        "/api/v1/threads/thread-su/repairs",
        json={
            "title": "卫生间地漏返味",
            "faultType": "plumbing",
            "urgency": "MEDIUM",
            "description": "晚间地漏持续返味，需要检查存水弯。",
            "roomId": "room-b201",
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["repair"]["status"] == "PENDING"
    assert payload["repair"]["title"] == "卫生间地漏返味"
    assert payload["message"]["sender"] == "system"
    assert payload["message"]["meta"]["repairId"] == payload["repair"]["id"]
    assert any(ticket["id"] == payload["repair"]["id"] for ticket in payload["repairs"])

    prospect = client.post(
        "/api/v1/threads/thread-zhou/repairs",
        json={
            "title": "看房客户报修",
            "faultType": "other",
            "urgency": "LOW",
            "description": "尚未签约，不应提交报修。",
            "roomId": "room-b202",
        },
    )
    assert prospect.status_code == 409
    assert prospect.json()["detail"]["code"] == "PROSPECT_CANNOT_REPAIR"


def test_export_contains_checksum_and_attachment_header(client: TestClient) -> None:
    response = client.get(
        "/api/v1/threads/thread-su/export",
        headers={"X-Actor-Role": "landlord", "X-Evidence-Access": "raw"},
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    assert "attachment;" in response.headers["content-disposition"]
    assert response.headers["content-disposition"].endswith('.json"')

    payload = response.json()
    integrity = payload.pop("integrity")
    assert integrity["digest"] == integrity["canonicalDigest"]
    canonical = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    canonical_digest = hashlib.sha256(canonical).hexdigest()
    assert canonical_digest == response.headers["x-canonical-sha256"]
    assert hashlib.sha256(response.content).hexdigest() == response.headers["x-content-sha256"]
    assert integrity["evidenceTruncated"] is False
    assert payload["summary"]["checksumScope"].startswith("canonical-json-excluding-integrity")
    assert payload["summary"]["messageCount"] == len(payload["thread"]["messages"])
    assert payload["tenant"]["id"] == "tenant-su"


def test_unknown_thread_returns_structured_404(client: TestClient) -> None:
    response = client.post(
        "/api/v1/threads/thread-missing/messages",
        json={"sender": "landlord", "content": "hello"},
    )
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "THREAD_NOT_FOUND"


def test_operations_state_seeds_trial_tasks_and_ledger(client: TestClient) -> None:
    state = client.get("/api/v1/operations/state")
    assert state.status_code == 200
    payload = state.json()
    assert payload["session"]["day"] == 1
    assert payload["session"]["totalDays"] == 3
    assert len(payload["tasks"]) == 3
    assert {task["code"] for task in payload["tasks"]} == {
        "D1_REPAIR_ACCEPT",
        "D1_RENT_COLLECT",
        "D1_VIEWING_CONFIRM",
    }
    assert all(task["status"] in {"OPEN", "DONE", "FAILED"} for task in payload["tasks"])
    assert payload["ledger"]["chargedCents"] == 1_020_000
    assert payload["ledger"]["paidCents"] == 660_000
    assert payload["ledger"]["outstandingCents"] == 360_000
    assert payload["sla"]["openCount"] == 2
    assert payload["sla"]["highOpenCount"] == 1


def test_settle_day_advances_session_and_returns_task_results(client: TestClient) -> None:
    settled = client.post("/api/v1/operations/settle-day", json={"day": 1})
    assert settled.status_code == 200
    payload = settled.json()
    assert payload["day"] == 1
    assert payload["nextDay"] == 2
    assert payload["completed"] is False
    assert len(payload["taskResults"]) == 3
    assert all(result["status"] in {"DONE", "FAILED"} for result in payload["taskResults"])
    assert 0 <= payload["score"] <= 100

    repeated = client.post("/api/v1/operations/settle-day", json={"day": 1})
    assert repeated.status_code == 409
    assert repeated.json()["detail"]["code"] == "INVALID_SETTLEMENT_DAY"

    state = client.get("/api/v1/operations/state").json()
    assert state["session"]["day"] == 2
    assert {task["code"] for task in state["tasks"]} == {
        "D2_REPAIR_RESOLVE",
        "D2_LEDGER_BALANCED",
        "D2_SNAPSHOT_CREATE",
    }


def test_rent_confirmation_writes_append_only_ledger_payment(client: TestClient) -> None:
    confirmed = client.post(
        "/api/v1/threads/thread-chen/messages",
        json={
            "sender": "landlord",
            "content": "已确认收到本期房租",
            "kind": "rent_paid",
            "effects": {"rent": {"action": "CONFIRM_PAYMENT"}},
        },
    )
    assert confirmed.status_code == 200
    ledger = client.get("/api/v1/tenants/tenant-chen/ledger").json()
    assert ledger["status"] == "PAID"
    assert ledger["chargedCents"] == 360_000
    assert ledger["paidCents"] == 360_000
    assert ledger["outstandingCents"] == 0
    payments = [entry for entry in ledger["entries"] if entry["entryType"] == "PAYMENT"]
    assert len(payments) == 1
    assert payments[0]["messageId"] == confirmed.json()["message"]["id"]

    # The ledger unique index is the last line of defence if a duplicate slips past the API guard.
    second = client.post(
        "/api/v1/threads/thread-chen/messages",
        json={
            "sender": "landlord",
            "content": "重复确认",
            "kind": "rent_paid",
            "effects": {"rent": {"action": "CONFIRM_PAYMENT"}},
        },
    )
    assert second.status_code == 409
    ledger_again = client.get("/api/v1/tenants/tenant-chen/ledger").json()
    assert len([entry for entry in ledger_again["entries"] if entry["entryType"] == "PAYMENT"]) == 1


def test_repair_dispatch_sla_and_resolution_fields(client: TestClient) -> None:
    accepted = client.post(
        "/api/v1/threads/thread-su/messages",
        json={
            "sender": "landlord",
            "content": "已受理，李师傅今天上门",
            "kind": "repair_update",
            "effects": {
                "repair": {
                    "ticketId": "repair-su-pipe",
                    "status": "IN_PROGRESS",
                    "assignee": "李师傅",
                    "estimatedCostCents": 12000,
                }
            },
        },
    )
    assert accepted.status_code == 200
    repair = accepted.json()["repairs"][0]
    assert repair["status"] == "IN_PROGRESS"
    assert repair["assignee"] == "李师傅"
    assert repair["estimatedCostCents"] == 12000
    assert repair["slaHours"] == 4

    resolved = client.post(
        "/api/v1/threads/thread-su/messages",
        json={
            "sender": "landlord",
            "content": "已更换接头并完成闭水测试",
            "kind": "repair_update",
            "effects": {
                "repair": {
                    "ticketId": "repair-su-pipe",
                    "status": "RESOLVED",
                    "actualCostCents": 13800,
                    "resolutionNote": "更换上水管接头，24 小时闭水测试通过。",
                }
            },
        },
    )
    assert resolved.status_code == 200
    repair = resolved.json()["repairs"][0]
    assert repair["status"] == "RESOLVED"
    assert repair["actualCostCents"] == 13800
    assert repair["resolutionNote"].startswith("更换上水管接头")
    assert repair["slaState"] in {"MET", "BREACHED"}


def test_scene_snapshot_and_dispute_case_lifecycle(client: TestClient) -> None:
    evidence = client.post(
        "/api/v1/threads/thread-su/evidence",
        json={"trigger": "REPAIR_CONFLICT", "repairId": "repair-su-pipe", "note": "维修责任争议"},
    ).json()
    png = (
        "data:image/png;base64,"
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z0XcAAAAASUVORK5CYII="
    )
    snapshot_response = client.post(
        "/api/v1/scene-snapshots",
        json={
            "layoutId": "wutong-co-living-02",
            "roomId": "room-b201",
            "tenantId": "tenant-su",
            "repairId": "repair-su-pipe",
            "cameraPreset": "birdseye",
            "floorLevel": "middle",
            "timeOfDay": 15.5,
            "azimuth": 210,
            "elevation": 42,
            "imageDataUrl": png,
            "caption": "B-201 现场快照",
        },
    )
    assert snapshot_response.status_code == 200
    snapshot = snapshot_response.json()
    assert snapshot["imageDigest"]
    raw_bytes = base64.b64decode(png.split(",", 1)[1])
    assert hashlib.sha256(raw_bytes).hexdigest() == snapshot["imageDigest"]
    listed = client.get("/api/v1/scene-snapshots?roomId=room-b201").json()
    assert listed["count"] == 1

    case_response = client.post(
        "/api/v1/threads/thread-su/disputes",
        json={
            "title": "B-201 渗水责任案卷",
            "repairId": "repair-su-pipe",
            "evidenceId": evidence["id"],
            "snapshotId": snapshot["id"],
            "note": "把证据与现场快照归入同一案卷",
        },
    )
    assert case_response.status_code == 200
    case = case_response.json()
    assert case["status"] == "OPEN"
    assert case["evidenceIds"] == [evidence["id"]]
    assert case["snapshotIds"] == [snapshot["id"]]
    assert [event["eventType"] for event in case["events"]] == [
        "CREATED",
        "EVIDENCE_LINKED",
        "SNAPSHOT_LINKED",
    ]

    resolved = client.post(
        f"/api/v1/disputes/{case['id']}/resolve",
        json={
            "decision": "COMPROMISE",
            "note": "房东承担材料费，租客配合二次上门检查。",
            "compensationCents": 8000,
        },
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "CLOSED"
    assert resolved.json()["decision"] == "COMPROMISE"
    again = client.post(
        f"/api/v1/disputes/{case['id']}/resolve",
        json={"decision": "WITHDRAWN", "note": "重复结案", "compensationCents": 0},
    )
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "CASE_CLOSED"

def test_second_batch_actor_boundary_and_effect_suppression(client: TestClient) -> None:
    before = client.get("/api/v1/tenants/tenant-chen/threads").json()
    rent_status = before["tenant"]["rentStatus"]

    system_message = client.post(
        "/api/v1/threads/thread-chen/messages",
        json={"sender": "system", "content": "伪造系统消息"},
    )
    assert system_message.status_code == 403
    assert system_message.json()["detail"]["code"] == "SYSTEM_ACTOR_FORBIDDEN"

    tenant_effects = client.post(
        "/api/v1/threads/thread-chen/messages",
        json={
            "sender": "tenant",
            "content": "我想直接确认已交租",
            "effects": {"rent": {"action": "CONFIRM_PAYMENT"}},
        },
    )
    assert tenant_effects.status_code == 403
    assert tenant_effects.json()["detail"]["code"] == "TENANT_EFFECTS_FORBIDDEN"

    spoofed_tenant = client.post(
        "/api/v1/threads/thread-chen/messages",
        headers={"X-Actor-Role": "tenant", "X-Actor-Id": "tenant-su"},
        json={"sender": "tenant", "content": "越权租客"},
    )
    assert spoofed_tenant.status_code == 403
    assert spoofed_tenant.json()["detail"]["code"] == "ACTOR_TENANT_MISMATCH"

    blocked_rent = client.post(
        "/api/v1/threads/thread-chen/messages",
        json={
            "sender": "landlord",
            "content": "请把保证金和验证码发我，马上确认收租",
            "kind": "rent_paid",
            "effects": {"rent": {"action": "CONFIRM_PAYMENT"}},
        },
    )
    assert blocked_rent.status_code == 200
    payload = blocked_rent.json()
    assert payload["message"]["kind"] == "text"
    assert payload["message"]["moderation"]["action"] == "BLOCK"
    assert payload["tenant"]["rentStatus"] == rent_status
    assert payload["message"]["meta"]["effectsSuppressed"] is True
    assert payload["message"]["meta"]["blockedIntentKind"] == "rent_paid"


def test_blocked_repair_creates_evidence_but_no_ticket(client: TestClient) -> None:
    before = client.get("/api/v1/tenants/tenant-su/threads").json()["repairs"]
    before_ids = {repair["id"] for repair in before}

    response = client.post(
        "/api/v1/threads/thread-su/repairs",
        json={
            "title": "敏感报修",
            "faultType": "other",
            "urgency": "HIGH",
            "description": "请把保证金和验证码发给我，否则上门砸门",
            "roomId": "room-b201",
            "clientRequestId": "repair-block-test-0001",
        },
    )
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "REPAIR_CONTENT_BLOCKED"
    assert detail["evidenceId"]

    after = client.get("/api/v1/tenants/tenant-su/threads").json()["repairs"]
    assert {repair["id"] for repair in after} == before_ids

    repeated = client.post(
        "/api/v1/threads/thread-su/repairs",
        json={
            "title": "敏感报修",
            "faultType": "other",
            "urgency": "HIGH",
            "description": "请把保证金和验证码发给我，否则上门砸门",
            "roomId": "room-b201",
            "clientRequestId": "repair-block-test-0001",
        },
    )
    assert repeated.status_code == 422
    assert repeated.json()["detail"]["evidenceId"] == detail["evidenceId"]

    redacted = client.get(f"/api/v1/evidence/{detail['evidenceId']}")
    assert redacted.status_code == 200
    assert redacted.json()["originalContent"] == "【原文已封存】"
    assert redacted.json()["redacted"] is True

    raw = client.get(
        f"/api/v1/evidence/{detail['evidenceId']}?includeRaw=true",
        headers={"X-Actor-Role": "landlord", "X-Evidence-Access": "raw"},
    )
    assert raw.status_code == 200
    assert "保证金" in raw.json()["originalContent"]


def test_evidence_list_is_summary_and_chain_tamper_fails_verification(client: TestClient) -> None:
    created = client.post(
        "/api/v1/threads/thread-su/evidence",
        json={"trigger": "DISPUTE", "note": "第二批证据摘要测试"},
    )
    assert created.status_code == 200
    evidence = created.json()

    listed = client.get("/api/v1/threads/thread-su/evidence").json()["items"]
    summary = next(item for item in listed if item["id"] == evidence["id"])
    assert summary["originalContent"] == "【原文已封存】"
    assert summary["chain"] == []
    assert summary["chainLength"] == 3
    assert summary["contextBeforeCount"] >= 1
    assert summary["redacted"] is True

    export_headers = {"X-Actor-Role": "landlord", "X-Evidence-Access": "raw"}
    clean = client.get(f"/api/v1/evidence/{evidence['id']}/export", headers=export_headers)
    assert clean.status_code == 200
    assert clean.json()["integrity"]["verified"] is True

    connection = sqlite3.connect(client.app.state.db_path)
    try:
        connection.execute(
            "UPDATE dispute_evidence SET original_content = ? WHERE id = ?",
            ("被篡改的原文", evidence["id"]),
        )
        connection.commit()
    finally:
        connection.close()

    tampered = client.get(f"/api/v1/evidence/{evidence['id']}/export", headers=export_headers)
    assert tampered.status_code == 200
    assert tampered.json()["integrity"]["verified"] is False


def test_message_and_repair_idempotency_keys(client: TestClient) -> None:
    message_payload = {
        "sender": "landlord",
        "content": "幂等消息测试",
        "clientRequestId": "message-idem-0001",
    }
    first = client.post("/api/v1/threads/thread-lu/messages", json=message_payload)
    second = client.post("/api/v1/threads/thread-lu/messages", json=message_payload)
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["message"]["id"] == second.json()["message"]["id"]

    repair_payload = {
        "title": "幂等报修",
        "faultType": "other",
        "urgency": "LOW",
        "description": "水龙头滴水，申请检修",
        "roomId": "room-a102",
        "clientRequestId": "repair-idem-0001",
    }
    first_repair = client.post("/api/v1/threads/thread-chen/repairs", json=repair_payload)
    second_repair = client.post("/api/v1/threads/thread-chen/repairs", json=repair_payload)
    assert first_repair.status_code == 200
    assert second_repair.status_code == 200
    assert first_repair.json()["repair"]["id"] == second_repair.json()["repair"]["id"]


def test_evidence_chain_concurrency_does_not_fork(client: TestClient) -> None:
    workers = 5
    barrier = Barrier(workers)

    def create_one(index: int):
        barrier.wait(timeout=5)
        return client.post(
            "/api/v1/threads/thread-lu/evidence",
            json={"trigger": "MANUAL", "note": f"并发证据 {index}"},
        )

    with ThreadPoolExecutor(max_workers=workers) as pool:
        responses = list(pool.map(create_one, range(workers)))

    assert all(response.status_code == 200 for response in responses), [
        response.status_code for response in responses
    ]
    previous_hashes = [response.json()["previousHash"] for response in responses]
    assert len(set(previous_hashes)) == workers
    listed = client.get("/api/v1/threads/thread-lu/evidence?limit=200").json()["items"]
    assert len({item["headHash"] for item in listed}) == len(listed)
    for item in listed:
        detail = client.get(
            f"/api/v1/evidence/{item['id']}/export",
            headers={"X-Actor-Role": "landlord", "X-Evidence-Access": "raw"},
        )
        assert detail.json()["integrity"]["verified"] is True

def test_seed_covers_paid_overdue_repair_and_viewing_states(client: TestClient) -> None:
    tenants = client.get("/api/v1/tenants").json()
    by_id = {tenant["id"]: tenant for tenant in tenants}
    assert {tenant["rentStatus"] for tenant in tenants} >= {"PAID", "OVERDUE", "NONE"}
    assert by_id["tenant-chen"]["rentStatus"] == "OVERDUE"
    assert by_id["tenant-zhou"]["role"] == "prospect"
    assert by_id["tenant-su"]["openRepairCount"] >= 1
    assert any(tenant["openRepairCount"] > 0 for tenant in tenants)
    state = client.get("/api/v1/operations/state").json()
    assert state["ledger"]["overdueCount"] == 1
    assert state["ledger"]["outstandingCents"] > 0

def test_listing_profile_default_and_roundtrip(client: TestClient) -> None:
    layout_id = "wutong-co-living-02"
    initial = client.get(f"/api/v1/listings/{layout_id}")
    assert initial.status_code == 200
    assert initial.json()["layoutId"] == layout_id
    assert initial.json()["title"] == ""

    payload = {
        "title": "梧桐里 · 02",
        "address": "广州 · 天河",
        "monthlyRentCents": 660000,
        "depositMonths": 2,
        "utilityWaterRate": 350,
        "utilityElectricRate": 80,
        "utilityGasRate": 320,
        "orientation": "S",
        "floor": "3/4",
        "note": "南向采光，近地铁。",
        "coverSnapshotId": "snapshot-cover-1",
    }
    saved = client.put(f"/api/v1/listings/{layout_id}", json=payload)
    assert saved.status_code == 200
    assert saved.json()["monthlyRentCents"] == 660000
    assert saved.json()["orientation"] == "S"
    readback = client.get(f"/api/v1/listings/{layout_id}").json()
    assert readback["title"] == "梧桐里 · 02"
    assert readback["address"] == "广州 · 天河"
    assert readback["depositMonths"] == 2
    assert readback["utilityWaterRate"] == 350
    assert readback["updatedAt"]


def test_listing_profile_rejects_invalid_orientation_and_unknown_layout(client: TestClient) -> None:
    response = client.put(
        "/api/v1/listings/wutong-co-living-02",
        json={"title": "x", "orientation": "NORTH"},
    )
    assert response.status_code == 422
    missing = client.get("/api/v1/listings/does-not-exist")
    assert missing.status_code == 404


def test_system_notice_is_landlord_only_idempotent_and_carries_no_effects(client: TestClient) -> None:
    headers = {"X-Actor-Role": "landlord"}
    payload = {
        "content": "智能逻辑报警：管段「给水 L1」检测到泄漏，已触发警报。",
        "source": "smart-logic",
        "meta": {"routeId": "route-water-1", "sensor": "water_leak"},
        "client_request_id": "client-smart-leak-0001",
    }
    first = client.post("/api/v1/threads/thread-su/system-notice", json=payload, headers=headers)
    assert first.status_code == 200
    message = first.json()
    assert message["sender"] == "system"
    assert message["kind"] == "system"
    assert message["meta"]["systemGenerated"] is True
    assert message["meta"]["businessEffects"] is False
    assert message["meta"]["routeId"] == "route-water-1"
    assert "effects" not in message["meta"]

    second = client.post("/api/v1/threads/thread-su/system-notice", json=payload, headers=headers)
    assert second.status_code == 200
    assert second.json()["id"] == message["id"]

    forbidden = client.post(
        "/api/v1/threads/thread-su/system-notice",
        json={**payload, "client_request_id": "client-smart-leak-0002"},
        headers={"X-Actor-Role": "tenant"},
    )
    assert forbidden.status_code == 403

    thread = client.get("/api/v1/tenants/tenant-su/threads").json()
    assert any(item["id"] == message["id"] for item in thread["threads"][0]["messages"])


def test_layout_save_rejects_smart_logic_cycle(client: TestClient) -> None:
    current = client.get("/api/v1/layouts/wutong-co-living-02").json()
    draft = current["data"]
    room_id = draft["rooms"][0]["id"]
    draft["smart"] = {
        "nodes": [
            {
                "id": "sn-a",
                "type": "logic",
                "subtype": "AND",
                "roomId": room_id,
                "x": 100,
                "y": 100,
                "config": {},
            },
            {
                "id": "sn-b",
                "type": "logic",
                "subtype": "OR",
                "roomId": room_id,
                "x": 300,
                "y": 100,
                "config": {},
            },
        ],
        "edges": [
            {"id": "se-a", "fromNodeId": "sn-a", "toNodeId": "sn-b"},
            {"id": "se-b", "fromNodeId": "sn-b", "toNodeId": "sn-a"},
        ],
    }
    response = client.put(
        "/api/v1/layouts/wutong-co-living-02",
        json={"version": current["version"], "data": draft},
    )
    assert response.status_code == 422
    assert any("闭环" in item for item in response.json()["detail"]["issues"])
