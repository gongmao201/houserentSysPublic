from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.routers import chat


@pytest.fixture()
def client(tmp_path) -> TestClient:
    app = create_app(tmp_path / "chat-test.db", seed=True)
    with TestClient(app) as test_client:
        yield test_client


def post(client: TestClient, **overrides):
    payload = {
        "tenant_name": "房东",
        "persona": "房东本人",
        "incoming": "这个月房租能晚两天吗？",
        "facts": ["房间：主卧 A", "月租：3200 元"],
        "history": [],
        "model": "qwen2.5:7b",
        "mode": "landlord_draft",
    }
    payload.update(overrides)
    return client.post("/api/v1/chat/tenant-reply", json=payload)


def test_landlord_draft_passes_relevant_reply(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_chat(messages, **kwargs):
        return {"reply": "可以，最晚明天 12:00 前在站内账单转，我到账后核销。", "model": "qwen2.5:7b", "latency_ms": 900}

    monkeypatch.setattr(chat.llm, "chat", fake_chat)
    response = post(client)
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "ollama"
    assert "账单" in body["reply"]


def test_landlord_draft_blocks_off_platform_contact(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_chat(messages, **kwargs):
        return {"reply": "行，你电话联系我吧，微信同号。", "model": "qwen2.5:7b", "latency_ms": 900}

    monkeypatch.setattr(chat.llm, "chat", fake_chat)
    body = post(client).json()
    assert body["provider"] == "fallback"
    assert "电话" not in body["reply"]
    assert body["fallback_reason"]


def test_landlord_draft_rejects_unrelated_reply(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_chat(messages, **kwargs):
        return {"reply": "不客气，有事再联系。", "model": "qwen2.5:7b", "latency_ms": 900}

    monkeypatch.setattr(chat.llm, "chat", fake_chat)
    body = post(client).json()
    assert body["provider"] == "fallback"
    assert "账单" in body["reply"]


def test_landlord_draft_does_not_chase_settled_rent(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_chat(messages, **kwargs):
        return {"reply": "不客气，请注意卫生并按时缴纳下月租金。", "model": "qwen2.5:3b", "latency_ms": 3000}

    monkeypatch.setattr(chat.llm, "chat", fake_chat)
    body = post(client, incoming="收到，账单显示已结清了，谢谢房东。").json()
    assert body["provider"] == "fallback"
    assert "核销" in body["reply"]
    assert "下月" not in body["reply"]


def test_tenant_reply_falls_back_when_ollama_is_down(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def broken_chat(messages, **kwargs):
        raise chat.llm.OllamaUnavailable("connection refused")

    monkeypatch.setattr(chat.llm, "chat", broken_chat)
    body = post(client, mode="tenant_reply", incoming="卫生间漏水了，师傅什么时候来？").json()
    assert body["provider"] == "fallback"
    assert "师傅" in body["reply"]
