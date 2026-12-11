from __future__ import annotations

import base64
import binascii
import hashlib
import json
import sqlite3
import uuid

from fastapi import APIRouter, HTTPException, Query, Request

from app.db import open_db, utc_iso
from app.schemas import (
    DisputeCase,
    DisputeCaseCreateInput,
    DisputeCaseEvent,
    DisputeCaseLinkInput,
    DisputeCaseList,
    DisputeResolveInput,
    DaySettlement,
    LedgerSummary,
    OperationsState,
    PortfolioLedger,
    SceneSnapshot,
    SceneSnapshotCreateInput,
    SceneSnapshotList,
    SettleDayInput,
)
from app.services.operations import (
    ledger_for_tenant,
    operations_state,
    portfolio_ledger,
    scene_snapshot_list,
    settle_day,
)
from app.services.relations import apply_relation_delta

router = APIRouter(prefix="/api/v1", tags=["operations"])

MAX_SNAPSHOT_BYTES = 2_500_000


def _thread_or_404(connection: sqlite3.Connection, thread_id: str) -> sqlite3.Row:
    row = connection.execute("SELECT * FROM threads WHERE id = ?", (thread_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail={"code": "THREAD_NOT_FOUND", "message": "对话不存在"})
    return row


def _case_events(connection: sqlite3.Connection, case_id: str) -> list[DisputeCaseEvent]:
    rows = connection.execute(
        "SELECT * FROM dispute_case_events WHERE case_id = ? ORDER BY created_at ASC, rowid ASC",
        (case_id,),
    ).fetchall()
    return [
        DisputeCaseEvent(
            id=row["id"],
            case_id=row["case_id"],
            event_type=row["event_type"],
            note=row["note"],
            actor=row["actor"],
            created_at=row["created_at"],
        )
        for row in rows
    ]


def _case_from_row(connection: sqlite3.Connection, row: sqlite3.Row) -> DisputeCase:
    return DisputeCase(
        id=row["id"],
        thread_id=row["thread_id"],
        tenant_id=row["tenant_id"],
        repair_id=row["repair_id"],
        title=row["title"],
        status=row["status"],
        decision=row["decision"],
        resolution_note=row["resolution_note"],
        compensation_cents=int(row["compensation_cents"]),
        evidence_ids=list(json.loads(row["evidence_ids_json"] or "[]")),
        snapshot_ids=list(json.loads(row["snapshot_ids_json"] or "[]")),
        events=_case_events(connection, row["id"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        closed_at=row["closed_at"],
    )


def _case_or_404(connection: sqlite3.Connection, case_id: str) -> sqlite3.Row:
    row = connection.execute("SELECT * FROM dispute_cases WHERE id = ?", (case_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail={"code": "CASE_NOT_FOUND", "message": "纠纷案卷不存在"})
    return row


def _append_case_event(
    connection: sqlite3.Connection,
    *,
    case_id: str,
    event_type: str,
    note: str | None,
    actor: str = "landlord",
) -> None:
    connection.execute(
        """
        INSERT INTO dispute_case_events (id, case_id, event_type, note, actor, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (f"case-event-{uuid.uuid4().hex[:12]}", case_id, event_type, note, actor, utc_iso()),
    )


def _validate_evidence(connection: sqlite3.Connection, evidence_id: str, thread_id: str | None = None) -> None:
    row = connection.execute("SELECT * FROM dispute_evidence WHERE id = ?", (evidence_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail={"code": "EVIDENCE_NOT_FOUND", "message": "证据包不存在"})
    if thread_id and row["thread_id"] != thread_id:
        raise HTTPException(
            status_code=422,
            detail={"code": "EVIDENCE_THREAD_MISMATCH", "message": "证据包不属于当前对话"},
        )


def _validate_snapshot(connection: sqlite3.Connection, snapshot_id: str) -> None:
    row = connection.execute("SELECT 1 FROM scene_snapshots WHERE id = ?", (snapshot_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail={"code": "SNAPSHOT_NOT_FOUND", "message": "现场快照不存在"})


@router.get("/operations/state", response_model=OperationsState)
def get_operations_state(request: Request) -> OperationsState:
    with open_db(request.app.state.db_path) as connection:
        with connection:
            return operations_state(connection)


@router.post("/operations/settle-day", response_model=DaySettlement)
def settle_current_day(payload: SettleDayInput, request: Request) -> DaySettlement:
    with open_db(request.app.state.db_path) as connection:
        try:
            with connection:
                return settle_day(connection, payload.day)
        except ValueError as cause:
            raise HTTPException(
                status_code=409,
                detail={"code": "INVALID_SETTLEMENT_DAY", "message": str(cause)},
            ) from cause


@router.get("/tenants/{tenant_id}/ledger", response_model=LedgerSummary)
def get_tenant_ledger(tenant_id: str, request: Request) -> LedgerSummary:
    with open_db(request.app.state.db_path) as connection:
        try:
            with connection:
                return ledger_for_tenant(connection, tenant_id)
        except LookupError as cause:
            raise HTTPException(
                status_code=404,
                detail={"code": "TENANT_NOT_FOUND", "message": "租客不存在"},
            ) from cause


@router.get("/operations/ledger", response_model=PortfolioLedger)
def get_portfolio_ledger(request: Request) -> PortfolioLedger:
    with open_db(request.app.state.db_path) as connection:
        with connection:
            return portfolio_ledger(connection)


@router.get("/scene-snapshots", response_model=SceneSnapshotList)
def list_scene_snapshots(
    request: Request,
    room_id: str | None = Query(default=None, alias="roomId"),
    tenant_id: str | None = Query(default=None, alias="tenantId"),
    repair_id: str | None = Query(default=None, alias="repairId"),
    case_id: str | None = Query(default=None, alias="caseId"),
    limit: int = Query(default=50, ge=1, le=100),
) -> SceneSnapshotList:
    with open_db(request.app.state.db_path) as connection:
        rows = scene_snapshot_list(
            connection,
            room_id=room_id,
            tenant_id=tenant_id,
            repair_id=repair_id,
            case_id=case_id,
            limit=limit,
        )
        items = [SceneSnapshot.model_validate(dict(row)) for row in rows]
        return SceneSnapshotList(items=items, count=len(items))


@router.post("/scene-snapshots", response_model=SceneSnapshot)
def create_scene_snapshot(payload: SceneSnapshotCreateInput, request: Request) -> SceneSnapshot:
    header, _, encoded = payload.image_data_url.partition(",")
    if not header.startswith("data:image/") or ";base64" not in header or not encoded:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_SNAPSHOT_IMAGE", "message": "快照必须是 base64 data URL"},
        )
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as cause:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_SNAPSHOT_IMAGE", "message": "快照 base64 数据无法解码"},
        ) from cause
    if len(raw) > MAX_SNAPSHOT_BYTES:
        raise HTTPException(
            status_code=413,
            detail={"code": "SNAPSHOT_TOO_LARGE", "message": "快照超过 2.5 MB 上限"},
        )
    digest = hashlib.sha256(raw).hexdigest()
    snapshot_id = f"snap-{uuid.uuid4().hex[:12]}"
    created_at = utc_iso()
    with open_db(request.app.state.db_path) as connection:
        with connection:
            if payload.tenant_id:
                tenant = connection.execute("SELECT 1 FROM tenants WHERE id = ?", (payload.tenant_id,)).fetchone()
                if tenant is None:
                    raise HTTPException(status_code=404, detail={"code": "TENANT_NOT_FOUND", "message": "租客不存在"})
            if payload.repair_id:
                repair = connection.execute("SELECT 1 FROM repairs WHERE id = ?", (payload.repair_id,)).fetchone()
                if repair is None:
                    raise HTTPException(status_code=404, detail={"code": "REPAIR_NOT_FOUND", "message": "工单不存在"})
            if payload.case_id:
                _case_or_404(connection, payload.case_id)
            connection.execute(
                """
                INSERT INTO scene_snapshots (
                    id, layout_id, room_id, tenant_id, repair_id, case_id,
                    camera_preset, floor_level, time_of_day, azimuth, elevation,
                    image_data_url, image_digest, caption, created_at, created_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'landlord')
                """,
                (
                    snapshot_id,
                    payload.layout_id,
                    payload.room_id,
                    payload.tenant_id,
                    payload.repair_id,
                    payload.case_id,
                    payload.camera_preset,
                    payload.floor_level,
                    payload.time_of_day,
                    payload.azimuth,
                    payload.elevation,
                    payload.image_data_url,
                    digest,
                    payload.caption,
                    created_at,
                ),
            )
            if payload.case_id:
                case = _case_or_404(connection, payload.case_id)
                ids = list(json.loads(case["snapshot_ids_json"] or "[]"))
                if snapshot_id not in ids:
                    ids.append(snapshot_id)
                connection.execute(
                    "UPDATE dispute_cases SET snapshot_ids_json = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(ids, ensure_ascii=False), created_at, payload.case_id),
                )
                _append_case_event(
                    connection,
                    case_id=payload.case_id,
                    event_type="SNAPSHOT_LINKED",
                    note="新增 3D 现场快照",
                )
            row = connection.execute("SELECT * FROM scene_snapshots WHERE id = ?", (snapshot_id,)).fetchone()
            assert row is not None
            return SceneSnapshot.model_validate(dict(row))


@router.get("/threads/{thread_id}/disputes", response_model=DisputeCaseList)
def list_dispute_cases(thread_id: str, request: Request) -> DisputeCaseList:
    with open_db(request.app.state.db_path) as connection:
        _thread_or_404(connection, thread_id)
        rows = connection.execute(
            "SELECT * FROM dispute_cases WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC",
            (thread_id,),
        ).fetchall()
        items = [_case_from_row(connection, row) for row in rows]
        return DisputeCaseList(items=items, count=len(items))


@router.post("/threads/{thread_id}/disputes", response_model=DisputeCase)
def create_dispute_case(
    thread_id: str, payload: DisputeCaseCreateInput, request: Request
) -> DisputeCase:
    with open_db(request.app.state.db_path) as connection:
        with connection:
            thread = _thread_or_404(connection, thread_id)
            tenant = connection.execute("SELECT * FROM tenants WHERE id = ?", (thread["tenant_id"],)).fetchone()
            if tenant is None:
                raise HTTPException(status_code=404, detail={"code": "TENANT_NOT_FOUND", "message": "租客不存在"})
            if payload.repair_id:
                repair = connection.execute(
                    "SELECT 1 FROM repairs WHERE id = ? AND thread_id = ?",
                    (payload.repair_id, thread_id),
                ).fetchone()
                if repair is None:
                    raise HTTPException(
                        status_code=404,
                        detail={"code": "REPAIR_NOT_FOUND", "message": "工单不在当前对话中"},
                    )
            if payload.evidence_id:
                _validate_evidence(connection, payload.evidence_id, thread_id)
            if payload.snapshot_id:
                _validate_snapshot(connection, payload.snapshot_id)

            case_id = f"case-{uuid.uuid4().hex[:12]}"
            now = utc_iso()
            evidence_ids = [payload.evidence_id] if payload.evidence_id else []
            snapshot_ids = [payload.snapshot_id] if payload.snapshot_id else []
            title = payload.title or f"{tenant['name']} · {thread['title']} 纠纷案卷"
            connection.execute(
                """
                INSERT INTO dispute_cases (
                    id, thread_id, tenant_id, repair_id, title, status, decision,
                    resolution_note, compensation_cents, evidence_ids_json,
                    snapshot_ids_json, created_at, updated_at, closed_at
                ) VALUES (?, ?, ?, ?, ?, 'OPEN', NULL, NULL, 0, ?, ?, ?, ?, NULL)
                """,
                (
                    case_id,
                    thread_id,
                    tenant["id"],
                    payload.repair_id,
                    title,
                    json.dumps(evidence_ids, ensure_ascii=False),
                    json.dumps(snapshot_ids, ensure_ascii=False),
                    now,
                    now,
                ),
            )
            _append_case_event(
                connection,
                case_id=case_id,
                event_type="CREATED",
                note=payload.note or "房东建立纠纷案卷",
            )
            if payload.evidence_id:
                _append_case_event(
                    connection,
                    case_id=case_id,
                    event_type="EVIDENCE_LINKED",
                    note=f"关联证据 {payload.evidence_id}",
                )
            if payload.snapshot_id:
                _append_case_event(
                    connection,
                    case_id=case_id,
                    event_type="SNAPSHOT_LINKED",
                    note=f"关联现场快照 {payload.snapshot_id}",
                )
            row = _case_or_404(connection, case_id)
            return _case_from_row(connection, row)


@router.post("/disputes/{case_id}/link", response_model=DisputeCase)
def link_dispute_item(
    case_id: str, payload: DisputeCaseLinkInput, request: Request
) -> DisputeCase:
    with open_db(request.app.state.db_path) as connection:
        with connection:
            case = _case_or_404(connection, case_id)
            if case["status"] == "CLOSED":
                raise HTTPException(
                    status_code=409,
                    detail={"code": "CASE_CLOSED", "message": "已结案，不能再追加材料"},
                )
            now = utc_iso()
            evidence_ids = list(json.loads(case["evidence_ids_json"] or "[]"))
            snapshot_ids = list(json.loads(case["snapshot_ids_json"] or "[]"))
            if payload.evidence_id:
                _validate_evidence(connection, payload.evidence_id, case["thread_id"])
                if payload.evidence_id not in evidence_ids:
                    evidence_ids.append(payload.evidence_id)
                    _append_case_event(
                        connection,
                        case_id=case_id,
                        event_type="EVIDENCE_LINKED",
                        note=payload.note or f"关联证据 {payload.evidence_id}",
                    )
            if payload.snapshot_id:
                _validate_snapshot(connection, payload.snapshot_id)
                if payload.snapshot_id not in snapshot_ids:
                    snapshot_ids.append(payload.snapshot_id)
                    _append_case_event(
                        connection,
                        case_id=case_id,
                        event_type="SNAPSHOT_LINKED",
                        note=payload.note or f"关联现场快照 {payload.snapshot_id}",
                    )
            connection.execute(
                """
                UPDATE dispute_cases
                   SET evidence_ids_json = ?, snapshot_ids_json = ?, status = 'NEGOTIATING', updated_at = ?
                 WHERE id = ?
                """,
                (
                    json.dumps(evidence_ids, ensure_ascii=False),
                    json.dumps(snapshot_ids, ensure_ascii=False),
                    now,
                    case_id,
                ),
            )
            row = _case_or_404(connection, case_id)
            return _case_from_row(connection, row)


@router.post("/disputes/{case_id}/resolve", response_model=DisputeCase)
def resolve_dispute_case(
    case_id: str, payload: DisputeResolveInput, request: Request
) -> DisputeCase:
    with open_db(request.app.state.db_path) as connection:
        with connection:
            case = _case_or_404(connection, case_id)
            if case["status"] == "CLOSED":
                raise HTTPException(
                    status_code=409,
                    detail={"code": "CASE_CLOSED", "message": "案卷已经结案"},
                )
            now = utc_iso()
            connection.execute(
                """
                UPDATE dispute_cases
                   SET status = 'CLOSED', decision = ?, resolution_note = ?,
                       compensation_cents = ?, closed_at = ?, updated_at = ?
                 WHERE id = ?
                """,
                (
                    payload.decision,
                    payload.note,
                    payload.compensation_cents,
                    now,
                    now,
                    case_id,
                ),
            )
            _append_case_event(
                connection,
                case_id=case_id,
                event_type="RESOLVED",
                note=f"{payload.decision} · {payload.note}",
            )
            if payload.decision == "TENANT_WIN":
                apply_relation_delta(connection, case["tenant_id"], trust=6, anxiety=-5, satisfaction=6)
            elif payload.decision == "COMPROMISE":
                apply_relation_delta(connection, case["tenant_id"], trust=3, anxiety=-4, satisfaction=3)
            elif payload.decision == "LANDLORD_WIN":
                apply_relation_delta(connection, case["tenant_id"], trust=-4, anxiety=6, satisfaction=-3)
            row = _case_or_404(connection, case_id)
            return _case_from_row(connection, row)


@router.get("/disputes/{case_id}", response_model=DisputeCase)
def get_dispute_case(case_id: str, request: Request) -> DisputeCase:
    with open_db(request.app.state.db_path) as connection:
        row = _case_or_404(connection, case_id)
        return _case_from_row(connection, row)
