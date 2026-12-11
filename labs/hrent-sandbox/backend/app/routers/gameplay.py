from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response

from app.db import immediate_transaction, open_db, utc_iso
from app.moderation import moderate_message
from app.schemas import (
    DisputeEvidence,
    EvidenceCreateInput,
    EvidenceListResponse,
    Message,
    MessageCreate,
    MessageMutationResponse,
    RepairCreateInput,
    RepairCreateResponse,
    SystemNoticeCreate,
    TenantSummary,
    TenantThreadsResponse,
)
from app.services.evidence import (
    create_manual_evidence,
    create_moderation_evidence,
    create_repair_evidence,
    export_payload,
    get_evidence,
    list_evidence,
    redact_evidence,
    summarize_evidence,
    verify_chain,
)
from app.services.operations import record_rent_payment, record_rent_reminder
from app.services.relations import apply_relation_delta, reaction_payload
from app.services.serializers import (
    get_message,
    get_tenant,
    repair_from_row,
    repairs_for_tenant,
    repairs_for_thread,
    tenant_from_row,
    tenant_summaries,
    thread_from_row,
    threads_for_tenant,
)
from app.services.sla import SLA_HOURS, sla_hours_for

router = APIRouter(prefix="/api/v1", tags=["gameplay"])

REPAIR_TRANSITIONS: dict[str, set[str]] = {
    "PENDING": {"IN_PROGRESS"},
    "IN_PROGRESS": {"RESOLVED"},
    "RESOLVED": set(),
}

URGENCY_LABELS = {"LOW": "低优先级", "MEDIUM": "中优先级", "HIGH": "高优先级"}
FAULT_LABELS = {
    "plumbing": "水电",
    "electricity": "电路",
    "aircon": "空调",
    "door_lock": "门锁",
    "other": "其他",
}


def _stored_flags(decision: dict[str, object]) -> list[dict[str, object]]:
    fields = ("rule", "label", "severity", "message", "start", "end", "excerpt")
    return [
        {field: hit[field] for field in fields}
        for hit in decision.get("rule_hits", [])  # type: ignore[union-attr]
    ]


def _thread_row_or_404(connection: sqlite3.Connection, thread_id: str) -> sqlite3.Row:
    row = connection.execute("SELECT * FROM threads WHERE id = ?", (thread_id,)).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "THREAD_NOT_FOUND", "message": "对话不存在"},
        )
    return row


ALLOWED_ACTOR_ROLES = {"landlord", "tenant"}
LANDLORD_MESSAGE_KINDS = {"text", "rent_paid", "rent_notice", "viewing", "repair_update"}


def _actor_role(request: Request, declared_sender: str, tenant_id: str) -> str:
    """轻量身份边界：客户端可声明角色，但必须与 sender/租客归属一致。

    演示客户端默认不带请求头，此时退回 sender 作为角色，保持单机沙盒可用；
    一旦带 `X-Actor-Role`，任何跨角色伪造都直接 403。
    `system` 永远不能由外部客户端直接声明。
    """
    if declared_sender == "system":
        raise HTTPException(
            status_code=403,
            detail={"code": "SYSTEM_ACTOR_FORBIDDEN", "message": "system 身份只能由服务端内部产生"},
        )
    header_role = (request.headers.get("X-Actor-Role") or "").strip().lower()
    if header_role:
        if header_role not in ALLOWED_ACTOR_ROLES:
            raise HTTPException(
                status_code=403,
                detail={"code": "ACTOR_ROLE_INVALID", "message": "未知的操作者角色"},
            )
        if header_role != declared_sender:
            raise HTTPException(
                status_code=403,
                detail={"code": "ACTOR_SENDER_MISMATCH", "message": "请求头角色与 sender 不一致"},
            )
    role = header_role or declared_sender
    if role == "tenant":
        actor_id = (request.headers.get("X-Actor-Id") or "").strip()
        if actor_id and actor_id != tenant_id:
            raise HTTPException(
                status_code=403,
                detail={"code": "ACTOR_TENANT_MISMATCH", "message": "租客只能操作自己的对话"},
            )
    return role


def _assert_landlord(request: Request) -> None:
    role = (request.headers.get("X-Actor-Role") or "landlord").strip().lower()
    if role != "landlord":
        raise HTTPException(
            status_code=403,
            detail={"code": "LANDLORD_ONLY", "message": "该证据原文/导出操作仅限房东视角"},
        )


def _raw_access_granted(request: Request) -> bool:
    _assert_landlord(request)
    return (request.headers.get("X-Evidence-Access") or "").strip().lower() == "raw"


def _message_response(
    connection: sqlite3.Connection,
    message_id: str,
    thread_id: str,
    *,
    reaction: dict[str, object] | None = None,
    reveal_raw_evidence: bool,
) -> MessageMutationResponse:
    message = get_message(connection, message_id)
    tenant_row = connection.execute(
        "SELECT * FROM tenants WHERE id = (SELECT tenant_id FROM threads WHERE id = ?)",
        (thread_id,),
    ).fetchone()
    assert tenant_row is not None
    evidence = None
    if message.evidence_id:
        evidence = get_evidence(connection, message.evidence_id)
        if evidence is not None and not reveal_raw_evidence:
            evidence = summarize_evidence(evidence)
    return MessageMutationResponse(
        message=message,
        tenant=tenant_from_row(tenant_row),
        repairs=repairs_for_thread(connection, thread_id),
        evidence=evidence,
        reaction=reaction,
    )


def _repair_response(
    connection: sqlite3.Connection,
    repair_row: sqlite3.Row,
    *,
    reveal_raw_evidence: bool,
) -> RepairCreateResponse:
    message_id = repair_row["message_id"] if "message_id" in repair_row.keys() else None
    if message_id is None:
        fallback = connection.execute(
            "SELECT id FROM messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
            (repair_row["thread_id"],),
        ).fetchone()
        if fallback is None:
            raise HTTPException(
                status_code=500,
                detail={"code": "REPAIR_MESSAGE_MISSING", "message": "报修缺少关联消息"},
            )
        message_id = fallback["id"]
    evidence = None
    evidence_row = connection.execute(
        "SELECT id FROM dispute_evidence WHERE repair_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
        (repair_row["id"],),
    ).fetchone()
    if evidence_row is not None:
        evidence = get_evidence(connection, evidence_row["id"])
        if evidence is not None and not reveal_raw_evidence:
            evidence = summarize_evidence(evidence)
    return RepairCreateResponse(
        repair=repair_from_row(repair_row),
        message=get_message(connection, message_id),
        repairs=repairs_for_thread(connection, repair_row["thread_id"]),
        evidence=evidence,
    )


@router.get("/tenants", response_model=list[TenantSummary])
def list_tenants(request: Request) -> list[TenantSummary]:
    with open_db(request.app.state.db_path) as connection:
        return tenant_summaries(connection)


@router.get("/tenants/{tenant_id}/threads", response_model=TenantThreadsResponse)
def get_tenant_threads(tenant_id: str, request: Request) -> TenantThreadsResponse:
    with open_db(request.app.state.db_path) as connection:
        tenant = get_tenant(connection, tenant_id)
        if tenant is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "TENANT_NOT_FOUND", "message": "租客不存在"},
            )
        return TenantThreadsResponse(
            tenant=tenant,
            threads=threads_for_tenant(connection, tenant_id),
            repairs=repairs_for_tenant(connection, tenant_id),
        )


@router.post("/threads/{thread_id}/messages", response_model=MessageMutationResponse)
def append_message(thread_id: str, payload: MessageCreate, request: Request) -> MessageMutationResponse:
    content = payload.content.strip()
    if not content:
        raise HTTPException(
            status_code=422,
            detail={"code": "EMPTY_MESSAGE", "message": "消息内容不能为空"},
        )

    with open_db(request.app.state.db_path) as connection:
        thread = _thread_row_or_404(connection, thread_id)
        tenant_row = connection.execute("SELECT * FROM tenants WHERE id = ?", (thread["tenant_id"],)).fetchone()
        if tenant_row is None:
            raise HTTPException(status_code=404, detail={"code": "TENANT_NOT_FOUND", "message": "租客不存在"})

        actor_role = _actor_role(request, payload.sender, tenant_row["id"])
        if actor_role == "tenant":
            if payload.effects is not None:
                raise HTTPException(
                    status_code=403,
                    detail={"code": "TENANT_EFFECTS_FORBIDDEN", "message": "租客消息不能携带业务副作用"},
                )
            if payload.kind != "text":
                raise HTTPException(
                    status_code=403,
                    detail={"code": "TENANT_KIND_FORBIDDEN", "message": "租客只能发送普通文本消息"},
                )
        elif payload.kind not in LANDLORD_MESSAGE_KINDS:
            raise HTTPException(
                status_code=422,
                detail={"code": "MESSAGE_KIND_INVALID", "message": "不支持的消息类型"},
            )

        if payload.client_request_id:
            existing = connection.execute(
                "SELECT id FROM messages WHERE thread_id = ? AND client_request_id = ?",
                (thread_id, payload.client_request_id),
            ).fetchone()
            if existing is not None:
                return _message_response(
                    connection,
                    existing["id"],
                    thread_id,
                    reveal_raw_evidence=actor_role == "landlord",
                )

        now = utc_iso()
        kind = payload.kind
        repair_row: sqlite3.Row | None = None
        next_repair_status: str | None = None
        repair_transition = payload.effects.repair if payload.effects else None

        previous_rows = connection.execute(
            "SELECT content FROM messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 6",
            (thread_id,),
        ).fetchall()
        decision = moderate_message(content, [row["content"] for row in previous_rows])
        action = str(decision["action"])
        blocked = action in {"TRUNCATE", "BLOCK"}
        # 只有房东视角的合法 effects 才能生效；被阻断/截断时 effects 一律不执行。
        effects = payload.effects if action in {"FLAG", "RETAIN"} and actor_role == "landlord" else None
        flags = _stored_flags(decision)

        original_kind = kind
        if blocked:
            # 阻断消息不得伪装成已生效的业务动作（例如 rent_paid）。
            kind = "text"

        if effects and effects.repair:
            transition = effects.repair
            repair_row = connection.execute(
                "SELECT * FROM repairs WHERE id = ? AND thread_id = ?",
                (transition.ticket_id, thread_id),
            ).fetchone()
            if repair_row is None:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "REPAIR_NOT_FOUND", "message": "报修工单不在当前对话中"},
                )
            if transition.status not in REPAIR_TRANSITIONS.get(repair_row["status"], set()):
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "INVALID_REPAIR_TRANSITION",
                        "message": f"工单不能从 {repair_row['status']} 直接变为 {transition.status}",
                        "currentStatus": repair_row["status"],
                    },
                )
            next_repair_status = transition.status
            if kind == "text":
                kind = "repair_update"

        rent_action = effects.rent.action if effects and effects.rent else None
        if rent_action:
            if tenant_row["role"] != "tenant":
                raise HTTPException(
                    status_code=409,
                    detail={"code": "NOT_A_TENANT", "message": "看房客户暂不产生租金动作"},
                )
            if tenant_row["rent_status"] == "PAID":
                raise HTTPException(
                    status_code=409,
                    detail={"code": "RENT_ALREADY_PAID", "message": "本期房租已确认收讫"},
                )
            if kind == "text":
                kind = "rent_paid" if rent_action == "CONFIRM_PAYMENT" else "rent_notice"

        meta = dict(payload.meta)
        if blocked:
            meta["moderationBlocked"] = True
            meta["blockedIntentKind"] = original_kind
            if payload.effects is not None:
                meta["effectsSuppressed"] = True
        elif payload.effects is not None and effects is not None:
            meta["effects"] = payload.effects.model_dump(mode="json", by_alias=True)
        message_id = f"msg-{uuid.uuid4().hex[:12]}"
        evidence: DisputeEvidence | None = None

        try:
            with immediate_transaction(connection):
                connection.execute(
                    """
                    INSERT INTO messages (
                        id, thread_id, sender, kind, content, display_content, flags_json,
                        moderation_json, evidence_id, meta_json, created_at, client_request_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        message_id,
                        thread_id,
                        payload.sender,
                        kind,
                        content,
                        str(decision["display_content"]),
                        json.dumps(flags, ensure_ascii=False),
                        json.dumps(decision, ensure_ascii=False),
                        None,
                        json.dumps(meta, ensure_ascii=False),
                        now,
                        payload.client_request_id,
                    ),
                )
                message_row = connection.execute(
                    "SELECT * FROM messages WHERE id = ?", (message_id,)
                ).fetchone()
                assert message_row is not None
                if blocked:
                    evidence = create_moderation_evidence(
                        connection,
                        thread_id=thread_id,
                        tenant_id=tenant_row["id"],
                        message_row=message_row,
                        moderation=decision,
                    )
                    decision["evidence_id"] = evidence.id
                    connection.execute(
                        "UPDATE messages SET moderation_json = ?, evidence_id = ? WHERE id = ?",
                        (json.dumps(decision, ensure_ascii=False), evidence.id, message_id),
                    )
                connection.execute("UPDATE threads SET updated_at = ? WHERE id = ?", (now, thread_id))

                if repair_row is not None and next_repair_status is not None:
                    history = json.loads(repair_row["history_json"] or "[]")
                    history.append(
                        {
                            "type": "accepted" if next_repair_status == "IN_PROGRESS" else "resolved",
                            "at": now,
                            "note": (
                                repair_transition.resolution_note
                                if repair_transition and repair_transition.resolution_note
                                else content[:160]
                            ),
                        }
                    )
                    assignee = (
                        repair_transition.assignee
                        if repair_transition and repair_transition.assignee
                        else repair_row["assignee"]
                    )
                    estimated = (
                        repair_transition.estimated_cost_cents
                        if repair_transition and repair_transition.estimated_cost_cents is not None
                        else repair_row["estimated_cost_cents"]
                    )
                    actual = (
                        repair_transition.actual_cost_cents
                        if repair_transition and repair_transition.actual_cost_cents is not None
                        else repair_row["actual_cost_cents"]
                    )
                    resolution_note = (
                        repair_transition.resolution_note
                        if repair_transition and repair_transition.resolution_note
                        else repair_row["resolution_note"]
                    )
                    connection.execute(
                        """
                        UPDATE repairs
                           SET status = ?, updated_at = ?, resolved_at = ?, history_json = ?,
                               assignee = ?, estimated_cost_cents = ?, actual_cost_cents = ?,
                               resolution_note = ?
                         WHERE id = ?
                        """,
                        (
                            next_repair_status,
                            now,
                            now if next_repair_status == "RESOLVED" else None,
                            json.dumps(history, ensure_ascii=False),
                            assignee,
                            estimated,
                            actual,
                            resolution_note,
                            repair_row["id"],
                        ),
                    )

                if rent_action == "CONFIRM_PAYMENT":
                    connection.execute(
                        "UPDATE tenants SET rent_status = 'PAID', paid_at = ? WHERE id = ?",
                        (now, tenant_row["id"]),
                    )
                    record_rent_payment(
                        connection,
                        tenant_id=tenant_row["id"],
                        thread_id=thread_id,
                        message_id=message_id,
                    )
                elif rent_action == "REMIND":
                    record_rent_reminder(
                        connection,
                        tenant_id=tenant_row["id"],
                        thread_id=thread_id,
                        message_id=message_id,
                        note="房东发送催缴",
                    )

                reaction: dict[str, object] | None = None
                if action in {"TRUNCATE", "BLOCK"} and actor_role == "tenant":
                    relation = apply_relation_delta(
                        connection,
                        tenant_row["id"],
                        trust=-8,
                        anxiety=15,
                        satisfaction=-6,
                    )
                    reaction = reaction_payload(
                        tenant_row["id"],
                        "MESSAGE_BLOCKED",
                        relation,
                        trust_delta=-8,
                        anxiety_delta=15,
                        satisfaction_delta=-6,
                    )
                elif rent_action == "CONFIRM_PAYMENT":
                    relation = apply_relation_delta(
                        connection,
                        tenant_row["id"],
                        trust=5,
                        anxiety=-6,
                        satisfaction=5,
                    )
                    reaction = reaction_payload(
                        tenant_row["id"],
                        "RENT_PAID",
                        relation,
                        trust_delta=5,
                        anxiety_delta=-6,
                        satisfaction_delta=5,
                    )
                elif rent_action == "REMIND":
                    relation = apply_relation_delta(
                        connection,
                        tenant_row["id"],
                        trust=-1,
                        anxiety=3,
                    )
                    reaction = reaction_payload(
                        tenant_row["id"],
                        "RENT_REMIND",
                        relation,
                        trust_delta=-1,
                        anxiety_delta=3,
                    )
                elif next_repair_status == "IN_PROGRESS":
                    relation = apply_relation_delta(
                        connection,
                        tenant_row["id"],
                        trust=4,
                        anxiety=-6,
                        satisfaction=2,
                    )
                    reaction = reaction_payload(
                        tenant_row["id"],
                        "REPAIR_ACCEPT",
                        relation,
                        trust_delta=4,
                        anxiety_delta=-6,
                        satisfaction_delta=2,
                    )
                elif next_repair_status == "RESOLVED":
                    relation = apply_relation_delta(
                        connection,
                        tenant_row["id"],
                        trust=8,
                        anxiety=-10,
                        satisfaction=8,
                    )
                    reaction = reaction_payload(
                        tenant_row["id"],
                        "REPAIR_RESOLVE",
                        relation,
                        trust_delta=8,
                        anxiety_delta=-10,
                        satisfaction_delta=8,
                    )
                elif payload.kind == "viewing" and actor_role == "landlord":
                    relation = apply_relation_delta(
                        connection,
                        tenant_row["id"],
                        trust=3,
                        anxiety=-3,
                        satisfaction=4,
                    )
                    reaction = reaction_payload(
                        tenant_row["id"],
                        "VIEWING_CONFIRM",
                        relation,
                        trust_delta=3,
                        anxiety_delta=-3,
                        satisfaction_delta=4,
                    )

        except sqlite3.IntegrityError as error:
            if payload.client_request_id:
                existing = connection.execute(
                    "SELECT id FROM messages WHERE thread_id = ? AND client_request_id = ?",
                    (thread_id, payload.client_request_id),
                ).fetchone()
                if existing is not None:
                    return _message_response(
                        connection,
                        existing["id"],
                        thread_id,
                        reveal_raw_evidence=actor_role == "landlord",
                    )
            raise HTTPException(
                status_code=409,
                detail={"code": "MESSAGE_WRITE_CONFLICT", "message": "消息写入冲突，请重试"},
            ) from error

        return _message_response(
            connection,
            message_id,
            thread_id,
            reaction=reaction,
            reveal_raw_evidence=actor_role == "landlord",
        )


@router.post("/threads/{thread_id}/system-notice", response_model=Message)
def append_system_notice(
    thread_id: str, payload: SystemNoticeCreate, request: Request
) -> Message:
    """服务端生成的 system 提示：只能由房东视角请求，内容与副作用均由服务端固定。

    这是智能逻辑漏水报警唯一允许写入租客线程的入口；不接受客户端声明
    `sender=system`，也不接受 effects，避免把系统提示伪装成业务动作。
    """
    _assert_landlord(request)
    content = payload.content.strip()
    if not content:
        raise HTTPException(
            status_code=422,
            detail={"code": "EMPTY_MESSAGE", "message": "提示内容不能为空"},
        )
    with open_db(request.app.state.db_path) as connection:
        _thread_row_or_404(connection, thread_id)
        if payload.client_request_id:
            existing = connection.execute(
                "SELECT id FROM messages WHERE thread_id = ? AND client_request_id = ?",
                (thread_id, payload.client_request_id),
            ).fetchone()
            if existing is not None:
                return get_message(connection, existing["id"])
        message_id = f"msg-{uuid.uuid4().hex[:12]}"
        now = utc_iso()
        meta = {
            **payload.meta,
            "source": payload.source,
            "systemGenerated": True,
            "businessEffects": False,
        }
        with immediate_transaction(connection):
            connection.execute(
                """
                INSERT INTO messages (
                    id, thread_id, sender, kind, content, display_content, flags_json,
                    moderation_json, evidence_id, meta_json, created_at, client_request_id
                ) VALUES (?, ?, 'system', 'system', ?, ?, '[]', '{}', NULL, ?, ?, ?)
                """,
                (
                    message_id,
                    thread_id,
                    content,
                    content,
                    json.dumps(meta, ensure_ascii=False),
                    now,
                    payload.client_request_id,
                ),
            )
            connection.execute("UPDATE threads SET updated_at = ? WHERE id = ?", (now, thread_id))
        return get_message(connection, message_id)


@router.post("/threads/{thread_id}/repairs", response_model=RepairCreateResponse)
def create_repair(thread_id: str, payload: RepairCreateInput, request: Request) -> RepairCreateResponse:
    with open_db(request.app.state.db_path) as connection:
        thread = _thread_row_or_404(connection, thread_id)
        tenant = get_tenant(connection, thread["tenant_id"])
        if tenant is None:
            raise HTTPException(status_code=404, detail={"code": "TENANT_NOT_FOUND", "message": "租客不存在"})
        if tenant.role == "prospect":
            raise HTTPException(
                status_code=409,
                detail={"code": "PROSPECT_CANNOT_REPAIR", "message": "看房客户还不能提交报修"},
            )
        # 报修由租客侧发起；允许房东代录，但必须显式声明角色。
        declared_role = (request.headers.get("X-Actor-Role") or "tenant").strip().lower()
        actor_role = _actor_role(
            request,
            declared_role if declared_role in {"tenant", "landlord"} else "tenant",
            tenant.id,
        )
        if actor_role not in {"tenant", "landlord"}:
            raise HTTPException(status_code=403, detail={"code": "REPAIR_ACTOR_FORBIDDEN", "message": "无权提交报修"})

        if payload.client_request_id:
            existing = connection.execute(
                "SELECT * FROM repairs WHERE thread_id = ? AND client_request_id = ?",
                (thread_id, payload.client_request_id),
            ).fetchone()
            if existing is not None:
                return _repair_response(connection, existing, reveal_raw_evidence=actor_role == "landlord")

        now = utc_iso()
        repair_id = f"repair-{uuid.uuid4().hex[:10]}"
        history = [{"type": "created", "at": now, "note": "租客通过沙盒提交"}]
        description = payload.description.strip()
        sla_hours = SLA_HOURS.get(payload.urgency, 24)
        sla_due_at = (
            (datetime.now(timezone.utc) + timedelta(hours=sla_hours))
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )
        previous_rows = connection.execute(
            "SELECT content FROM messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 6",
            (thread_id,),
        ).fetchall()
        description_decision = moderate_message(description, [row["content"] for row in previous_rows])
        description_action = str(description_decision["action"])
        blocked = description_action in {"TRUNCATE", "BLOCK"}
        room_conflict = payload.room_id != tenant.room_id
        needs_evidence = room_conflict or blocked
        evidence: DisputeEvidence | None = None
        message_id = f"msg-{uuid.uuid4().hex[:12]}"

        if blocked:
            # 阻断/截断内容不落可流转工单，也不把原文回显到普通时间线。
            # 证据先提交，再返回 422；调用方拿到 evidenceId 后可走授权证据视图。
            if payload.client_request_id:
                existing_evidence = connection.execute(
                    "SELECT id FROM dispute_evidence WHERE thread_id = ? AND client_request_id = ?",
                    (thread_id, payload.client_request_id),
                ).fetchone()
                if existing_evidence is not None:
                    existing_message = connection.execute(
                        "SELECT id FROM messages WHERE evidence_id = ? ORDER BY created_at ASC LIMIT 1",
                        (existing_evidence["id"],),
                    ).fetchone()
                    raise HTTPException(
                        status_code=422,
                        detail={
                            "code": "REPAIR_CONTENT_BLOCKED",
                            "message": "报修描述触发内容规则，未生成工单",
                            "evidenceId": existing_evidence["id"],
                            "messageId": existing_message["id"] if existing_message else None,
                        },
                    )
            with immediate_transaction(connection):
                evidence = create_repair_evidence(
                    connection,
                    thread_id=thread_id,
                    tenant_id=tenant.id,
                    repair_id=None,
                    description=description,
                    moderation=description_decision,
                    note="报修描述触发阻断/截断规则，未生成工单",
                    client_request_id=payload.client_request_id,
                )
                content = "报修描述触发内容规则，系统未生成工单；原文已封存为证据。"
                connection.execute(
                    """
                    INSERT INTO messages (
                        id, thread_id, sender, kind, content, display_content, flags_json,
                        moderation_json, evidence_id, meta_json, created_at, client_request_id
                    )
                    VALUES (?, ?, 'system', 'text', ?, ?, '[]', ?, ?, ?, ?, ?)
                    """,
                    (
                        message_id,
                        thread_id,
                        content,
                        content,
                        json.dumps(description_decision, ensure_ascii=False),
                        evidence.id,
                        json.dumps(
                            {
                                "repairBlocked": True,
                                "roomId": payload.room_id,
                                "evidenceId": evidence.id,
                            },
                            ensure_ascii=False,
                        ),
                        now,
                        None,
                    ),
                )
                connection.execute("UPDATE threads SET updated_at = ? WHERE id = ?", (now, thread_id))
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "REPAIR_CONTENT_BLOCKED",
                    "message": "报修描述触发内容规则，未生成工单",
                    "evidenceId": evidence.id,
                    "messageId": message_id,
                },
            )

        try:
            with immediate_transaction(connection):
                connection.execute(
                    """
                    INSERT INTO repairs (
                        id, thread_id, tenant_id, room_id, title, fault_type, urgency,
                        description, status, assignee, sla_hours, sla_due_at,
                        estimated_cost_cents, actual_cost_cents, resolution_note,
                        client_request_id, message_id, created_at, updated_at, resolved_at, history_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NULL, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, NULL, ?)
                    """,
                    (
                        repair_id,
                        thread_id,
                        tenant.id,
                        payload.room_id,
                        payload.title.strip(),
                        payload.fault_type,
                        payload.urgency,
                        description,
                        sla_hours,
                        sla_due_at,
                        payload.client_request_id,
                        message_id,
                        now,
                        now,
                        json.dumps(history, ensure_ascii=False),
                    ),
                )
                if needs_evidence:
                    note = (
                        f"报修房间与租客档案不一致：{payload.room_id} ≠ {tenant.room_id}"
                        if room_conflict
                        else "报修描述触发非正常内容规则，自动留存"
                    )
                    evidence = create_repair_evidence(
                        connection,
                        thread_id=thread_id,
                        tenant_id=tenant.id,
                        repair_id=repair_id,
                        description=description,
                        moderation=description_decision if not room_conflict else None,
                        note=note,
                    )
                content = (
                    f"租客提交报修工单 · {payload.title.strip()} · "
                    f"{FAULT_LABELS.get(payload.fault_type, '其他')} · {URGENCY_LABELS[payload.urgency]}"
                )
                connection.execute(
                    """
                    INSERT INTO messages (
                        id, thread_id, sender, kind, content, display_content, flags_json,
                        moderation_json, evidence_id, meta_json, created_at, client_request_id
                    )
                    VALUES (?, ?, 'system', 'repair_update', ?, ?, '[]', 'null', ?, ?, ?, NULL)
                    """,
                    (
                        message_id,
                        thread_id,
                        content,
                        content,
                        evidence.id if evidence else None,
                        json.dumps({"repairId": repair_id, "roomId": payload.room_id}, ensure_ascii=False),
                        now,
                    ),
                )
                connection.execute("UPDATE threads SET updated_at = ? WHERE id = ?", (now, thread_id))
        except sqlite3.IntegrityError as error:
            if payload.client_request_id:
                existing = connection.execute(
                    "SELECT * FROM repairs WHERE thread_id = ? AND client_request_id = ?",
                    (thread_id, payload.client_request_id),
                ).fetchone()
                if existing is not None:
                    return _repair_response(connection, existing, reveal_raw_evidence=actor_role == "landlord")
            raise HTTPException(
                status_code=409,
                detail={"code": "REPAIR_WRITE_CONFLICT", "message": "报修写入冲突，请重试"},
            ) from error

        repair_row = connection.execute("SELECT * FROM repairs WHERE id = ?", (repair_id,)).fetchone()
        assert repair_row is not None
        return _repair_response(connection, repair_row, reveal_raw_evidence=actor_role == "landlord")


def _canonical_sha256(payload: dict) -> str:
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _json_bytes(payload: dict) -> bytes:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _file_sha256(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def _attachment_response(
    payload: dict,
    *,
    filename: str,
    canonical_digest: str,
    integrity_digest: str,
) -> Response:
    """返回真实响应字节摘要，同时保留 canonical 摘要供独立复算。"""
    content = _json_bytes(payload)
    file_digest = _file_sha256(content)
    return Response(
        content=content,
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-SHA256": file_digest,
            "X-Canonical-SHA256": canonical_digest,
            "X-Integrity-Digest": integrity_digest,
            "Cache-Control": "no-store",
        },
    )


@router.get("/evidence", response_model=EvidenceListResponse)
def get_evidence_list(
    request: Request,
    thread_id: str | None = Query(default=None, alias="threadId"),
    repair_id: str | None = Query(default=None, alias="repairId"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> EvidenceListResponse:
    with open_db(request.app.state.db_path) as connection:
        items, total = list_evidence(
            connection,
            thread_id=thread_id,
            repair_id=repair_id,
            limit=limit,
            offset=offset,
        )
        return EvidenceListResponse(items=[summarize_evidence(item) for item in items], count=total)


@router.get("/threads/{thread_id}/evidence", response_model=EvidenceListResponse)
def get_thread_evidence(thread_id: str, request: Request) -> EvidenceListResponse:
    with open_db(request.app.state.db_path) as connection:
        _thread_row_or_404(connection, thread_id)
        items, total = list_evidence(connection, thread_id=thread_id, limit=200, offset=0)
        return EvidenceListResponse(items=[summarize_evidence(item) for item in items], count=total)


@router.get("/evidence/{evidence_id}", response_model=DisputeEvidence)
def get_evidence_detail(
    evidence_id: str,
    request: Request,
    include_raw: bool = Query(default=False, alias="includeRaw"),
) -> DisputeEvidence:
    with open_db(request.app.state.db_path) as connection:
        evidence = get_evidence(connection, evidence_id)
        if evidence is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "EVIDENCE_NOT_FOUND", "message": "证据包不存在"},
            )
        if include_raw:
            if not _raw_access_granted(request):
                raise HTTPException(
                    status_code=403,
                    detail={"code": "EVIDENCE_RAW_FORBIDDEN", "message": "原文/上下文需要显式 raw 授权"},
                )
            return evidence
        return redact_evidence(evidence)


@router.get("/evidence/{evidence_id}/export")
def export_evidence(evidence_id: str, request: Request) -> Response:
    with open_db(request.app.state.db_path) as connection:
        evidence = get_evidence(connection, evidence_id)
        if evidence is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "EVIDENCE_NOT_FOUND", "message": "证据包不存在"},
            )
        if not _raw_access_granted(request):
            raise HTTPException(
                status_code=403,
                detail={"code": "EVIDENCE_RAW_FORBIDDEN", "message": "导出原文证据需要显式 raw 授权"},
            )
        body = evidence.model_dump(mode="json", by_alias=True)
        canonical_digest = _canonical_sha256(body)
        payload = dict(body)
        payload["integrity"] = {
            "algorithm": "SHA-256",
            "verified": verify_chain(evidence),
            "digest": evidence.head_hash,
            "canonicalDigest": canonical_digest,
            "fileDigestPolicy": "sha256(response-bytes)",
        }
        safe_id = re.sub(r"[^A-Za-z0-9_-]", "_", evidence.id)
        return _attachment_response(
            payload,
            filename=f"evidence-{safe_id}.json",
            canonical_digest=canonical_digest,
            integrity_digest=evidence.head_hash,
        )


@router.post("/threads/{thread_id}/evidence", response_model=DisputeEvidence)
def create_thread_evidence(
    thread_id: str,
    payload: EvidenceCreateInput,
    request: Request,
) -> DisputeEvidence:
    _assert_landlord(request)
    with open_db(request.app.state.db_path) as connection:
        thread = _thread_row_or_404(connection, thread_id)
        if payload.repair_id:
            repair = connection.execute(
                "SELECT id FROM repairs WHERE id = ? AND thread_id = ?",
                (payload.repair_id, thread_id),
            ).fetchone()
            if repair is None:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "REPAIR_NOT_FOUND", "message": "报修工单不在当前对话中"},
                )
        with immediate_transaction(connection):
            evidence = create_manual_evidence(
                connection,
                thread_id=thread_id,
                tenant_id=thread["tenant_id"],
                trigger=payload.trigger,
                repair_id=payload.repair_id,
                note=payload.note,
            )
            connection.execute("UPDATE threads SET updated_at = ? WHERE id = ?", (utc_iso(), thread_id))
        return evidence


@router.get("/threads/{thread_id}/export")
def export_thread(thread_id: str, request: Request) -> Response:
    if not _raw_access_granted(request):
        raise HTTPException(
            status_code=403,
            detail={"code": "EVIDENCE_RAW_FORBIDDEN", "message": "导出完整证据包需要显式 raw 授权"},
        )
    with open_db(request.app.state.db_path) as connection:
        thread_row = _thread_row_or_404(connection, thread_id)
        tenant_row = connection.execute("SELECT * FROM tenants WHERE id = ?", (thread_row["tenant_id"],)).fetchone()
        if tenant_row is None:
            raise HTTPException(status_code=404, detail={"code": "TENANT_NOT_FOUND", "message": "租客不存在"})
        tenant = tenant_from_row(tenant_row)
        thread = thread_from_row(connection, thread_row)
        repairs = repairs_for_thread(connection, thread_id)
        evidence_items, evidence_count = list_evidence(connection, thread_id=thread_id, limit=200, offset=0)
        evidence_truncated = evidence_count > len(evidence_items)

        status_counts = Counter(repair.status for repair in repairs)
        flagged = sum(1 for message in thread.messages if message.flags)
        exported_at = utc_iso()
        summary = {
            "messageCount": len(thread.messages),
            "flaggedMessageCount": flagged,
            "repairCount": len(repairs),
            "repairStatuses": {
                status: status_counts.get(status, 0) for status in ("PENDING", "IN_PROGRESS", "RESOLVED")
            },
            "evidenceCount": evidence_count,
            "evidenceReturned": len(evidence_items),
            "evidenceTruncated": evidence_truncated,
            "checksumScope": "canonical-json-excluding-integrity;file-digest=sha256(response-bytes)",
        }
        payload = {
            "schemaVersion": 1,
            "exportedAt": exported_at,
            "tenant": tenant.model_dump(mode="json", by_alias=True),
            "thread": thread.model_dump(mode="json", by_alias=True),
            "repairs": [repair.model_dump(mode="json", by_alias=True) for repair in repairs],
            "evidence": [evidence.model_dump(mode="json", by_alias=True) for evidence in evidence_items],
            "summary": summary,
        }
        canonical_digest = _canonical_sha256(payload)
        payload["integrity"] = {
            "algorithm": "SHA-256",
            "digest": canonical_digest,
            "canonicalDigest": canonical_digest,
            "fileDigestPolicy": "sha256(response-bytes)",
            "evidenceTruncated": evidence_truncated,
        }

        safe_thread_id = re.sub(r"[^A-Za-z0-9_-]", "_", thread_id)
        return _attachment_response(
            payload,
            filename=f"thread-{safe_thread_id}-export.json",
            canonical_digest=canonical_digest,
            integrity_digest=canonical_digest,
        )
