from __future__ import annotations

import sqlite3
from datetime import datetime, timedelta, timezone

SLA_HOURS: dict[str, int] = {"HIGH": 4, "MEDIUM": 24, "LOW": 72}
SLA_DUE_SOON_HOURS = 4


def parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def sla_hours_for(urgency: str) -> int:
    return SLA_HOURS.get(urgency, 24)


def sla_due_at(row: sqlite3.Row | dict[str, object]) -> datetime:
    def value(key: str) -> object:
        return row[key] if isinstance(row, dict) else row[key]

    explicit = parse_iso(str(value("sla_due_at"))) if value("sla_due_at") else None
    if explicit is not None:
        return explicit
    created = parse_iso(str(value("created_at"))) or datetime.now(timezone.utc)
    return created + timedelta(hours=sla_hours_for(str(value("urgency"))))


def sla_meta(row: sqlite3.Row | dict[str, object], now: datetime | None = None) -> dict[str, object]:
    """Return display and machine-readable SLA fields for a repair row."""
    moment = now or datetime.now(timezone.utc)
    due = sla_due_at(row)
    status = str(row["status"] if not isinstance(row, dict) else row["status"])
    resolved = parse_iso(str(row["resolved_at"])) if (row["resolved_at"] if not isinstance(row, dict) else row["resolved_at"]) else None
    hours = int(row["sla_hours"] or sla_hours_for(str(row["urgency"]))) if not isinstance(row, dict) else int(
        row.get("sla_hours") or sla_hours_for(str(row["urgency"]))
    )

    if status == "RESOLVED":
        state = "MET" if resolved is not None and resolved <= due else "BREACHED"
    elif moment > due:
        state = "BREACHED"
    elif due - moment <= timedelta(hours=SLA_DUE_SOON_HOURS):
        state = "DUE_SOON"
    else:
        state = "ON_TRACK"

    return {
        "slaHours": hours,
        "slaDueAt": due.isoformat().replace("+00:00", "Z"),
        "slaState": state,
    }
