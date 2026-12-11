from __future__ import annotations

import hashlib
import json
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from app.schemas import (
    DisputeEvidence,
    EvidenceChainLink,
    EvidenceContextMessage,
    ModerationFlag,
    ModerationRuleHit,
)

GENESIS_HASH = "GENESIS"


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def canonical_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sha256_text(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def chain_hash(
    previous_hash: str,
    index: int,
    event: str,
    at: str,
    actor: str,
    payload_digest: str,
) -> str:
    return sha256_text(
        canonical_json(
            {
                "previousHash": previous_hash,
                "index": index,
                "event": event,
                "at": at,
                "actor": actor,
                "payloadDigest": payload_digest,
            }
        )
    )


def _context_message(row: sqlite3.Row) -> EvidenceContextMessage:
    return EvidenceContextMessage(
        id=row["id"],
        sender=row["sender"],
        kind=row["kind"],
        content=row["content"],
        flags=[ModerationFlag.model_validate(item) for item in json.loads(row["flags_json"] or "[]")],
        created_at=row["created_at"],
    )


def context_for_message(
    connection: sqlite3.Connection,
    thread_id: str,
    message_row: sqlite3.Row,
    before: int = 4,
    after: int = 2,
) -> tuple[list[EvidenceContextMessage], list[EvidenceContextMessage]]:
    anchor = connection.execute(
        "SELECT rowid AS row_id, * FROM messages WHERE id = ?",
        (message_row["id"],),
    ).fetchone()
    if anchor is None:
        return [], []
    before_rows = connection.execute(
        """
        SELECT rowid AS row_id, *
         FROM messages
         WHERE thread_id = ?
           AND (created_at < ? OR (created_at = ? AND rowid < ?))
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?
        """,
        (thread_id, anchor["created_at"], anchor["created_at"], anchor["row_id"], before),
    ).fetchall()
    after_rows = connection.execute(
        """
        SELECT rowid AS row_id, *
         FROM messages
         WHERE thread_id = ?
           AND (created_at > ? OR (created_at = ? AND rowid > ?))
         ORDER BY created_at ASC, rowid ASC
         LIMIT ?
        """,
        (thread_id, anchor["created_at"], anchor["created_at"], anchor["row_id"], after),
    ).fetchall()
    return (
        [_context_message(row) for row in reversed(before_rows)],
        [_context_message(row) for row in after_rows],
    )


def _evidence_id() -> str:
    return f"ev-{uuid.uuid4().hex[:12]}"


def _head_hash(connection: sqlite3.Connection, thread_id: str) -> str:
    row = connection.execute(
        "SELECT head_hash FROM dispute_evidence WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
        (thread_id,),
    ).fetchone()
    return row["head_hash"] if row else GENESIS_HASH


def _make_chain(
    previous_head: str,
    created_at: str,
    actor: str,
    trigger: str,
    original_content: str,
    display_content: str,
    rule_hits: list[dict[str, Any]],
    context_before: list[EvidenceContextMessage],
    context_after: list[EvidenceContextMessage],
) -> tuple[list[EvidenceChainLink], str]:
    snapshots = [
        ("EVIDENCE_CREATED", {"trigger": trigger, "actor": actor}),
        (
            "MESSAGE_SNAPSHOT",
            {
                "originalContent": original_content,
                "displayContent": display_content,
                "ruleHits": rule_hits,
                "contextBefore": [item.model_dump(by_alias=True) for item in context_before],
                "contextAfter": [item.model_dump(by_alias=True) for item in context_after],
            },
        ),
        ("EVIDENCE_SEALED", {"status": "SEALED", "algorithm": "SHA-256"}),
    ]
    chain: list[EvidenceChainLink] = []
    previous_hash = previous_head
    for index, (event, payload) in enumerate(snapshots):
        digest = sha256_text(canonical_json(payload))
        digest_hash = chain_hash(previous_hash, index, event, created_at, actor, digest)
        chain.append(
            EvidenceChainLink(
                index=index,
                event=event,
                at=created_at,
                actor=actor,
                payload_digest=digest,
                previous_hash=previous_hash,
                hash=digest_hash,
            )
        )
        previous_hash = digest_hash
    return chain, previous_hash


def _insert_evidence(
    connection: sqlite3.Connection,
    *,
    thread_id: str,
    tenant_id: str | None,
    repair_id: str | None,
    message_id: str | None,
    trigger: str,
    action: str,
    risk_score: float,
    threshold: float,
    subject_roles: list[str],
    rule_hits: list[dict[str, Any]],
    original_content: str,
    display_content: str,
    context_before: list[EvidenceContextMessage],
    context_after: list[EvidenceContextMessage],
    note: str | None,
    created_by: str,
    client_request_id: str | None = None,
) -> DisputeEvidence:
    created_at = utc_now()
    previous_head = _head_hash(connection, thread_id)
    chain, head_hash = _make_chain(
        previous_head,
        created_at,
        created_by,
        trigger,
        original_content,
        display_content,
        rule_hits,
        context_before,
        context_after,
    )
    evidence_id = _evidence_id()
    connection.execute(
        """
        INSERT INTO dispute_evidence (
            id, thread_id, tenant_id, repair_id, message_id, trigger, status, action,
            risk_score, threshold, subject_roles_json, rule_hits_json, original_content,
            display_content, context_before_json, context_after_json, note, created_at,
            created_by, previous_hash, head_hash, chain_json, client_request_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            evidence_id,
            thread_id,
            tenant_id,
            repair_id,
            message_id,
            trigger,
            "SEALED",
            action,
            risk_score,
            threshold,
            canonical_json(subject_roles),
            canonical_json(rule_hits),
            original_content,
            display_content,
            canonical_json([item.model_dump(by_alias=True) for item in context_before]),
            canonical_json([item.model_dump(by_alias=True) for item in context_after]),
            note,
            created_at,
            created_by,
            previous_head,
            head_hash,
            canonical_json([item.model_dump(by_alias=True) for item in chain]),
            client_request_id,
        ),
    )
    row = connection.execute("SELECT * FROM dispute_evidence WHERE id = ?", (evidence_id,)).fetchone()
    return evidence_from_row(row)


def create_moderation_evidence(
    connection: sqlite3.Connection,
    *,
    thread_id: str,
    tenant_id: str | None,
    message_row: sqlite3.Row,
    moderation: dict[str, Any],
    trigger: str = "MODERATION",
    repair_id: str | None = None,
    note: str | None = None,
) -> DisputeEvidence:
    before, after = context_for_message(connection, thread_id, message_row)
    rule_hits = [
        ModerationRuleHit.model_validate(hit).model_dump(by_alias=True)
        for hit in moderation.get("rule_hits", [])
    ]
    reason_labels = moderation.get("reasons") or []
    auto_note = note or f"自动证据包：{('、'.join(reason_labels) if reason_labels else '触发非正常内容规则')}"
    return _insert_evidence(
        connection,
        thread_id=thread_id,
        tenant_id=tenant_id,
        repair_id=repair_id,
        message_id=message_row["id"],
        trigger=trigger,
        action=str(moderation.get("action", "FLAG")),
        risk_score=float(moderation.get("score", 0)),
        threshold=float(moderation.get("threshold", 0)),
        subject_roles=["tenant", "landlord"],
        rule_hits=rule_hits,
        original_content=message_row["content"],
        display_content=str(moderation.get("display_content") or message_row["display_content"] or ""),
        context_before=before,
        context_after=after,
        note=auto_note,
        created_by="SYSTEM_MODERATION",
    )


def create_manual_evidence(
    connection: sqlite3.Connection,
    *,
    thread_id: str,
    tenant_id: str | None,
    trigger: str,
    repair_id: str | None = None,
    note: str | None = None,
    created_by: str = "landlord",
) -> DisputeEvidence:
    rows = connection.execute(
        "SELECT * FROM messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 6",
        (thread_id,),
    ).fetchall()
    context = [_context_message(row) for row in reversed(rows)]
    latest = rows[0] if rows else None
    original = latest["content"] if latest else ""
    display = latest["display_content"] if latest and latest["display_content"] else original
    return _insert_evidence(
        connection,
        thread_id=thread_id,
        tenant_id=tenant_id,
        repair_id=repair_id,
        message_id=latest["id"] if latest else None,
        trigger=trigger,
        action="RETAIN",
        risk_score=0.0,
        threshold=0.0,
        subject_roles=["tenant", "landlord"],
        rule_hits=[],
        original_content=original,
        display_content=display,
        context_before=context,
        context_after=[],
        note=note or "手动升级纠纷：由房东创建纯证据留存",
        created_by=created_by,
    )


def create_repair_evidence(
    connection: sqlite3.Connection,
    *,
    thread_id: str,
    tenant_id: str | None,
    repair_id: str | None,
    description: str,
    moderation: dict[str, Any] | None = None,
    note: str | None = None,
    client_request_id: str | None = None,
) -> DisputeEvidence:
    rows = connection.execute(
        "SELECT * FROM messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 4",
        (thread_id,),
    ).fetchall()
    context = [_context_message(row) for row in reversed(rows)]
    rule_hits = [
        ModerationRuleHit.model_validate(hit).model_dump(by_alias=True)
        for hit in (moderation or {}).get("rule_hits", [])
    ]
    action = str((moderation or {}).get("action", "RETAIN"))
    display = str((moderation or {}).get("display_content", description))
    return _insert_evidence(
        connection,
        thread_id=thread_id,
        tenant_id=tenant_id,
        repair_id=repair_id,
        message_id=None,
        trigger="REPAIR_CONFLICT",
        action=action,
        risk_score=float((moderation or {}).get("score", 0)),
        threshold=float((moderation or {}).get("threshold", 0)),
        subject_roles=["tenant", "landlord"],
        rule_hits=rule_hits,
        original_content=description,
        display_content=display,
        context_before=context,
        context_after=[],
        note=note or "报修争议：报修房间/描述触发冲突规则，自动留存",
        created_by="SYSTEM_MODERATION",
        client_request_id=client_request_id,
    )


def evidence_from_row(row: sqlite3.Row) -> DisputeEvidence:
    context_before = [
        EvidenceContextMessage.model_validate(item)
        for item in json.loads(row["context_before_json"] or "[]")
    ]
    context_after = [
        EvidenceContextMessage.model_validate(item)
        for item in json.loads(row["context_after_json"] or "[]")
    ]
    chain = [EvidenceChainLink.model_validate(item) for item in json.loads(row["chain_json"] or "[]")]
    return DisputeEvidence(
        id=row["id"],
        thread_id=row["thread_id"],
        tenant_id=row["tenant_id"],
        repair_id=row["repair_id"],
        message_id=row["message_id"],
        trigger=row["trigger"],
        status=row["status"],
        action=row["action"],
        risk_score=row["risk_score"],
        threshold=row["threshold"],
        subject_roles=json.loads(row["subject_roles_json"] or "[]"),
        rule_hits=[ModerationRuleHit.model_validate(item) for item in json.loads(row["rule_hits_json"] or "[]")],
        original_content=row["original_content"],
        display_content=row["display_content"],
        context_before=context_before,
        context_after=context_after,
        note=row["note"],
        created_at=row["created_at"],
        created_by=row["created_by"],
        previous_hash=row["previous_hash"],
        head_hash=row["head_hash"],
        chain=chain,
        context_before_count=len(context_before),
        context_after_count=len(context_after),
        chain_length=len(chain),
    )


REDACTED_TEXT = "【原文已封存】"
REDACTED_CONTEXT = "【上下文已脱敏】"


def redact_evidence(evidence: DisputeEvidence) -> DisputeEvidence:
    """默认返回的详情：保留可审计元数据，不返回原文/上下文。"""
    context_before = [
        item.model_copy(update={"content": REDACTED_CONTEXT, "flags": []})
        for item in evidence.context_before
    ]
    context_after = [
        item.model_copy(update={"content": REDACTED_CONTEXT, "flags": []})
        for item in evidence.context_after
    ]
    return evidence.model_copy(
        update={
            "original_content": REDACTED_TEXT,
            "context_before": context_before,
            "context_after": context_after,
            "rule_hits": [
                hit.model_copy(update={"excerpt": REDACTED_TEXT, "start": 0, "end": 0})
                for hit in evidence.rule_hits
            ],
            "redacted": True,
        }
    )


def summarize_evidence(evidence: DisputeEvidence) -> DisputeEvidence:
    """列表视图只给摘要：不返回原文、上下文内容与链节点。"""
    context_before = [
        item.model_copy(update={"content": REDACTED_CONTEXT, "flags": []})
        for item in evidence.context_before
    ]
    context_after = [
        item.model_copy(update={"content": REDACTED_CONTEXT, "flags": []})
        for item in evidence.context_after
    ]
    return evidence.model_copy(
        update={
            "original_content": REDACTED_TEXT,
            "context_before": context_before,
            "context_after": context_after,
            "rule_hits": [
                hit.model_copy(update={"excerpt": REDACTED_TEXT, "start": 0, "end": 0})
                for hit in evidence.rule_hits
            ],
            "chain": [],
            "redacted": True,
        }
    )


def list_evidence(
    connection: sqlite3.Connection,
    *,
    thread_id: str | None = None,
    repair_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[DisputeEvidence], int]:
    clauses: list[str] = []
    params: list[Any] = []
    if thread_id:
        clauses.append("thread_id = ?")
        params.append(thread_id)
    if repair_id:
        clauses.append("repair_id = ?")
        params.append(repair_id)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    total = connection.execute(f"SELECT COUNT(*) AS count FROM dispute_evidence {where}", params).fetchone()["count"]
    rows = connection.execute(
        f"SELECT * FROM dispute_evidence {where} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?",
        [*params, max(1, min(limit, 200)), max(0, offset)],
    ).fetchall()
    return [evidence_from_row(row) for row in rows], total


def get_evidence(connection: sqlite3.Connection, evidence_id: str) -> DisputeEvidence | None:
    row = connection.execute("SELECT * FROM dispute_evidence WHERE id = ?", (evidence_id,)).fetchone()
    return evidence_from_row(row) if row else None


def _expected_payload(evidence: DisputeEvidence, event: str) -> dict[str, Any] | None:
    if event == "EVIDENCE_CREATED":
        return {"trigger": evidence.trigger, "actor": evidence.created_by}
    if event == "MESSAGE_SNAPSHOT":
        return {
            "originalContent": evidence.original_content,
            "displayContent": evidence.display_content,
            "ruleHits": [hit.model_dump(by_alias=True) for hit in evidence.rule_hits],
            "contextBefore": [item.model_dump(by_alias=True) for item in evidence.context_before],
            "contextAfter": [item.model_dump(by_alias=True) for item in evidence.context_after],
        }
    if event == "EVIDENCE_SEALED":
        return {"status": evidence.status, "algorithm": "SHA-256"}
    return None


def verify_chain(evidence: DisputeEvidence) -> bool:
    """验证链式哈希，并确认当前正文字段仍与封存时的 payload 摘要一致。

    只校验 `payload_digest` 的链式哈希只能证明“链节点没有改”，
    无法发现有人直接改 `original_content/context/rule_hits` 后保留旧 digest。
    """
    if [link.event for link in evidence.chain] != [
        "EVIDENCE_CREATED",
        "MESSAGE_SNAPSHOT",
        "EVIDENCE_SEALED",
    ]:
        return False
    previous = evidence.previous_hash
    for index, link in enumerate(evidence.chain):
        if link.index != index:
            return False
        expected_payload = _expected_payload(evidence, link.event)
        if expected_payload is None:
            return False
        if sha256_text(canonical_json(expected_payload)) != link.payload_digest:
            return False
        expected = chain_hash(previous, index, link.event, link.at, link.actor, link.payload_digest)
        if expected != link.hash or link.previous_hash != previous:
            return False
        previous = link.hash
    return previous == evidence.head_hash


def export_payload(evidence: DisputeEvidence) -> dict[str, Any]:
    payload = evidence.model_dump(by_alias=True)
    payload["integrity"] = {
        "algorithm": "SHA-256",
        "verified": verify_chain(evidence),
        "digest": evidence.head_hash,
    }
    return payload
