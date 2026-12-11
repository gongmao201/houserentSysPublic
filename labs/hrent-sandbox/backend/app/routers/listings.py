from __future__ import annotations

import sqlite3

from fastapi import APIRouter, HTTPException, Request

from app.db import open_db, utc_iso
from app.schemas import ListingProfile, ListingProfileInput

router = APIRouter(prefix="/api/v1/listings", tags=["listings"])


def _default_profile(layout_id: str) -> ListingProfile:
    return ListingProfile(
        id=f"listing-{layout_id}",
        layout_id=layout_id,
        title="",
        address="",
        monthly_rent_cents=0,
        deposit_months=0,
        utility_water_rate=0,
        utility_electric_rate=0,
        utility_gas_rate=0,
        orientation=None,
        floor="",
        note="",
        cover_snapshot_id="",
        created_at="",
        updated_at="",
    )


def _profile_from_row(row: sqlite3.Row) -> ListingProfile:
    return ListingProfile(
        id=f"listing-{row['layout_id']}",
        layout_id=row["layout_id"],
        title=row["title"],
        address=row["address"],
        monthly_rent_cents=row["monthly_rent_cents"],
        deposit_months=row["deposit_months"],
        utility_water_rate=row["utility_water_rate"],
        utility_electric_rate=row["utility_electric_rate"],
        utility_gas_rate=row["utility_gas_rate"],
        orientation=row["orientation"] or None,
        floor=row["floor"],
        note=row["note"],
        cover_snapshot_id=row["cover_snapshot_id"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _require_layout(connection: sqlite3.Connection, layout_id: str) -> None:
    row = connection.execute("SELECT 1 FROM layouts WHERE layout_id = ?", (layout_id,)).fetchone()
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "LAYOUT_NOT_FOUND", "message": "户型尚不存在，无法绑定房源档案"},
        )


@router.get("/{layout_id}", response_model=ListingProfile)
def get_listing(layout_id: str, request: Request) -> ListingProfile:
    with open_db(request.app.state.db_path) as connection:
        _require_layout(connection, layout_id)
        row = connection.execute(
            "SELECT * FROM listing_profiles WHERE layout_id = ?", (layout_id,)
        ).fetchone()
        return _profile_from_row(row) if row is not None else _default_profile(layout_id)


@router.put("/{layout_id}", response_model=ListingProfile)
def save_listing(layout_id: str, payload: ListingProfileInput, request: Request) -> ListingProfile:
    with open_db(request.app.state.db_path) as connection:
        _require_layout(connection, layout_id)
        now = utc_iso()
        with connection:
            connection.execute(
                """
                INSERT INTO listing_profiles (
                    layout_id, title, address, monthly_rent_cents, deposit_months,
                    utility_water_rate, utility_electric_rate, utility_gas_rate,
                    orientation, floor, note, cover_snapshot_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(layout_id) DO UPDATE SET
                    title = excluded.title,
                    address = excluded.address,
                    monthly_rent_cents = excluded.monthly_rent_cents,
                    deposit_months = excluded.deposit_months,
                    utility_water_rate = excluded.utility_water_rate,
                    utility_electric_rate = excluded.utility_electric_rate,
                    utility_gas_rate = excluded.utility_gas_rate,
                    orientation = excluded.orientation,
                    floor = excluded.floor,
                    note = excluded.note,
                    cover_snapshot_id = excluded.cover_snapshot_id,
                    updated_at = excluded.updated_at
                """,
                (
                    layout_id,
                    payload.title.strip(),
                    payload.address.strip(),
                    payload.monthly_rent_cents,
                    payload.deposit_months,
                    payload.utility_water_rate,
                    payload.utility_electric_rate,
                    payload.utility_gas_rate,
                    payload.orientation or "",
                    payload.floor.strip(),
                    payload.note.strip(),
                    payload.cover_snapshot_id.strip(),
                    now,
                    now,
                ),
            )
        row = connection.execute(
            "SELECT * FROM listing_profiles WHERE layout_id = ?", (layout_id,)
        ).fetchone()
        if row is None:  # pragma: no cover
            raise HTTPException(status_code=500, detail={"code": "LISTING_WRITE_FAILED"})
        return _profile_from_row(row)
