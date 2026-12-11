from __future__ import annotations

import json
import sqlite3

from app.schemas import (
    Message,
    ModerationDecision,
    ModerationFlag,
    RepairEvent,
    RepairTicket,
    Tenant,
    TenantSummary,
    Thread,
)
from app.services.relations import tenant_relation
from app.services.sla import sla_meta


def tenant_from_row(row: sqlite3.Row) -> Tenant:
    return Tenant(
        id=row["id"],
        name=row["name"],
        role=row["role"],
        room_id=row["room_id"],
        room_label=row["room_label"],
        monthly_rent_cents=row["monthly_rent_cents"],
        rent_status=row["rent_status"],
        rent_due_date=row["rent_due_date"],
        paid_at=row["paid_at"],
        lease_start=row["lease_start"],
        lease_end=row["lease_end"],
        avatar_tone=row["avatar_tone"],
        **tenant_relation(row),
    )


def get_tenant(connection: sqlite3.Connection, tenant_id: str) -> Tenant | None:
    row = connection.execute("SELECT * FROM tenants WHERE id = ?", (tenant_id,)).fetchone()
    return tenant_from_row(row) if row else None


def _redact_flag(flag: dict) -> dict:
    redacted = dict(flag)
    redacted["excerpt"] = "【原文已封存】"
    redacted["start"] = 0
    redacted["end"] = 0
    return redacted


def message_from_row(row: sqlite3.Row) -> Message:
    raw_flags = json.loads(row["flags_json"] or "[]")
    try:
        moderation_raw = json.loads(row["moderation_json"] or "null")
    except (TypeError, json.JSONDecodeError):
        moderation_raw = None
    moderation = ModerationDecision.model_validate(moderation_raw) if moderation_raw else None
    redact = bool(moderation and moderation.action in {"TRUNCATE", "BLOCK"})
    flags = [_redact_flag(flag) if redact else flag for flag in raw_flags]
    if moderation and redact:
        moderation = moderation.model_copy(
            update={
                "rule_hits": [
                    hit.model_copy(update={"excerpt": "【原文已封存】", "start": 0, "end": 0})
                    for hit in moderation.rule_hits
                ]
            }
        )
    content = row["display_content"] or row["content"]
    return Message(
        id=row["id"],
        thread_id=row["thread_id"],
        sender=row["sender"],
        kind=row["kind"],
        content=content,
        flags=[ModerationFlag.model_validate(flag) for flag in flags],
        moderation=moderation,
        evidence_id=row["evidence_id"] if "evidence_id" in row.keys() else None,
        meta=json.loads(row["meta_json"] or "{}"),
        created_at=row["created_at"],
    )


def get_message(connection: sqlite3.Connection, message_id: str) -> Message:
    row = connection.execute("SELECT * FROM messages WHERE id = ?", (message_id,)).fetchone()
    if row is None:
        raise LookupError(message_id)
    return message_from_row(row)


def messages_for_thread(connection: sqlite3.Connection, thread_id: str) -> list[Message]:
    rows = connection.execute(
        "SELECT * FROM messages WHERE thread_id = ? ORDER BY created_at ASC, rowid ASC",
        (thread_id,),
    ).fetchall()
    return [message_from_row(row) for row in rows]


def thread_from_row(connection: sqlite3.Connection, row: sqlite3.Row) -> Thread:
    return Thread(
        id=row["id"],
        tenant_id=row["tenant_id"],
        title=row["title"],
        type=row["type"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        messages=messages_for_thread(connection, row["id"]),
    )


def threads_for_tenant(connection: sqlite3.Connection, tenant_id: str) -> list[Thread]:
    rows = connection.execute(
        "SELECT * FROM threads WHERE tenant_id = ? ORDER BY updated_at DESC",
        (tenant_id,),
    ).fetchall()
    return [thread_from_row(connection, row) for row in rows]


def repair_from_row(row: sqlite3.Row) -> RepairTicket:
    history = [RepairEvent.model_validate(item) for item in json.loads(row["history_json"] or "[]")]
    meta = sla_meta(row)
    return RepairTicket(
        id=row["id"],
        thread_id=row["thread_id"],
        tenant_id=row["tenant_id"],
        room_id=row["room_id"],
        title=row["title"],
        fault_type=row["fault_type"],
        urgency=row["urgency"],
        description=row["description"],
        status=row["status"],
        assignee=row["assignee"] if "assignee" in row.keys() else None,
        sla_hours=int(meta["slaHours"]),
        sla_due_at=str(meta["slaDueAt"]),
        sla_state=str(meta["slaState"]),  # type: ignore[arg-type]
        estimated_cost_cents=row["estimated_cost_cents"] if "estimated_cost_cents" in row.keys() else None,
        actual_cost_cents=row["actual_cost_cents"] if "actual_cost_cents" in row.keys() else None,
        resolution_note=row["resolution_note"] if "resolution_note" in row.keys() else None,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        resolved_at=row["resolved_at"],
        history=history,
    )


def repairs_for_tenant(connection: sqlite3.Connection, tenant_id: str) -> list[RepairTicket]:
    rows = connection.execute(
        "SELECT * FROM repairs WHERE tenant_id = ? ORDER BY created_at DESC",
        (tenant_id,),
    ).fetchall()
    return [repair_from_row(row) for row in rows]


def repairs_for_thread(connection: sqlite3.Connection, thread_id: str) -> list[RepairTicket]:
    rows = connection.execute(
        "SELECT * FROM repairs WHERE thread_id = ? ORDER BY created_at DESC",
        (thread_id,),
    ).fetchall()
    return [repair_from_row(row) for row in rows]


def tenant_summaries(connection: sqlite3.Connection) -> list[TenantSummary]:
    rows = connection.execute(
        """
        SELECT t.*,
               (SELECT COUNT(*) FROM threads th WHERE th.tenant_id = t.id) AS thread_count,
               (SELECT COUNT(*) FROM repairs rp WHERE rp.tenant_id = t.id AND rp.status != 'RESOLVED')
                   AS open_repair_count,
               (SELECT m.created_at FROM messages m
                  JOIN threads th ON th.id = m.thread_id
                 WHERE th.tenant_id = t.id
                 ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_message_at,
               (SELECT COALESCE(m.display_content, m.content) FROM messages m
                  JOIN threads th ON th.id = m.thread_id
                 WHERE th.tenant_id = t.id
                 ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_message_preview
          FROM tenants t
         ORDER BY CASE t.role WHEN 'tenant' THEN 0 ELSE 1 END, t.room_label ASC
        """
    ).fetchall()
    summaries: list[TenantSummary] = []
    for row in rows:
        tenant = tenant_from_row(row)
        preview = row["last_message_preview"]
        summaries.append(
            TenantSummary(
                **tenant.model_dump(),
                thread_count=row["thread_count"],
                open_repair_count=row["open_repair_count"],
                last_message_at=row["last_message_at"],
                last_message_preview=(preview[:46] + "…") if preview and len(preview) > 46 else preview,
            )
        )
    return summaries
