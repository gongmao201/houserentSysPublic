from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import date, datetime, timedelta, timezone

from app.db import utc_iso
from app.schemas import (
    DecisionEvent,
    DecisionOption,
    DecisionPricing,
    DecisionRecap,
    DecisionState,
    RentalApplicant,
)
from app.services.relations import apply_relation_delta
from app.services.scenarios import Scenario, get_scenario, scenario_for_session

_DEFAULT_SCENARIO = get_scenario()
STARTING_CASH_CENTS = _DEFAULT_SCENARIO.starting_cash_cents
DAILY_COST_CENTS = _DEFAULT_SCENARIO.daily_cost_cents
APPLICANT_TEMPLATES = list(_DEFAULT_SCENARIO.applicant_templates)
EVENT_TEMPLATES = dict(_DEFAULT_SCENARIO.event_templates)


def _layout_rooms(connection: sqlite3.Connection, layout_id: str) -> list[dict[str, object]]:
    row = connection.execute(
        "SELECT data_json FROM layouts WHERE layout_id = ?", (layout_id,)
    ).fetchone()
    if row is None:
        return []
    try:
        data = json.loads(row["data_json"])
    except (TypeError, ValueError):
        return []
    rooms = data.get("rooms")
    return rooms if isinstance(rooms, list) else []


def _listing_rent(connection: sqlite3.Connection, layout_id: str) -> int:
    row = connection.execute(
        "SELECT monthly_rent_cents FROM listing_profiles WHERE layout_id = ?", (layout_id,)
    ).fetchone()
    return int(row["monthly_rent_cents"]) if row is not None else 0


def _default_layout_id(connection: sqlite3.Connection) -> str:
    row = connection.execute(
        "SELECT layout_id FROM listing_profiles ORDER BY updated_at DESC LIMIT 1"
    ).fetchone()
    if row is not None:
        return str(row["layout_id"])
    row = connection.execute("SELECT layout_id FROM layouts ORDER BY rowid ASC LIMIT 1").fetchone()
    return str(row["layout_id"]) if row is not None else "wutong-co-living-02"


def _layout_area_m2(connection: sqlite3.Connection, layout_id: str) -> float:
    area = 0.0
    for room in _layout_rooms(connection, layout_id):
        try:
            area += float(room["width"]) * float(room["height"]) / 10_000
        except (KeyError, TypeError, ValueError):
            continue
    return area


def pricing_analysis(
    connection: sqlite3.Connection,
    layout_id: str,
    rent_cents: int,
    scenario: Scenario | None = None,
) -> DecisionPricing:
    active = scenario or _DEFAULT_SCENARIO
    area = _layout_area_m2(connection, layout_id)
    market = max(1, round(area * active.market_rate_per_sqm_cents))
    ratio = round(rent_cents / market, 3) if market else 0
    demand = max(12, min(96, round(98 - max(0, ratio - 0.9) * 220)))
    if ratio <= 0.95:
        expected = 4
    elif ratio <= 1.05:
        expected = 3
    elif ratio <= 1.15:
        expected = 2
    else:
        expected = 1
    days = max(2, min(45, round(3 + max(0, ratio - 0.9) * 22)))
    if ratio <= 0.9:
        verdict = "低于市场，来客多但单间收益薄"
    elif ratio <= 1.05:
        verdict = "贴近市场，最容易成交"
    elif ratio <= 1.15:
        verdict = "高于市场，只剩少数高预算租客"
    else:
        verdict = "显著高于市场，空置风险高"
    return DecisionPricing(
        layout_id=layout_id,
        monthly_rent_cents=rent_cents,
        market_rent_cents=market,
        ratio=ratio,
        demand_score=demand,
        expected_applicants=expected,
        days_to_fill=days,
        verdict=verdict,
        recommended_rent_cents=market,
    )


def _applicant_fit(rent_cents: int, budget_cents: int) -> int:
    if budget_cents <= 0:
        return 0
    if rent_cents <= budget_cents:
        return max(55, min(98, round(98 - (rent_cents / budget_cents) * 12)))
    over = (rent_cents - budget_cents) / budget_cents
    return max(8, min(58, round(88 - over * 400)))


def _applicant_row(row: sqlite3.Row) -> RentalApplicant:
    return RentalApplicant(
        id=row["id"],
        name=row["name"],
        occupation=row["occupation"],
        monthly_income_cents=int(row["monthly_income_cents"]),
        budget_cents=int(row["budget_cents"]),
        quiet_need=row["quiet_need"],  # type: ignore[arg-type]
        pets_need=row["pets_need"],  # type: ignore[arg-type]
        fit_score=int(row["fit_score"]),
        will_accept=bool(row["will_accept"]),
        agreed_rent_cents=int(row["agreed_rent_cents"]),
        avatar_tone=row["avatar_tone"],
        risk_note=row["risk_note"],
        status=row["status"],  # type: ignore[arg-type]
    )


def _event_row(row: sqlite3.Row) -> DecisionEvent:
    return DecisionEvent(
        id=row["id"],
        day=int(row["day"]),
        code=row["code"],
        title=row["title"],
        body=row["body"],
        tenant_id=row["tenant_id"],
        status=row["status"],  # type: ignore[arg-type]
        option_a=DecisionOption(
            label=row["option_a_label"],
            cash_delta_cents=int(row["option_a_cash_delta"]),
            trust_delta=int(row["option_a_trust_delta"]),
            note=row["option_a_note"],
        ),
        option_b=DecisionOption(
            label=row["option_b_label"],
            cash_delta_cents=int(row["option_b_cash_delta"]),
            trust_delta=int(row["option_b_trust_delta"]),
            note=row["option_b_note"],
        ),
        chosen_option=row["chosen_option"],
        chosen_label=row["chosen_label"],
        chosen_cash_delta_cents=(
            int(row["chosen_cash_delta"]) if row["chosen_cash_delta"] is not None else None
        ),
        chosen_trust_delta=(
            int(row["chosen_trust_delta"]) if row["chosen_trust_delta"] is not None else None
        ),
        resolved_at=row["resolved_at"],
    )


def _ensure_economy(
    connection: sqlite3.Connection, session: sqlite3.Row, layout_id: str | None = None
) -> sqlite3.Row:
    row = connection.execute(
        "SELECT * FROM decision_economy WHERE session_id = ?", (session["id"],)
    ).fetchone()
    if row is not None:
        if layout_id and layout_id != row["layout_id"]:
            connection.execute(
                "UPDATE decision_economy SET layout_id = ?, updated_at = ? WHERE session_id = ?",
                (layout_id, utc_iso(), session["id"]),
            )
            row = connection.execute(
                "SELECT * FROM decision_economy WHERE session_id = ?", (session["id"],)
            ).fetchone()
        assert row is not None
        return row
    resolved_layout = layout_id or _default_layout_id(connection)
    active_scenario = scenario_for_session(session)
    now = utc_iso()
    elapsed_days = max(0, int(session["day"]) - 1)
    opening_cash = active_scenario.starting_cash_cents - active_scenario.daily_cost_cents * elapsed_days
    connection.execute(
        """
        INSERT INTO decision_economy (
            session_id, layout_id, cash_cents, starting_cash_cents, daily_cost_cents, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            session["id"],
            resolved_layout,
            opening_cash,
            active_scenario.starting_cash_cents,
            active_scenario.daily_cost_cents,
            now,
        ),
    )
    row = connection.execute(
        "SELECT * FROM decision_economy WHERE session_id = ?", (session["id"],)
    ).fetchone()
    assert row is not None
    return row


def ensure_decision_event(connection: sqlite3.Connection, session: sqlite3.Row, economy: sqlite3.Row) -> None:
    day = int(session["day"])
    template = scenario_for_session(session).event_templates.get(day)
    if template is None:
        return
    event_id = f"event-{session['id']}-{day}"
    existing = connection.execute("SELECT 1 FROM decision_events WHERE id = ?", (event_id,)).fetchone()
    if existing is not None:
        return
    now = utc_iso()
    option_a = template.get("optionA") or {}
    option_b = template.get("optionB") or {}
    label_a = str(option_a.get("label") or "方案 A")
    cash_a = int(option_a.get("cashDeltaCents") or 0)
    trust_a = int(option_a.get("trustDelta") or 0)
    note_a = str(option_a.get("note") or "")
    label_b = str(option_b.get("label") or "方案 B")
    cash_b = int(option_b.get("cashDeltaCents") or 0)
    trust_b = int(option_b.get("trustDelta") or 0)
    note_b = str(option_b.get("note") or "")
    connection.execute(
        """
        INSERT INTO decision_events (
            id, session_id, day, code, title, body, tenant_id,
            option_a_label, option_a_cash_delta, option_a_trust_delta, option_a_note,
            option_b_label, option_b_cash_delta, option_b_trust_delta, option_b_note,
            status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
        """,
        (
            event_id,
            session["id"],
            day,
            template["code"],
            template["title"],
            template["body"],
            economy["accepted_tenant_id"],
            label_a,
            cash_a,
            trust_a,
            note_a,
            label_b,
            cash_b,
            trust_b,
            note_b,
            now,
        ),
    )


def generate_applicants(
    connection: sqlite3.Connection, session: sqlite3.Row, economy: sqlite3.Row, *, refresh: bool
) -> None:
    if economy["accepted_tenant_id"]:
        return
    if not refresh:
        existing = connection.execute(
            "SELECT 1 FROM rental_applicants WHERE session_id = ? AND status = 'OPEN' LIMIT 1",
            (session["id"],),
        ).fetchone()
        if existing is not None:
            return
    connection.execute(
        "DELETE FROM rental_applicants WHERE session_id = ? AND status = 'OPEN'", (session["id"],)
    )
    layout_id = str(economy["layout_id"])
    active_scenario = scenario_for_session(session)
    rent = _listing_rent(connection, layout_id)
    pricing = pricing_analysis(connection, layout_id, rent, active_scenario)
    count = pricing.expected_applicants
    now = utc_iso()
    for index, template in enumerate(active_scenario.applicant_templates[:count]):
        budget = round(pricing.market_rent_cents * float(template.get("budgetFactor", 1)))
        fit = _applicant_fit(rent, budget)
        will_accept = fit >= 55 and rent <= round(budget * 1.15)
        agreed = min(rent, budget)
        note = str(template.get("note") or "")
        if rent > budget:
            note = f"预算比挂牌价低 ¥{(rent - budget) / 100:,.0f}，签约需让价"
        connection.execute(
            """
            INSERT OR REPLACE INTO rental_applicants (
                id, session_id, layout_id, name, occupation, monthly_income_cents,
                budget_cents, quiet_need, pets_need, fit_score, will_accept,
                agreed_rent_cents, avatar_tone, risk_note, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
            """,
            (
                f"applicant-{session['id']}-{index + 1}",
                session["id"],
                layout_id,
                template["name"],
                template["occupation"],
                int(template.get("incomeCents", 0)),
                budget,
                template.get("quiet", "any"),
                template.get("pets", "any"),
                fit,
                1 if will_accept else 0,
                agreed,
                template.get("tone", "#D9C7B3"),
                note,
                now,
            ),
        )


def _recap_for_day(connection: sqlite3.Connection, session: sqlite3.Row, day: int) -> list[DecisionRecap]:
    rows = connection.execute(
        "SELECT * FROM decision_events WHERE session_id = ? AND day = ? AND status = 'RESOLVED'",
        (session["id"], day),
    ).fetchall()
    items: list[DecisionRecap] = []
    for row in rows:
        chosen = str(row["chosen_option"])
        if chosen == "A":
            chosen_cash = int(row["option_a_cash_delta"])
            chosen_trust = int(row["option_a_trust_delta"])
            alt_cash = int(row["option_b_cash_delta"])
            alt_trust = int(row["option_b_trust_delta"])
            alt_label = row["option_b_label"]
        else:
            chosen_cash = int(row["option_b_cash_delta"])
            chosen_trust = int(row["option_b_trust_delta"])
            alt_cash = int(row["option_a_cash_delta"])
            alt_trust = int(row["option_a_trust_delta"])
            alt_label = row["option_a_label"]
        items.append(
            DecisionRecap(
                event_id=row["id"],
                title=row["title"],
                chosen_label=row["chosen_label"],
                alternative_label=alt_label,
                chosen_cash_delta_cents=chosen_cash,
                alternative_cash_delta_cents=alt_cash,
                chosen_trust_delta=chosen_trust,
                alternative_trust_delta=alt_trust,
                cash_difference_cents=alt_cash - chosen_cash,
                trust_difference=alt_trust - chosen_trust,
            )
        )
    return items


def decision_state(
    connection: sqlite3.Connection, session: sqlite3.Row, layout_id: str | None = None
) -> DecisionState:
    economy = _ensure_economy(connection, session, layout_id)
    ensure_decision_event(connection, session, economy)
    generate_applicants(connection, session, economy, refresh=False)
    layout = str(economy["layout_id"])
    rent = _listing_rent(connection, layout)
    active_scenario = scenario_for_session(session)
    pricing = pricing_analysis(connection, layout, rent, active_scenario)
    applicants = connection.execute(
        "SELECT * FROM rental_applicants WHERE session_id = ? ORDER BY created_at ASC, id ASC",
        (session["id"],),
    ).fetchall()
    events = connection.execute(
        "SELECT * FROM decision_events WHERE session_id = ? AND day = ? ORDER BY created_at ASC",
        (session["id"], session["day"]),
    ).fetchall()
    current = next((row for row in events if row["status"] == "OPEN"), events[-1] if events else None)
    remaining = int(session["total_days"]) - int(session["day"]) + 1
    projected = int(economy["cash_cents"]) - int(economy["daily_cost_cents"]) * remaining
    return DecisionState(
        session_day=int(session["day"]),
        total_days=int(session["total_days"]),
        layout_id=layout,
        scenario_id=active_scenario.id,
        scenario_title=active_scenario.title,
        cash_cents=int(economy["cash_cents"]),
        starting_cash_cents=int(economy["starting_cash_cents"]),
        daily_cost_cents=int(economy["daily_cost_cents"]),
        projected_end_cents=projected,
        accepted_tenant_id=economy["accepted_tenant_id"],
        accepted_rent_cents=(
            int(economy["accepted_rent_cents"]) if economy["accepted_rent_cents"] is not None else None
        ),
        failure_reason=economy["failure_reason"],
        pricing=pricing,
        applicants=[_applicant_row(row) for row in applicants],
        current_event=_event_row(current) if current is not None else None,
        events=[_event_row(row) for row in events],
        recap=_recap_for_day(connection, session, int(session["day"])),
    )


def refresh_applicants(
    connection: sqlite3.Connection, session: sqlite3.Row, layout_id: str | None = None
) -> DecisionState:
    economy = _ensure_economy(connection, session, layout_id)
    if economy["accepted_tenant_id"]:
        return decision_state(connection, session, str(economy["layout_id"]))
    generate_applicants(connection, session, economy, refresh=True)
    return decision_state(connection, session, str(economy["layout_id"]))


def accept_applicant(
    connection: sqlite3.Connection,
    session: sqlite3.Row,
    applicant_id: str,
    room_label: str,
) -> DecisionState:
    economy = _ensure_economy(connection, session)
    if economy["accepted_tenant_id"]:
        raise ValueError("ALREADY_LEASED")
    applicant = connection.execute(
        "SELECT * FROM rental_applicants WHERE id = ? AND session_id = ?",
        (applicant_id, session["id"]),
    ).fetchone()
    if applicant is None:
        raise LookupError("APPLICANT_NOT_FOUND")
    if applicant["status"] != "OPEN":
        raise ValueError("APPLICANT_NOT_OPEN")
    if not bool(applicant["will_accept"]):
        raise ValueError("APPLICANT_REFUSED")

    tenant_id = f"tenant-app-{uuid.uuid4().hex[:8]}"
    thread_id = f"thread-{tenant_id}"
    agreed = int(applicant["agreed_rent_cents"])
    now = datetime.now(timezone.utc)
    now_iso = utc_iso(now)
    today = date.today()
    due = (today + timedelta(days=30)).isoformat()
    lease_start = today.isoformat()
    lease_end = (today + timedelta(days=365)).isoformat()
    connection.execute(
        """
        INSERT INTO tenants (
            id, name, role, room_id, room_label, monthly_rent_cents, rent_status,
            rent_due_date, paid_at, lease_start, lease_end, avatar_tone,
            trust_score, anxiety_score, satisfaction_score, mood
        ) VALUES (?, ?, 'tenant', ?, ?, ?, 'PAID', ?, ?, ?, ?, ?, 62, 22, 58, 'pleased')
        """,
        (
            tenant_id,
            applicant["name"],
            f"room-app-{tenant_id}",
            room_label,
            agreed,
            due,
            now_iso,
            lease_start,
            lease_end,
            applicant["avatar_tone"],
        ),
    )
    connection.execute(
        "INSERT INTO threads (id, tenant_id, title, type, created_at, updated_at) VALUES (?, ?, ?, 'daily', ?, ?)",
        (thread_id, tenant_id, "新租客入住", now_iso, now_iso),
    )
    connection.execute(
        """
        INSERT INTO messages (id, thread_id, sender, kind, content, flags_json, moderation_json, meta_json, created_at)
        VALUES (?, ?, 'system', 'system', ?, '[]', 'null', ?, ?)
        """,
        (
            f"msg-{uuid.uuid4().hex[:12]}",
            thread_id,
            f"入住申请已通过：{applicant['name']} 签约 {room_label}，首月租金 ¥{agreed / 100:,.2f}，"
            f"预算 ¥{int(applicant['budget_cents']) / 100:,.0f}。",
            json.dumps(
                {
                    "source": "decision-accept",
                    "applicantId": applicant_id,
                    "roomLabel": room_label,
                    "agreedRentCents": agreed,
                    "systemGenerated": True,
                    "businessEffects": False,
                },
                ensure_ascii=False,
            ),
            now_iso,
        ),
    )
    period = due[:7]
    connection.execute(
        """
        INSERT OR IGNORE INTO ledger_entries (
            id, tenant_id, thread_id, period, entry_type, amount_cents, occurred_at, note, message_id
        ) VALUES (?, ?, ?, ?, 'CHARGE', ?, ?, '新租客首月租金', NULL)
        """,
        (f"ledger-{tenant_id}-{period}-charge", tenant_id, thread_id, period, agreed, now_iso),
    )
    connection.execute(
        """
        INSERT OR IGNORE INTO ledger_entries (
            id, tenant_id, thread_id, period, entry_type, amount_cents, occurred_at, note, message_id
        ) VALUES (?, ?, ?, ?, 'PAYMENT', ?, ?, '签约当日首月租金到账', NULL)
        """,
        (f"ledger-{tenant_id}-{period}-payment", tenant_id, thread_id, period, agreed, now_iso),
    )
    connection.execute(
        "UPDATE rental_applicants SET status = 'ACCEPTED', decided_at = ? WHERE id = ?",
        (now_iso, applicant_id),
    )
    connection.execute(
        "UPDATE rental_applicants SET status = 'REJECTED', decided_at = ? WHERE session_id = ? AND id <> ? AND status = 'OPEN'",
        (now_iso, session["id"], applicant_id),
    )
    new_cash = int(economy["cash_cents"]) + agreed
    connection.execute(
        """
        UPDATE decision_economy
           SET accepted_tenant_id = ?, accepted_rent_cents = ?, cash_cents = ?,
               failure_reason = ?, updated_at = ?
         WHERE session_id = ?
        """,
        (
            tenant_id,
            agreed,
            new_cash,
            "试营业现金透支" if new_cash < 0 else None,
            now_iso,
            session["id"],
        ),
    )
    return decision_state(connection, session, str(economy["layout_id"]))


def resolve_event(
    connection: sqlite3.Connection, session: sqlite3.Row, event_id: str, choice: str
) -> DecisionState:
    economy = _ensure_economy(connection, session)
    event = connection.execute(
        "SELECT * FROM decision_events WHERE id = ? AND session_id = ?",
        (event_id, session["id"]),
    ).fetchone()
    if event is None:
        raise LookupError("EVENT_NOT_FOUND")
    if event["status"] != "OPEN":
        raise ValueError("EVENT_ALREADY_RESOLVED")
    if choice not in {"A", "B"}:
        raise ValueError("EVENT_CHOICE_INVALID")
    label = event[f"option_{choice.lower()}_label"]
    cash_delta = int(event[f"option_{choice.lower()}_cash_delta"])
    trust_delta = int(event[f"option_{choice.lower()}_trust_delta"])
    now = utc_iso()
    connection.execute(
        """
        UPDATE decision_events
           SET status = 'RESOLVED', chosen_option = ?, chosen_label = ?,
               chosen_cash_delta = ?, chosen_trust_delta = ?, resolved_at = ?
         WHERE id = ?
        """,
        (choice, label, cash_delta, trust_delta, now, event_id),
    )
    new_cash = int(economy["cash_cents"]) + cash_delta
    failure_reason = "试营业现金透支" if new_cash < 0 else None
    connection.execute(
        "UPDATE decision_economy SET cash_cents = ?, failure_reason = ?, updated_at = ? WHERE session_id = ?",
        (new_cash, failure_reason, now, session["id"]),
    )
    target = economy["accepted_tenant_id"] or "tenant-chen"
    tenant = connection.execute("SELECT 1 FROM tenants WHERE id = ?", (target,)).fetchone()
    if tenant is not None and trust_delta:
        apply_relation_delta(
            connection,
            target,
            trust=trust_delta,
            anxiety=max(0, -trust_delta // 2),
            satisfaction=max(-6, min(4, trust_delta // 2)),
        )
    return decision_state(connection, session, str(economy["layout_id"]))


def settle_decision_day(connection: sqlite3.Connection, session: sqlite3.Row) -> dict[str, object]:
    economy = _ensure_economy(connection, session)
    day = int(session["day"])
    now = utc_iso()
    cash = int(economy["cash_cents"]) - int(economy["daily_cost_cents"])
    failure_reason = "试营业现金透支" if cash < 0 else None
    connection.execute(
        "UPDATE decision_economy SET cash_cents = ?, failure_reason = ?, updated_at = ? WHERE session_id = ?",
        (cash, failure_reason, now, session["id"]),
    )
    recap = _recap_for_day(connection, session, day)
    return {
        "cash_cents": cash,
        "daily_cost_cents": int(economy["daily_cost_cents"]),
        "failed": cash < 0,
        "failure_reason": failure_reason,
        "decision_recap": recap,
    }
