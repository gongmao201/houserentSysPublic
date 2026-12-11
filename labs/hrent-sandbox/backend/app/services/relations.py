from __future__ import annotations

import sqlite3
from datetime import datetime, timezone


def _clamp(value: int) -> int:
    return max(0, min(100, int(value)))


def _mood(trust: int, anxiety: int, satisfaction: int) -> str:
    if anxiety >= 65:
        return "anxious"
    if trust < 35 or satisfaction < 30:
        return "upset"
    if satisfaction >= 72 and anxiety <= 35:
        return "pleased"
    return "calm"


def tenant_relation(row: sqlite3.Row) -> dict[str, int | str]:
    keys = set(row.keys())
    trust = int(row["trust_score"]) if "trust_score" in keys else 50
    anxiety = int(row["anxiety_score"]) if "anxiety_score" in keys else 30
    satisfaction = int(row["satisfaction_score"]) if "satisfaction_score" in keys else 50
    mood = str(row["mood"]) if "mood" in keys else _mood(trust, anxiety, satisfaction)
    return {
        "trustScore": trust,
        "anxietyScore": anxiety,
        "satisfactionScore": satisfaction,
        "mood": mood,
    }


def apply_relation_delta(
    connection: sqlite3.Connection,
    tenant_id: str,
    *,
    trust: int = 0,
    anxiety: int = 0,
    satisfaction: int = 0,
) -> dict[str, int | str]:
    row = connection.execute("SELECT * FROM tenants WHERE id = ?", (tenant_id,)).fetchone()
    if row is None:
        return {"trustScore": 50, "anxietyScore": 30, "satisfactionScore": 50, "mood": "calm"}
    current = tenant_relation(row)
    next_trust = _clamp(int(current["trustScore"]) + trust)
    next_anxiety = _clamp(int(current["anxietyScore"]) + anxiety)
    next_satisfaction = _clamp(int(current["satisfactionScore"]) + satisfaction)
    mood = _mood(next_trust, next_anxiety, next_satisfaction)
    connection.execute(
        """
        UPDATE tenants
           SET trust_score = ?, anxiety_score = ?, satisfaction_score = ?, mood = ?
         WHERE id = ?
        """,
        (next_trust, next_anxiety, next_satisfaction, mood, tenant_id),
    )
    return {
        "trustScore": next_trust,
        "anxietyScore": next_anxiety,
        "satisfactionScore": next_satisfaction,
        "mood": mood,
    }


REACTION_TEXT: dict[str, str] = {
    "RENT_PAID": "房租到账了，我这边安心多了。",
    "RENT_REMIND": "我看到了，这两天资金有点紧，我会尽快处理。",
    "REPAIR_ACCEPT": "师傅大概什么时候到？卫生间还在渗水，我尽量在家等。",
    "REPAIR_RESOLVE": "终于修好了，谢谢房东，地面我一会儿擦干。",
    "VIEWING_CONFIRM": "好的，我周六上午十点准时到，麻烦把门禁方式发我。",
    "MESSAGE_BLOCKED": "刚才那条消息怎么没发出去？我们还能正常沟通吗？",
    "DISPUTE_COMPROMISE": "这个处理方式我能接受，希望后面按约定执行。",
    "DISPUTE_TENANT_WIN": "谢谢你把责任说清楚，我会按调解结果配合。",
    "DISPUTE_LANDLORD_WIN": "我保留自己的看法，但会先把眼前的问题处理掉。",
}


def reaction_payload(
    tenant_id: str,
    action: str,
    relation: dict[str, int | str],
    *,
    trust_delta: int = 0,
    anxiety_delta: int = 0,
    satisfaction_delta: int = 0,
) -> dict[str, object]:
    return {
        "tenantId": tenant_id,
        "action": action,
        "text": REACTION_TEXT.get(action, "我收到了，会继续跟进。"),
        "mood": str(relation["mood"]),
        "trustDelta": trust_delta,
        "anxietyDelta": anxiety_delta,
        "satisfactionDelta": satisfaction_delta,
        "trustScore": int(relation["trustScore"]),
        "anxietyScore": int(relation["anxietyScore"]),
        "satisfactionScore": int(relation["satisfactionScore"]),
        "at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
    }
