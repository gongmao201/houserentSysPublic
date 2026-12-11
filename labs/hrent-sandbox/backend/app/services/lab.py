from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from app.db import utc_iso
from app.schemas import (
    LabEvent,
    LabEventInput,
    LabProbeExport,
    LabProbeFinishInput,
    LabProbeRun,
    LabProbeStartInput,
    LabScenarioSummary,
)
from app.services.operations import ensure_session
from app.services.scenarios import Scenario, all_scenarios, get_scenario

KNOWN_PROBES = {
    "digital-twin": "数字孪生",
    "utility-diagnosis": "管线诊断",
    "pricing-decision": "定价决策",
}


def _scenario_summary(scenario: Scenario) -> LabScenarioSummary:
    return LabScenarioSummary(
        id=scenario.id,
        title=scenario.title,
        description=scenario.description,
        total_days=scenario.total_days,
        starting_cash_cents=scenario.starting_cash_cents,
        daily_cost_cents=scenario.daily_cost_cents,
        market_rate_per_sqm_cents=scenario.market_rate_per_sqm_cents,
        market_rate_note=scenario.market_rate_note,
        event_count=len(scenario.event_templates),
        applicant_count=len(scenario.applicant_templates),
    )


def list_scenarios() -> list[LabScenarioSummary]:
    return [_scenario_summary(scenario) for scenario in all_scenarios().values()]


def _run_from_row(row: sqlite3.Row) -> LabProbeRun:
    try:
        metrics = json.loads(row["metrics_json"] or "{}")
    except (TypeError, ValueError):
        metrics = {}
    return LabProbeRun(
        id=row["id"],
        probe_id=row["probe_id"],
        session_id=row["session_id"],
        scenario_id=row["scenario_id"],
        seed=row["seed"],
        status=row["status"],  # type: ignore[arg-type]
        started_at=row["started_at"],
        ended_at=row["ended_at"],
        notes=row["notes"] or "",
        metrics=metrics if isinstance(metrics, dict) else {},
    )


def _event_from_row(row: sqlite3.Row) -> LabEvent:
    try:
        payload = json.loads(row["payload_json"] or "{}")
    except (TypeError, ValueError):
        payload = {}
    return LabEvent(
        id=int(row["id"]),
        run_id=row["run_id"],
        probe_id=row["probe_id"],
        session_id=row["session_id"],
        kind=row["kind"],
        name=row["name"],
        payload=payload if isinstance(payload, dict) else {},
        duration_ms=int(row["duration_ms"]) if row["duration_ms"] is not None else None,
        created_at=row["created_at"],
    )


def _get_run_row(connection: sqlite3.Connection, run_id: str) -> sqlite3.Row:
    row = connection.execute("SELECT * FROM lab_probe_runs WHERE id = ?", (run_id,)).fetchone()
    if row is None:
        raise LookupError("PROBE_NOT_FOUND")
    return row


def _summary(run: LabProbeRun, events: list[LabEvent]) -> dict[str, Any]:
    counts: dict[str, int] = {}
    for event in events:
        counts[event.name] = counts.get(event.name, 0) + 1
    duration_ms = None
    if run.ended_at:
        try:
            started = datetime.fromisoformat(run.started_at.replace("Z", "+00:00"))
            ended = datetime.fromisoformat(run.ended_at.replace("Z", "+00:00"))
            duration_ms = max(0, round((ended - started).total_seconds() * 1000))
        except ValueError:
            duration_ms = None
    return {
        "probeId": run.probe_id,
        "probeLabel": KNOWN_PROBES.get(run.probe_id, run.probe_id),
        "scenarioId": run.scenario_id,
        "seed": run.seed,
        "status": run.status,
        "durationMs": duration_ms,
        "eventCount": len(events),
        "eventCounts": counts,
        "apiErrors": sum(1 for event in events if event.kind == "api" and event.payload.get("error")),
        "views": counts.get("view.changed", 0),
        "layoutSaves": counts.get("layout.saved", 0),
        "decisionActions": (
            counts.get("decision.accepted", 0)
            + counts.get("decision.event-resolved", 0)
            + counts.get("decision.day-settled", 0)
        ),
        "metrics": run.metrics,
    }


def start_probe(
    connection: sqlite3.Connection,
    payload: LabProbeStartInput,
) -> LabProbeRun:
    scenario = get_scenario(payload.scenario_id)
    seed = payload.seed.strip() or uuid.uuid4().hex[:8]
    session = ensure_session(connection, scenario.id, seed)
    run_id = f"probe-{uuid.uuid4().hex[:12]}"
    now = utc_iso()
    connection.execute(
        """
        INSERT INTO lab_probe_runs (
            id, probe_id, session_id, scenario_id, seed, status, started_at, notes, metrics_json
        ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, '', '{}')
        """,
        (run_id, payload.probe_id, session["id"], session["scenario_id"] or scenario.id, seed, now),
    )
    row = _get_run_row(connection, run_id)
    return _run_from_row(row)


def record_event(connection: sqlite3.Connection, run_id: str, payload: LabEventInput) -> LabEvent:
    run = _get_run_row(connection, run_id)
    if run["status"] != "ACTIVE":
        raise ValueError("PROBE_ALREADY_FINISHED")
    now = utc_iso()
    cursor = connection.execute(
        """
        INSERT INTO lab_events (run_id, probe_id, session_id, kind, name, payload_json, duration_ms, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            run_id,
            run["probe_id"],
            run["session_id"],
            payload.kind,
            payload.name,
            json.dumps(payload.payload, ensure_ascii=False),
            payload.duration_ms,
            now,
        ),
    )
    row = connection.execute("SELECT * FROM lab_events WHERE id = ?", (cursor.lastrowid,)).fetchone()
    assert row is not None
    return _event_from_row(row)


def finish_probe(
    connection: sqlite3.Connection,
    run_id: str,
    payload: LabProbeFinishInput,
) -> LabProbeExport:
    run = _get_run_row(connection, run_id)
    if run["status"] != "ACTIVE":
        raise ValueError("PROBE_ALREADY_FINISHED")
    now = utc_iso()
    connection.execute(
        """
        UPDATE lab_probe_runs
           SET status = 'FINISHED', ended_at = ?, notes = ?, metrics_json = ?
         WHERE id = ?
        """,
        (now, payload.notes, json.dumps(payload.metrics, ensure_ascii=False), run_id),
    )
    return probe_export(connection, run_id)


def probe_export(connection: sqlite3.Connection, run_id: str) -> LabProbeExport:
    run_row = _get_run_row(connection, run_id)
    event_rows = connection.execute(
        "SELECT * FROM lab_events WHERE run_id = ? ORDER BY id ASC", (run_id,)
    ).fetchall()
    run = _run_from_row(run_row)
    events = [_event_from_row(row) for row in event_rows]
    return LabProbeExport(
        run=run,
        events=events,
        summary=_summary(run, events),
    )


def list_probes(connection: sqlite3.Connection, limit: int = 20) -> list[LabProbeRun]:
    rows = connection.execute(
        "SELECT * FROM lab_probe_runs ORDER BY started_at DESC LIMIT ?", (limit,)
    ).fetchall()
    return [_run_from_row(row) for row in rows]
