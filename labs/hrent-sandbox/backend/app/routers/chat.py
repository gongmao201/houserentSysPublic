from __future__ import annotations

from typing import Literal
import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services import llm

router = APIRouter(prefix="/api/v1/chat", tags=["chat"])


class ChatTurn(BaseModel):
    role: Literal["system", "user", "assistant"] = "user"
    content: str = Field(min_length=1, max_length=600)


class TenantReplyInput(BaseModel):
    tenant_name: str = Field(default="租客", max_length=40)
    persona: str = Field(default="", max_length=200)
    incoming: str = Field(min_length=1, max_length=600)
    facts: list[str] = Field(default_factory=list, max_length=8)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)
    model: str | None = None
    temperature: float = Field(default=0.6, ge=0.0, le=1.5)
    mode: Literal["tenant_reply", "landlord_draft"] = "tenant_reply"


class TenantReplyOutput(BaseModel):
    reply: str
    provider: Literal["ollama", "fallback"]
    model: str
    latency_ms: int
    fallback_reason: str | None = None


FALLBACK_REPLIES = {
    "rent": "收到，我这周内把房租转到站内账单，麻烦先别停水停网。",
    "repair": "好的，我在家等师傅，来之前麻烦站内说一声。",
    "viewing": "好的，我按这个时间到，到楼下再联系你。",
    "noise": "抱歉，我今晚注意一下，尽量不吵到邻居。",
    "default": "收到，我这边安排一下，有进展在站内回你。",
}


def fallback_reply(incoming: str) -> str:
    text = incoming
    if any(word in text for word in ("房租", "租金", "催", "逾期", "支付")):
        return FALLBACK_REPLIES["rent"]
    if any(word in text for word in ("维修", "师傅", "漏水", "报修", "工单")):
        return FALLBACK_REPLIES["repair"]
    if any(word in text for word in ("看房", "预约", "参观", "户型")):
        return FALLBACK_REPLIES["viewing"]
    if any(word in text for word in ("吵", "噪音", "消杀", "保洁")):
        return FALLBACK_REPLIES["noise"]
    return FALLBACK_REPLIES["default"]


def fallback_landlord_reply(incoming: str) -> str:
    text = incoming
    if any(word in text for word in ("已结清", "结清", "已付", "付了", "已转", "到账")):
        return "收到，账单我这边同步核销，后续有问题站内说。"
    if any(word in text for word in ("房租", "租金", "催", "逾期", "支付", "转账", "账单", "押金", "水电")):
        return "收到，请最晚明天 12:00 前在站内账单完成支付，我到账后核销。"
    if any(word in text for word in ("维修", "师傅", "漏水", "报修", "空调", "门锁")):
        return "我先登记工单，师傅今天下午上门，出发前站内通知你。"
    if any(word in text for word in ("看房", "预约", "参观", "户型")):
        return "可以，先看 3D 参观链接，周六上午 10:00 到现场，我带你走一遍。"
    if any(word in text for word in ("便宜", "优惠", "预算", "价格")):
        return "价格已是底价，可以月付押一付一，年付再谈。"
    if any(word in text for word in ("合同", "签约", "退租", "押金")):
        return "合同走平台标准模板，条款可在站内查看，确认后再签。"
    if any(word in text for word in ("吵", "噪音", "保洁", "垃圾")):
        return "我今晚提醒邻居，周六再安排一次公共区域保洁。"
    return "收到，我按这个安排推进，有进展在站内同步。"


RISK_PATTERN = re.compile(r"微信号|加微信|手机号|电话联系|打我电话|联系方式|银行卡|支付宝|二维码|私下转账|加我好友|支付宝口令")

INTENT_GUARDS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "rent": (("房租", "租金", "催", "逾期", "支付", "转账", "账单", "押金", "水电"), ("房租", "租金", "账单", "支付", "转账", "转", "到账", "押金")),
    "repair": (("维修", "师傅", "漏水", "报修", "空调", "门锁", "跳闸"), ("维修", "师傅", "上门", "工单", "处理", "修")),
    "viewing": (("看房", "预约", "参观", "户型"), ("看房", "参观", "户型", "周六", "周日", "上午", "下午", "点", "链接")),
    "facility": (("家具", "冰箱", "洗衣", "热水", "空调", "采光", "面积"), ("家具", "冰箱", "洗衣", "热水", "空调", "采光", "都有", "齐全")),
    "price": (("便宜", "优惠", "预算", "价格", "多少钱"), ("价格", "优惠", "月付", "年付", "预算", "底价", "押一付一")),
}


def reply_fits_intent(incoming: str, reply: str) -> bool:
    """避免模型答非所问：命中租客意图但回复完全没接住时，退回规则话术。"""
    if re.search(r"已结清|结清|已付|付了|已转|到账", incoming):
        if any(word in reply for word in ("缴纳", "请按时", "下月", "下期", "催")):
            return False
        return any(word in reply for word in ("核销", "收到", "谢谢", "账单", "结清"))
    for triggers, expected in INTENT_GUARDS.values():
        if any(word in incoming for word in triggers):
            return any(word in reply for word in expected)
    return True


def safe_reply(reply: str, incoming: str, fallback: str) -> tuple[str, str | None]:
    if RISK_PATTERN.search(reply):
        return fallback, "reply contained off-platform contact"
    if not reply_fits_intent(incoming, reply):
        return fallback, "reply did not address the incoming intent"
    return reply, None


@router.get("/health")
async def chat_health() -> dict[str, object]:
    try:
        models = await llm.list_models()
    except Exception as cause:  # noqa: BLE001 - 健康检查只需报告状态
        return {
            "reachable": False,
            "base_url": llm.OLLAMA_BASE_URL,
            "default_model": llm.DEFAULT_CHAT_MODEL,
            "models": [],
            "error": str(cause),
        }
    return {
        "reachable": True,
        "base_url": llm.OLLAMA_BASE_URL,
        "default_model": llm.DEFAULT_CHAT_MODEL,
        "eval_model": llm.EVAL_CHAT_MODEL,
        "fast_model": llm.FAST_CHAT_MODEL,
        "models": models,
    }


@router.post("/tenant-reply", response_model=TenantReplyOutput)
async def tenant_reply(payload: TenantReplyInput) -> TenantReplyOutput:
    if payload.mode == "landlord_draft":
        messages = llm.build_landlord_messages(
            landlord_name=payload.tenant_name,
            facts=payload.facts,
            history=[turn.model_dump() for turn in payload.history],
            incoming=payload.incoming,
        )
        fallback = fallback_landlord_reply(payload.incoming)
    else:
        messages = llm.build_tenant_messages(
            tenant_name=payload.tenant_name,
            persona=payload.persona,
            facts=payload.facts,
            history=[turn.model_dump() for turn in payload.history],
            incoming=payload.incoming,
        )
        fallback = fallback_reply(payload.incoming)
    try:
        result = await llm.chat(
            messages,
            model=payload.model,
            temperature=payload.temperature,
            max_tokens=90,
            timeout=14.0,
        )
        reply = str(result["reply"])[:120]
        reply, rejection = safe_reply(reply, payload.incoming, fallback)
        return TenantReplyOutput(
            reply=reply,
            provider="ollama" if rejection is None else "fallback",
            model=str(result["model"]),
            latency_ms=int(result["latency_ms"]),
            fallback_reason=rejection,
        )
    except llm.OllamaUnavailable as cause:
        return TenantReplyOutput(
            reply=fallback,
            provider="fallback",
            model=payload.model or llm.DEFAULT_CHAT_MODEL,
            latency_ms=0,
            fallback_reason=str(cause)[:160],
        )
