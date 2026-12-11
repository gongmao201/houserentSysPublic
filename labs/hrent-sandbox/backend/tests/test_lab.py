from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    app = create_app(tmp_path / "landlord-lab.db", seed=True)
    with TestClient(app) as test_client:
        yield test_client


def test_lab_scenarios_are_config_driven(client: TestClient) -> None:
    response = client.get("/api/v1/lab/scenarios")
    assert response.status_code == 200
    scenarios = response.json()
    assert {item["id"] for item in scenarios} == {"default", "realistic", "stress"}
    default = next(item for item in scenarios if item["id"] == "default")
    assert default["totalDays"] == 3
    assert default["startingCashCents"] == 300_000
    assert default["dailyCostCents"] == 120_000
    assert default["applicantCount"] == 4
    assert default["eventCount"] == 3
    stress = next(item for item in scenarios if item["id"] == "stress")
    assert stress["startingCashCents"] == 240_000
    assert stress["dailyCostCents"] == 150_000


def test_lab_probe_round_trip_and_export(client: TestClient) -> None:
    start = client.post(
        "/api/v1/lab/probes",
        json={"probeId": "digital-twin", "scenarioId": "default", "seed": "seed-a"},
    )
    assert start.status_code == 201
    run = start.json()
    assert run["id"].startswith("probe-")
    assert run["status"] == "ACTIVE"
    assert run["sessionId"] == "session-trial-3d"

    event = client.post(
        f"/api/v1/lab/probes/{run['id']}/events",
        json={
            "runId": run["id"],
            "kind": "action",
            "name": "layout.saved",
            "payload": {"version": 116},
            "durationMs": 42,
        },
    )
    assert event.status_code == 200

    finish = client.post(
        f"/api/v1/lab/probes/{run['id']}/finish",
        json={"notes": "改图后报告未刷新", "metrics": {"rating": 3}},
    )
    assert finish.status_code == 200
    export = finish.json()
    assert export["contractVersion"] == "probe-export-v1"
    assert export["run"]["status"] == "FINISHED"
    assert export["run"]["notes"] == "改图后报告未刷新"
    assert export["run"]["metrics"] == {"rating": 3}
    assert [item["name"] for item in export["events"]] == ["layout.saved"]
    assert export["summary"]["eventCount"] == 1
    assert export["summary"]["layoutSaves"] == 1
    assert export["summary"]["eventCounts"] == {"layout.saved": 1}
    assert isinstance(export["summary"]["durationMs"], int)


def test_lab_probe_cannot_append_after_finish(client: TestClient) -> None:
    run = client.post("/api/v1/lab/probes", json={"probeId": "utility-diagnosis"}).json()
    assert client.post(f"/api/v1/lab/probes/{run['id']}/finish", json={}).status_code == 200
    again = client.post(
        f"/api/v1/lab/probes/{run['id']}/events",
        json={"runId": run["id"], "kind": "action", "name": "late"},
    )
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "PROBE_ALREADY_FINISHED"


def test_lab_probe_missing_returns_404(client: TestClient) -> None:
    response = client.get("/api/v1/lab/probes/probe-missing")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "PROBE_NOT_FOUND"


def test_lab_probe_rejects_run_id_mismatch(client: TestClient) -> None:
    run = client.post("/api/v1/lab/probes", json={"probeId": "pricing-decision"}).json()
    response = client.post(
        f"/api/v1/lab/probes/{run['id']}/events",
        json={"runId": "probe-other", "kind": "action", "name": "x"},
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "PROBE_RUN_MISMATCH"
