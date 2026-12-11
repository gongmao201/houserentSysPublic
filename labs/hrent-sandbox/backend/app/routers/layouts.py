from __future__ import annotations

import sqlite3

from fastapi import APIRouter, HTTPException, Request

from app.db import open_db, utc_iso
from app.schemas import LayoutResponse, LayoutSaveRequest
from app.services.layouts import (
    FloorplanValidationError,
    get_layout_row,
    layout_response_from_row,
    validate_floorplan,
)

router = APIRouter(prefix="/api/v1/layouts", tags=["layouts"])


@router.get("/{layout_id}", response_model=LayoutResponse)
def get_layout(layout_id: str, request: Request) -> LayoutResponse:
    with open_db(request.app.state.db_path) as connection:
        row = get_layout_row(connection, layout_id)
        if row is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "LAYOUT_NOT_FOUND", "message": "户型尚未保存到服务端"},
            )
        return layout_response_from_row(row)


@router.put("/{layout_id}", response_model=LayoutResponse)
def save_layout(layout_id: str, payload: LayoutSaveRequest, request: Request) -> LayoutResponse:
    if payload.data.id != layout_id:
        raise HTTPException(
            status_code=422,
            detail={"code": "LAYOUT_ID_MISMATCH", "message": "URL 中的 layoutId 与户型数据不一致"},
        )

    try:
        validate_floorplan(payload.data)
    except FloorplanValidationError as error:
        raise HTTPException(
            status_code=422,
            detail={"code": "FLOORPLAN_INVALID", "message": "户型数据校验失败", "issues": error.issues},
        ) from error

    with open_db(request.app.state.db_path) as connection:
        now = utc_iso()
        candidate_version = payload.version + 1
        payload.data.version = candidate_version
        payload.data.updated_at = now
        serialized = payload.data.model_dump_json(by_alias=True)

        # 条件 UPDATE 把“版本比对 + 写入”压成一条原子语句。
        # 两个同版本请求只有一个能把 vN 改成 vN+1，另一个 rowcount=0 后返回 409。
        with connection:
            cursor = connection.execute(
                """
                UPDATE layouts
                   SET version = ?, data_json = ?, updated_at = ?
                 WHERE layout_id = ? AND version = ?
                """,
                (candidate_version, serialized, now, layout_id, payload.version),
            )

        if cursor.rowcount == 1:
            row = get_layout_row(connection, layout_id)
            if row is None:  # pragma: no cover - 同一连接内不应发生
                raise HTTPException(
                    status_code=500,
                    detail={"code": "LAYOUT_READBACK_FAILED", "message": "户型写入后无法读回"},
                )
            return layout_response_from_row(row)

        latest = get_layout_row(connection, layout_id)
        if latest is not None:
            latest_response = layout_response_from_row(latest)
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "VERSION_CONFLICT",
                    "message": f"服务端已更新到 v{latest['version']}，请刷新或合并后再保存",
                    "currentVersion": latest["version"],
                    "latest": latest_response.model_dump(mode="json", by_alias=True),
                },
            )

        # 布局尚不存在：只允许创建 v1。并发创建由 layout_id 主键兜底，
        # 失败方重新读取 latest 后返回 409，而不是覆盖赢家。
        payload.data.version = 1
        payload.data.updated_at = now
        serialized = payload.data.model_dump_json(by_alias=True)
        try:
            with connection:
                connection.execute(
                    "INSERT INTO layouts (layout_id, version, data_json, updated_at) VALUES (?, ?, ?, ?)",
                    (layout_id, 1, serialized, now),
                )
        except sqlite3.IntegrityError as error:
            latest = get_layout_row(connection, layout_id)
            if latest is None:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "code": "LAYOUT_CREATE_CONFLICT",
                        "message": "户型创建发生并发冲突，请重新加载",
                        "currentVersion": 0,
                        "latest": None,
                    },
                ) from error
            latest_response = layout_response_from_row(latest)
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "VERSION_CONFLICT",
                    "message": f"户型已被另一个请求创建为 v{latest['version']}，请刷新或合并",
                    "currentVersion": latest["version"],
                    "latest": latest_response.model_dump(mode="json", by_alias=True),
                },
            ) from error

        row = get_layout_row(connection, layout_id)
        if row is None:  # pragma: no cover
            raise HTTPException(
                status_code=500,
                detail={"code": "LAYOUT_READBACK_FAILED", "message": "户型创建后无法读回"},
            )
        return layout_response_from_row(row)
