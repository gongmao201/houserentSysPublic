from __future__ import annotations

import os
import time
from typing import Any

import httpx

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
DEFAULT_CHAT_MODEL = os.getenv("OLLAMA_CHAT_MODEL", "qwen2.5:3b")
EVAL_CHAT_MODEL = os.getenv("OLLAMA_EVAL_MODEL", "qwen2.5:7b")
FAST_CHAT_MODEL = os.getenv("OLLAMA_FAST_MODEL", "qwen2.5:3b")


class OllamaUnavailable(RuntimeError):
    pass


async def list_models(timeout: float = 4.0) -> list[str]:
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.get(f"{OLLAMA_BASE_URL}/api/tags")
        response.raise_for_status()
        payload = response.json()
    return [item["name"] for item in payload.get("models", [])]


async def chat(
    messages: list[dict[str, str]],
    *,
    model: str | None = None,
    temperature: float = 0.6,
    max_tokens: int = 120,
    timeout: float = 15.0,
) -> dict[str, Any]:
    """调用本地 ollama；失败时抛 OllamaUnavailable，由调用方降级到规则回复。"""
    target_model = model or DEFAULT_CHAT_MODEL
    payload = {
        "model": target_model,
        "messages": messages,
        "stream": False,
        "keep_alive": "30m",
        "options": {"temperature": temperature, "num_predict": max_tokens, "repeat_penalty": 1.18, "num_ctx": 2048},
    }
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(f"{OLLAMA_BASE_URL}/api/chat", json=payload)
            response.raise_for_status()
            body = response.json()
    except httpx.HTTPError as cause:  # 连接失败 / 超时 / 非 2xx
        raise OllamaUnavailable(str(cause)) from cause
    reply = ((body.get("message") or {}).get("content") or "").strip()
    if not reply:
        raise OllamaUnavailable("ollama returned an empty reply")
    return {
        "reply": reply,
        "model": target_model,
        "latency_ms": round((time.perf_counter() - started) * 1000),
        "eval_count": body.get("eval_count"),
    }


SYSTEM_PROMPT = """你在一款「房东模拟器」里扮演租客，正在用手机和房东站内聊天。
规则：
1. 只输出一句中文口语回复，不超过 40 个字，不要解释、不要角色说明、不要心理描写。
2. 用第一人称直接回答房东刚问的事；不要复述系统给出的事实清单，不要第三人称描述自己（例如「小林，你……」是错的）。
3. 语气像真实租客：报修说清现象，催租说清哪天能转，看房给出具体时段，议价给出预算或付款方式。
4. 不重复房东已经说过的话；每次回复至少推进一个信息点（时间、地点、金额、是否在家、下一步动作）。
5. 不给手机号、微信、二维码、银行卡等站外信息；涉及转账只说「站内账单」。
6. 不承诺减免租金、不威胁、不辱骂；不确定的事说「我问一下再回你」。
7. 涉及上门维修，要说明家里是否有人、希望提前多久通知。
"""


LANDLORD_SYSTEM_PROMPT = """你在一款「房东模拟器」里扮演房东，正在用手机和租客站内聊天。
规则：
1. 只输出一句中文口语回复，不超过 40 个字，不要解释、不要角色说明、不要心理描写。
2. 用第一人称直接回应租客刚说的事，给出明确的下一步：时间、地点、金额、上门安排或站内操作。
3. 语气专业、克制、有边界：不承诺减免、不威胁、不辱骂、不透露其他租客信息。
4. 涉及钱只说「站内账单」；不给手机号、微信、二维码、银行卡，也不要提「电话联系」或「打电话」，所有沟通留在站内。
5. 能一句话解决就不追问；必须确认时只问一个最关键的问题。
6. 报修类先登记工单再约时间；看房类给具体时段并提示可以先看 3D 参观链接。
"""


def build_landlord_messages(
    *,
    landlord_name: str,
    facts: list[str],
    history: list[dict[str, str]],
    incoming: str,
) -> list[dict[str, str]]:
    """房东代写：history 里 landlord 记为 assistant，tenant 记为 user。"""
    context_lines = [f"房东：{landlord_name or '房东'}"]
    if facts:
        context_lines.append(f"房源事实：{'；'.join(facts[:4])}")
    system = LANDLORD_SYSTEM_PROMPT + "\n" + "\n".join(context_lines)
    trimmed = [item for item in history[-6:] if item.get("content")]
    messages = [{"role": "system", "content": system}]
    messages.extend({"role": item.get("role", "user"), "content": item["content"]} for item in trimmed)
    messages.append({"role": "user", "content": incoming})
    return messages


def build_tenant_messages(
    *,
    tenant_name: str,
    persona: str,
    facts: list[str],
    history: list[dict[str, str]],
    incoming: str,
) -> list[dict[str, str]]:
    context_lines = [f"租客：{tenant_name}"]
    if persona:
        context_lines.append(f"性格：{persona}")
    if facts:
        context_lines.append(f"当前事实：{'；'.join(facts[:4])}")
    system = SYSTEM_PROMPT + "\n" + "\n".join(context_lines)
    trimmed = [item for item in history[-6:] if item.get("content")]
    messages = [{"role": "system", "content": system}]
    messages.extend({"role": item.get("role", "user"), "content": item["content"]} for item in trimmed)
    messages.append({"role": "user", "content": incoming})
    return messages
