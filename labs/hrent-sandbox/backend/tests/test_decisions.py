from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services.decisions import DAILY_COST_CENTS, STARTING_CASH_CENTS


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    app = create_app(tmp_path / "landlord-decisions.db", seed=True)
    with TestClient(app) as test_client:
        yield test_client


LISTING = {
    "title": "梧桐里 · 决策测试",
    "address": "广州 · 天河",
    "monthlyRentCents": 660_000,
    "depositMonths": 2,
    "utilityWaterRate": 350,
    "utilityElectricRate": 80,
    "utilityGasRate": 320,
    "orientation": "S",
    "floor": "3/4",
    "note": "南向采光，近地铁。",
    "coverSnapshotId": "",
}

LAYOUT_ID = "wutong-co-living-02"


def set_listing(client: TestClient, rent_cents: int) -> None:
    payload = {**LISTING, "monthlyRentCents": rent_cents}
    response = client.put(f"/api/v1/listings/{LAYOUT_ID}", json=payload)
    assert response.status_code == 200


def decision_state(client: TestClient) -> dict:
    response = client.get(f"/api/v1/decisions/state?layoutId={LAYOUT_ID}")
    assert response.status_code == 200
    return response.json()


def test_pricing_analysis_matches_area_formula(client: TestClient) -> None:
    set_listing(client, 660_000)
    layout = client.get(f"/api/v1/layouts/{LAYOUT_ID}").json()["data"]
    area = sum(float(room["width"]) * float(room["height"]) / 10_000 for room in layout["rooms"])
    state = decision_state(client)
    pricing = state["pricing"]
    assert pricing["monthlyRentCents"] == 660_000
    assert pricing["marketRentCents"] == round(area * 8_000)
    assert pricing["recommendedRentCents"] == pricing["marketRentCents"]
    assert pricing["ratio"] == round(660_000 / pricing["marketRentCents"], 3)
    assert pricing["expectedApplicants"] == 4
    assert pricing["verdict"].startswith("低于市场")
    assert state["cashCents"] == STARTING_CASH_CENTS
    assert state["dailyCostCents"] == DAILY_COST_CENTS
    assert state["projectedEndCents"] == STARTING_CASH_CENTS - DAILY_COST_CENTS * state["totalDays"]


def test_high_rent_generates_fewer_and_refused_applicants(client: TestClient) -> None:
    set_listing(client, 660_000)
    market = decision_state(client)["pricing"]["marketRentCents"]
    set_listing(client, round(market * 1.04))
    refreshed = client.post("/api/v1/decisions/applicants/generate", json={"layoutId": LAYOUT_ID})
    assert refreshed.status_code == 200
    state = refreshed.json()

    assert state["pricing"]["expectedApplicants"] == 3
    assert len(state["applicants"]) == 3
    assert any(not applicant["willAccept"] for applicant in state["applicants"])
    assert any(applicant["willAccept"] for applicant in state["applicants"])
    assert all(applicant["agreedRentCents"] <= applicant["budgetCents"] for applicant in state["applicants"])


def test_accept_creates_tenant_thread_ledger_and_cash(client: TestClient) -> None:
    set_listing(client, 660_000)
    market = decision_state(client)["pricing"]["marketRentCents"]
    set_listing(client, round(market * 1.04))
    refreshed = client.post("/api/v1/decisions/applicants/generate", json={"layoutId": LAYOUT_ID})
    assert refreshed.status_code == 200
    state = refreshed.json()
    applicant = next(item for item in state["applicants"] if item["willAccept"])

    response = client.post(
        f"/api/v1/decisions/applicants/{applicant['id']}/accept",
        json={"roomLabel": "B-202"},
    )
    assert response.status_code == 200
    accepted = response.json()
    assert accepted["acceptedTenantId"]
    assert accepted["acceptedRentCents"] == applicant["agreedRentCents"]
    assert accepted["cashCents"] == STARTING_CASH_CENTS + applicant["agreedRentCents"]
    assert all(item["status"] != "OPEN" for item in accepted["applicants"])

    tenants = client.get("/api/v1/tenants").json()
    tenant = next(item for item in tenants if item["id"] == accepted["acceptedTenantId"])
    assert tenant["name"] == applicant["name"]
    assert tenant["rentStatus"] == "PAID"
    assert tenant["roomLabel"] == "B-202"

    ledger = client.get(f"/api/v1/tenants/{tenant['id']}/ledger").json()
    assert ledger["chargedCents"] == applicant["agreedRentCents"]
    assert ledger["paidCents"] == applicant["agreedRentCents"]

    second = next(item for item in accepted["applicants"] if item["status"] == "REJECTED")
    conflict = client.post(
        f"/api/v1/decisions/applicants/{second['id']}/accept",
        json={"roomLabel": "B-202"},
    )
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["code"] == "ALREADY_LEASED"


def test_accept_refused_applicant_is_409(client: TestClient) -> None:
    set_listing(client, 660_000)
    market = decision_state(client)["pricing"]["marketRentCents"]
    set_listing(client, round(market * 1.04))
    refreshed = client.post("/api/v1/decisions/applicants/generate", json={"layoutId": LAYOUT_ID})
    assert refreshed.status_code == 200
    state = refreshed.json()
    refused = next(item for item in state["applicants"] if not item["willAccept"])

    response = client.post(
        f"/api/v1/decisions/applicants/{refused['id']}/accept",
        json={"roomLabel": "B-202"},
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "APPLICANT_REFUSED"


def test_event_choice_updates_cash_and_recap(client: TestClient) -> None:
    set_listing(client, 660_000)
    state = decision_state(client)
    event = state["currentEvent"]
    assert event["code"] == "KITCHEN_DRAIN"

    response = client.post(
        f"/api/v1/decisions/events/{event['id']}/resolve",
        json={"choice": "A"},
    )
    assert response.status_code == 200
    resolved = response.json()
    assert resolved["cashCents"] == STARTING_CASH_CENTS + event["optionA"]["cashDeltaCents"]
    assert resolved["currentEvent"]["status"] == "RESOLVED"
    assert resolved["currentEvent"]["chosenLabel"] == event["optionA"]["label"]
    assert resolved["recap"][0]["cashDifferenceCents"] == (
        event["optionB"]["cashDeltaCents"] - event["optionA"]["cashDeltaCents"]
    )
    assert resolved["recap"][0]["trustDifference"] == (
        event["optionB"]["trustDelta"] - event["optionA"]["trustDelta"]
    )

    repeated = client.post(
        f"/api/v1/decisions/events/{event['id']}/resolve",
        json={"choice": "B"},
    )
    assert repeated.status_code == 409
    assert repeated.json()["detail"]["code"] == "EVENT_ALREADY_RESOLVED"


def test_settle_day_returns_recap_and_fails_when_cash_negative(client: TestClient) -> None:
    set_listing(client, 660_000)
    for day in (1, 2, 3):
        state = decision_state(client)
        event = state["currentEvent"]
        response = client.post(
            f"/api/v1/decisions/events/{event['id']}/resolve",
            json={"choice": "B"},
        )
        assert response.status_code == 200

        settled = client.post("/api/v1/operations/settle-day", json={"day": day})
        assert settled.status_code == 200
        payload = settled.json()
        assert payload["cashCents"] is not None
        assert payload["dailyCostCents"] == DAILY_COST_CENTS
        assert len(payload["decisionRecap"]) >= 1

        if day == 3:
            assert payload["failed"] is True
            assert payload["grade"] == "F"
            assert payload["completed"] is True
            assert payload["nextDay"] is None
            assert payload["failureReason"] == "试营业现金透支"
            assert payload["cashCents"] < 0

    final_state = decision_state(client)
    assert final_state["failureReason"] == "试营业现金透支"
