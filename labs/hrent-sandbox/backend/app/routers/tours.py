from __future__ import annotations

import json
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import AliasChoices, BaseModel, Field

from app.db import immediate_transaction, open_db, utc_iso
from app.services.tour_slots import TOUR_SLOTS

router = APIRouter(prefix="/api/v1/tour-bookings", tags=["tour"])

SLOT_CAPACITY = 2
ACTIVE_STATUSES = ("PENDING", "CONFIRMED")
BookingStatus = Literal["PENDING", "CONFIRMED", "CANCELLED"]


class TourBookingInput(BaseModel):
    """前端按 camelCase 提交，旧测试与脚本用 snake_case，两种都接。"""

    layout_id: str = Field(min_length=1, max_length=80, validation_alias=AliasChoices("layout_id", "layoutId"))
    layout_name: str = Field(min_length=1, max_length=80, validation_alias=AliasChoices("layout_name", "layoutName"))
    slot: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=24)
    note: str | None = Field(default=None, max_length=120)


class TourBookingStatusInput(BaseModel):
    status: BookingStatus


class TourSlotSummary(BaseModel):
    slot: str
    taken: int
    capacity: int
    available: bool


def _row_to_booking(
    row,
    notified_thread_id: str | None = None,
    system_message_id: str | None = None,
) -> dict[str, object]:
    return {
        "id": row["id"],
        "layoutId": row["layout_id"],
        "layoutName": row["layout_name"],
        "slot": row["slot"],
        "name": row["name"],
        "note": row["note"] or "",
        "status": row["status"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "notifiedThreadId": notified_thread_id,
        "systemMessageId": system_message_id,
    }


def _viewing_thread_id(connection) -> str | None:
    """看房确认落到最近活动的 viewing 线程；没有就不伪造通知对象。"""
    row = connection.execute(
        """
        SELECT id FROM threads
        WHERE type = 'viewing'
        ORDER BY updated_at DESC, rowid DESC
        LIMIT 1
        """
    ).fetchone()
    return row["id"] if row else None


def _write_confirmation_notice(connection, booking, thread_id: str, now: str) -> str:
    """服务端直接写 system 消息；不经过 /messages，不接受客户端 effects。"""
    message_id = f"msg-{uuid4().hex[:12]}"
    content = (
        f"看房预约已确认：{booking['slot']}。房东会在楼栋入口接待，"
        "行程约 20 分钟；如需改期，请提前在站内说明。"
    )
    meta = {
        "bookingId": booking["id"],
        "layoutId": booking["layout_id"],
        "slot": booking["slot"],
        "source": "tour-confirm",
        "systemGenerated": True,
        "businessEffects": False,
    }
    connection.execute(
        """
        INSERT INTO messages (
            id, thread_id, sender, kind, content, display_content, flags_json,
            moderation_json, evidence_id, meta_json, created_at
        ) VALUES (?, ?, 'system', 'system', ?, ?, '[]', '{}', NULL, ?, ?)
        """,
        (
            message_id,
            thread_id,
            content,
            content,
            json.dumps(meta, ensure_ascii=False),
            now,
        ),
    )
    connection.execute(
        "UPDATE threads SET updated_at = ? WHERE id = ?", (now, thread_id)
    )
    return message_id


@router.get("/slots", response_model=list[TourSlotSummary])
def list_slot_summary(
    request: Request,
    layout_id: str = Query(alias="layoutId", min_length=1, max_length=80),
) -> list[TourSlotSummary]:
    """租客端只看时段余量，不暴露其他看房人的称呼。"""
    with open_db(request.app.state.db_path) as connection:
        rows = connection.execute(
            """
            SELECT slot, COUNT(*) AS taken
            FROM tour_bookings
            WHERE layout_id = ? AND status IN ('PENDING', 'CONFIRMED')
            GROUP BY slot
            """,
            (layout_id,),
        ).fetchall()
    counts = {row["slot"]: row["taken"] for row in rows}
    return [
        TourSlotSummary(
            slot=slot,
            taken=counts.get(slot, 0),
            capacity=SLOT_CAPACITY,
            available=counts.get(slot, 0) < SLOT_CAPACITY,
        )
        for slot in TOUR_SLOTS
    ]


@router.get("")
def list_bookings(
    request: Request,
    layout_id: str | None = Query(default=None, alias="layoutId"),
    status: str | None = Query(default=None),
) -> list[dict[str, object]]:
    sql = "SELECT * FROM tour_bookings"
    clauses: list[str] = []
    params: list[object] = []
    if layout_id:
        clauses.append("layout_id = ?")
        params.append(layout_id)
    if status:
        clauses.append("status = ?")
        params.append(status.upper())
    if clauses:
        sql += " WHERE " + " AND ".join(clauses)
    sql += " ORDER BY CASE status WHEN 'PENDING' THEN 0 WHEN 'CONFIRMED' THEN 1 ELSE 2 END, created_at DESC"
    with open_db(request.app.state.db_path) as connection:
        rows = connection.execute(sql, params).fetchall()
    return [_row_to_booking(row) for row in rows]


@router.get("/{booking_id}")
def get_booking(booking_id: str, request: Request) -> dict[str, object]:
    """租客凭预约号回查状态；不按称呼批量查，避免枚举他人预约。"""
    with open_db(request.app.state.db_path) as connection:
        row = connection.execute(
            "SELECT * FROM tour_bookings WHERE id = ?", (booking_id,)
        ).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "TOUR_NOT_FOUND", "message": "看房预约不存在，可能已被清理"},
        )
    return _row_to_booking(row)


@router.post("", status_code=201)
def create_booking(payload: TourBookingInput, request: Request) -> dict[str, object]:
    now = utc_iso()
    booking_id = f"tour-{uuid4().hex[:12]}"
    with open_db(request.app.state.db_path) as connection:
        layout = connection.execute(
            "SELECT 1 FROM layouts WHERE layout_id = ?", (payload.layout_id,)
        ).fetchone()
        if layout is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "LAYOUT_NOT_FOUND", "message": "户型不存在，链接可能已过期"},
            )
        active = connection.execute(
            """
            SELECT COUNT(*) AS taken FROM tour_bookings
            WHERE layout_id = ? AND slot = ? AND status IN ('PENDING', 'CONFIRMED')
            """,
            (payload.layout_id, payload.slot),
        ).fetchone()["taken"]
        if active >= SLOT_CAPACITY:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "TOUR_SLOT_FULL",
                    "message": f"{payload.slot} 已约满，换一个时段或让房东加开场次",
                },
            )
        duplicate = connection.execute(
            """
            SELECT 1 FROM tour_bookings
            WHERE layout_id = ? AND slot = ? AND name = ? AND status IN ('PENDING', 'CONFIRMED')
            """,
            (payload.layout_id, payload.slot, payload.name),
        ).fetchone()
        if duplicate is not None:
            raise HTTPException(
                status_code=409,
                detail={"code": "TOUR_DUPLICATE", "message": "这个时段你已经提交过看房意向"},
            )
        connection.execute(
            """
            INSERT INTO tour_bookings
                (id, layout_id, layout_name, slot, name, note, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
            """,
            (
                booking_id,
                payload.layout_id,
                payload.layout_name,
                payload.slot,
                payload.name,
                payload.note,
                now,
                now,
            ),
        )
        connection.commit()
        row = connection.execute(
            "SELECT * FROM tour_bookings WHERE id = ?", (booking_id,)
        ).fetchone()
    return _row_to_booking(row)


@router.patch("/{booking_id}")
def update_booking_status(
    booking_id: str,
    payload: TourBookingStatusInput,
    request: Request,
) -> dict[str, object]:
    now = utc_iso()
    with open_db(request.app.state.db_path) as connection:
        row = connection.execute(
            "SELECT * FROM tour_bookings WHERE id = ?", (booking_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "TOUR_NOT_FOUND", "message": "看房预约不存在"},
            )
        if row["status"] == "CANCELLED" and payload.status != "CANCELLED":
            raise HTTPException(
                status_code=409,
                detail={"code": "TOUR_CLOSED", "message": "已取消的预约不能直接改回"},
            )
        notified_thread_id: str | None = None
        system_message_id: str | None = None
        with immediate_transaction(connection):
            connection.execute(
                "UPDATE tour_bookings SET status = ?, updated_at = ? WHERE id = ?",
                (payload.status, now, booking_id),
            )
            # 只有 PENDING -> CONFIRMED 这一次写系统提示，重复确认不刷屏。
            if row["status"] != "CONFIRMED" and payload.status == "CONFIRMED":
                notified_thread_id = _viewing_thread_id(connection)
                if notified_thread_id:
                    system_message_id = _write_confirmation_notice(
                        connection, row, notified_thread_id, now
                    )
        updated = connection.execute(
            "SELECT * FROM tour_bookings WHERE id = ?", (booking_id,)
        ).fetchone()
    return _row_to_booking(updated, notified_thread_id, system_message_id)
