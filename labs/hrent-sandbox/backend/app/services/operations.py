from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import date, datetime, timedelta, timezone

from app.db import utc_iso
from app.schemas import (
    DailyTask,
    DaySettlement,
    DecisionRecap,
    GameSession,
    LedgerEntry,
    LedgerSummary,
    OperationsState,
    PortfolioLedger,
    RelationSummary,
    SlaSummary,
    TaskResult,
)
from app.services.decisions import settle_decision_day
from app.services.relations import apply_relation_delta
from app.services.scenarios import get_scenario
from app.services.sla import sla_meta

TOTAL_DAYS = 3
SESSION_ID = "session-trial-3d"

TASK_TEMPLATES: dict[int, list[dict[str, object]]] = {
    1: [
        {
            "code": "D1_REPAIR_ACCEPT",
            "kind": "REPAIR_ACCEPT",
            "title": "先稳住漏水",
            "description": "苏晴的 B-201 上水管仍在渗水。先受理并派单，拖延会放大损失。",
            "target": "repair-su-pipe",
            "reward": 30,
            "penalty": 12,
        },
        {
            "code": "D1_RENT_COLLECT",
            "kind": "RENT_COLLECT",
            "title": "追回 A-102 逾期房租",
            "description": "陈志远已逾期。催缴或确认到账都算推进，但只有到账才真正消除风险。",
            "target": "tenant-chen",
            "reward": 30,
            "penalty": 12,
        },
        {
            "code": "D1_VIEWING_CONFIRM",
            "kind": "VIEWING_CONFIRM",
            "title": "确认周六看房",
            "description": "周予安在等确认。看房转化会影响后续入住率与口碑。",
            "target": "thread-zhou",
            "reward": 20,
            "penalty": 6,
        },
    ],
    2: [
        {
            "code": "D2_REPAIR_RESOLVE",
            "kind": "REPAIR_RESOLVE",
            "title": "把漏水工单真正闭环",
            "description": "受理不等于解决。完结 B-201 工单，留下处理说明与费用。",
            "target": "repair-su-pipe",
            "reward": 30,
            "penalty": 12,
        },
        {
            "code": "D2_LEDGER_BALANCED",
            "kind": "LEDGER_BALANCED",
            "title": "让本月账本对齐",
            "description": "所有在租租客的应收与实收要能对上；不要只看状态标签。",
            "target": "current",
            "reward": 25,
            "penalty": 10,
        },
        {
            "code": "D2_SNAPSHOT_CREATE",
            "kind": "SNAPSHOT_CREATE",
            "title": "补一张 3D 现场快照",
            "description": "为 B-201 保存当前机位与光照下的现场快照，作为维修/纠纷上下文。",
            "target": "room-b201",
            "reward": 20,
            "penalty": 5,
        },
    ],
    3: [
        {
            "code": "D3_DISPUTE_RESOLVE",
            "kind": "DISPUTE_RESOLVE",
            "title": "给纠纷一个结论",
            "description": "把证据、快照与沟通归入案卷，并记录调解结果。",
            "target": "any",
            "reward": 30,
            "penalty": 12,
        },
        {
            "code": "D3_REPAIRS_CLEAR",
            "kind": "REPAIRS_CLEAR",
            "title": "清空开放工单",
            "description": "试营业结束前，不应留下未处理的开放工单。",
            "target": "all",
            "reward": 30,
            "penalty": 12,
        },
        {
            "code": "D3_RENT_CLEAR",
            "kind": "RENT_ALL_CURRENT",
            "title": "本月租金全部落账",
            "description": "所有在租房间的账本应收都已核销。",
            "target": "current",
            "reward": 20,
            "penalty": 8,
        },
    ],
}


def billing_period(row: sqlite3.Row | dict[str, object]) -> str:
    due = row["rent_due_date"] if not isinstance(row, dict) else row.get("rent_due_date")
    if due:
        return str(due)[:7]
    return date.today().strftime("%Y-%m")


def _tenant_rows(connection: sqlite3.Connection) -> list[sqlite3.Row]:
    return connection.execute(
        "SELECT * FROM tenants WHERE role = 'tenant' ORDER BY room_label ASC"
    ).fetchall()


def _period_for_tenant(connection: sqlite3.Connection, tenant_id: str) -> str:
    row = connection.execute("SELECT * FROM tenants WHERE id = ?", (tenant_id,)).fetchone()
    return billing_period(row) if row is not None else date.today().strftime("%Y-%m")


def ensure_session(
    connection: sqlite3.Connection,
    scenario_id: str | None = None,
    seed: str = "",
) -> sqlite3.Row:
    row = connection.execute(
        "SELECT * FROM game_sessions ORDER BY started_at ASC LIMIT 1"
    ).fetchone()
    if row is not None:
        return row
    scenario = get_scenario(scenario_id)
    now = utc_iso()
    connection.execute(
        """
        INSERT INTO game_sessions (id, day, total_days, scenario_id, seed, status, started_at, updated_at)
        VALUES (?, 1, ?, ?, ?, 'ACTIVE', ?, ?)
        """,
        (SESSION_ID, scenario.total_days, scenario.id, seed, now, now),
    )
    row = connection.execute("SELECT * FROM game_sessions WHERE id = ?", (SESSION_ID,)).fetchone()
    assert row is not None
    return row


def ensure_tasks(connection: sqlite3.Connection, session: sqlite3.Row) -> None:
    day = int(session["day"])
    for template in TASK_TEMPLATES.get(day, []):
        code = str(template["code"])
        task_id = f"task-{session['id']}-{day}-{code.lower()}"
        connection.execute(
            """
            INSERT OR IGNORE INTO daily_tasks (
                id, session_id, day, code, kind, title, description, target_id,
                status, reward, penalty, progress
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, '')
            """,
            (
                task_id,
                session["id"],
                day,
                code,
                template["kind"],
                template["title"],
                template["description"],
                template["target"],
                template["reward"],
                template["penalty"],
            ),
        )


def ensure_ledger_charges(connection: sqlite3.Connection) -> None:
    for tenant in _tenant_rows(connection):
        period = billing_period(tenant)
        charge_id = f"ledger-{tenant['id']}-{period}-charge"
        connection.execute(
            """
            INSERT OR IGNORE INTO ledger_entries (
                id, tenant_id, thread_id, period, entry_type, amount_cents,
                occurred_at, note, message_id
            ) VALUES (?, ?, NULL, ?, 'CHARGE', ?, ?, ?, NULL)
            """,
            (
                charge_id,
                tenant["id"],
                period,
                int(tenant["monthly_rent_cents"]),
                tenant["rent_due_date"] or utc_iso(),
                f"{period} 月租金账单",
            ),
        )
        if tenant["rent_status"] == "PAID":
            payment_id = f"ledger-{tenant['id']}-{period}-payment"
            connection.execute(
                """
                INSERT OR IGNORE INTO ledger_entries (
                    id, tenant_id, thread_id, period, entry_type, amount_cents,
                    occurred_at, note, message_id
                ) VALUES (?, ?, NULL, ?, 'PAYMENT', ?, ?, ?, NULL)
                """,
                (
                    payment_id,
                    tenant["id"],
                    period,
                    int(tenant["monthly_rent_cents"]),
                    tenant["paid_at"] or utc_iso(),
                    "已确认到账（种子/历史）",
                ),
            )


def record_rent_payment(
    connection: sqlite3.Connection,
    *,
    tenant_id: str,
    thread_id: str,
    message_id: str | None,
) -> bool:
    """Append a payment once per tenant/period. Returns True when a new entry was written."""
    ensure_ledger_charges(connection)
    period = _period_for_tenant(connection, tenant_id)
    tenant = connection.execute("SELECT * FROM tenants WHERE id = ?", (tenant_id,)).fetchone()
    if tenant is None:
        return False
    entry_id = f"ledger-{tenant_id}-{period}-payment"
    cursor = connection.execute(
        """
        INSERT OR IGNORE INTO ledger_entries (
            id, tenant_id, thread_id, period, entry_type, amount_cents,
            occurred_at, note, message_id
        ) VALUES (?, ?, ?, ?, 'PAYMENT', ?, ?, ?, ?)
        """,
        (
            entry_id,
            tenant_id,
            thread_id,
            period,
            int(tenant["monthly_rent_cents"]),
            utc_iso(),
            "房东确认收租",
            message_id,
        ),
    )
    if cursor.rowcount > 0:
        return True
    # A PAID tenant seeded at startup may already own a placeholder PAYMENT row with
    # no message link. Backfill it from the confirmation that is happening now so the
    # ledger stays append-only while still pointing at the actual proof message.
    backfilled = connection.execute(
        """
        UPDATE ledger_entries
           SET thread_id = ?, message_id = ?, occurred_at = ?, note = ?
         WHERE id = ? AND message_id IS NULL
        """,
        (thread_id, message_id, utc_iso(), "房东确认收租", entry_id),
    )
    return backfilled.rowcount > 0


def record_rent_reminder(
    connection: sqlite3.Connection,
    *,
    tenant_id: str,
    thread_id: str,
    message_id: str | None,
    note: str,
) -> None:
    entry_id = f"ledger-reminder-{uuid.uuid4().hex[:12]}"
    connection.execute(
        """
        INSERT INTO ledger_entries (
            id, tenant_id, thread_id, period, entry_type, amount_cents,
            occurred_at, note, message_id
        ) VALUES (?, ?, ?, ?, 'REMINDER', 0, ?, ?, ?)
        """,
        (entry_id, tenant_id, thread_id, _period_for_tenant(connection, tenant_id), utc_iso(), note, message_id),
    )


def _entry_from_row(row: sqlite3.Row) -> LedgerEntry:
    return LedgerEntry(
        id=row["id"],
        tenant_id=row["tenant_id"],
        thread_id=row["thread_id"],
        period=row["period"],
        entry_type=row["entry_type"],
        amount_cents=row["amount_cents"],
        occurred_at=row["occurred_at"],
        note=row["note"],
        message_id=row["message_id"],
    )


def ledger_for_tenant(connection: sqlite3.Connection, tenant_id: str) -> LedgerSummary:
    ensure_ledger_charges(connection)
    tenant = connection.execute("SELECT * FROM tenants WHERE id = ?", (tenant_id,)).fetchone()
    if tenant is None:
        raise LookupError(tenant_id)
    period = billing_period(tenant)
    rows = connection.execute(
        """
        SELECT * FROM ledger_entries
         WHERE tenant_id = ? AND period = ?
         ORDER BY occurred_at ASC, rowid ASC
        """,
        (tenant_id, period),
    ).fetchall()
    entries = [_entry_from_row(row) for row in rows]
    charged = sum(entry.amount_cents for entry in entries if entry.entry_type == "CHARGE")
    paid = sum(entry.amount_cents for entry in entries if entry.entry_type == "PAYMENT")
    outstanding = max(0, charged - paid)
    if str(tenant["rent_status"]) == "OVERDUE":
        status = "OVERDUE"
    elif charged and outstanding == 0:
        status = "PAID"
    elif charged:
        status = "DUE"
    else:
        status = "NONE"
    return LedgerSummary(
        tenant_id=tenant_id,
        period=period,
        charged_cents=charged,
        paid_cents=paid,
        outstanding_cents=outstanding,
        status=status,  # type: ignore[arg-type]
        entries=entries,
    )


def portfolio_ledger(connection: sqlite3.Connection) -> PortfolioLedger:
    ensure_ledger_charges(connection)
    period = date.today().strftime("%Y-%m")
    rows = connection.execute(
        """
        SELECT le.entry_type, SUM(le.amount_cents) AS amount
          FROM ledger_entries le
          JOIN tenants t ON t.id = le.tenant_id
         WHERE t.role = 'tenant' AND le.period = ?
         GROUP BY le.entry_type
        """,
        (period,),
    ).fetchall()
    by_type = {row["entry_type"]: int(row["amount"] or 0) for row in rows}
    charged = by_type.get("CHARGE", 0)
    paid = by_type.get("PAYMENT", 0)
    outstanding = max(0, charged - paid)
    overdue = connection.execute(
        "SELECT COUNT(*) AS count FROM tenants WHERE role = 'tenant' AND rent_status = 'OVERDUE'"
    ).fetchone()["count"]
    return PortfolioLedger(
        period=period,
        charged_cents=charged,
        paid_cents=paid,
        outstanding_cents=outstanding,
        paid_ratio=round(paid / charged, 3) if charged else 0,
        overdue_count=int(overdue),
    )


def _task_done(connection: sqlite3.Connection, task: sqlite3.Row) -> tuple[bool, str]:
    kind = str(task["kind"])
    target = str(task["target_id"] or "")
    if kind == "REPAIR_ACCEPT":
        row = connection.execute("SELECT * FROM repairs WHERE id = ?", (target,)).fetchone()
        if row is None:
            return False, "工单不存在"
        if row["status"] in {"IN_PROGRESS", "RESOLVED"}:
            return True, "已受理并派单"
        return False, "等待受理"
    if kind == "REPAIR_RESOLVE":
        row = connection.execute("SELECT * FROM repairs WHERE id = ?", (target,)).fetchone()
        if row is None:
            return False, "工单不存在"
        if row["status"] == "RESOLVED":
            return True, "工单已完结"
        return False, "尚未完结"
    if kind == "RENT_COLLECT":
        row = connection.execute("SELECT * FROM tenants WHERE id = ?", (target,)).fetchone()
        if row is None:
            return False, "租客不存在"
        if row["rent_status"] == "PAID":
            return True, "本期已到账"
        return False, "仍未到账"
    if kind == "VIEWING_CONFIRM":
        row = connection.execute(
            "SELECT 1 FROM messages WHERE thread_id = ? AND sender = 'landlord' AND kind = 'viewing' LIMIT 1",
            (target,),
        ).fetchone()
        return (True, "已发出看房确认") if row else (False, "等待确认")
    if kind == "SNAPSHOT_CREATE":
        row = connection.execute(
            "SELECT 1 FROM scene_snapshots WHERE room_id = ? OR tenant_id = ? LIMIT 1",
            (target, target),
        ).fetchone()
        return (True, "现场快照已归档") if row else (False, "还没有现场快照")
    if kind == "DISPUTE_RESOLVE":
        row = connection.execute(
            "SELECT 1 FROM dispute_cases WHERE status = 'CLOSED' LIMIT 1"
        ).fetchone()
        return (True, "已有结案记录") if row else (False, "案卷尚未结案")
    if kind == "REPAIRS_CLEAR":
        row = connection.execute(
            "SELECT COUNT(*) AS count FROM repairs WHERE status != 'RESOLVED'"
        ).fetchone()
        if int(row["count"]) == 0:
            return True, "没有开放工单"
        return False, f"仍有 {row['count']} 张工单"
    if kind in {"LEDGER_BALANCED", "RENT_ALL_CURRENT"}:
        portfolio = portfolio_ledger(connection)
        if portfolio.outstanding_cents == 0:
            return True, "应收与实收已对齐"
        return False, f"仍有 ¥{portfolio.outstanding_cents / 100:,.2f} 未到账"
    return False, "未知任务"


def refresh_tasks(connection: sqlite3.Connection, session: sqlite3.Row) -> None:
    tasks = connection.execute(
        "SELECT * FROM daily_tasks WHERE session_id = ? AND day = ? ORDER BY code ASC",
        (session["id"], session["day"]),
    ).fetchall()
    for task in tasks:
        if task["status"] != "OPEN":
            continue
        done, progress = _task_done(connection, task)
        if done:
            connection.execute(
                "UPDATE daily_tasks SET status = 'DONE', progress = ?, completed_at = ? WHERE id = ?",
                (progress, utc_iso(), task["id"]),
            )
        else:
            connection.execute(
                "UPDATE daily_tasks SET progress = ? WHERE id = ?",
                (progress, task["id"]),
            )


def _session_model(row: sqlite3.Row) -> GameSession:
    return GameSession(
        id=row["id"],
        day=int(row["day"]),
        total_days=int(row["total_days"]),
        status=row["status"],
        started_at=row["started_at"],
        updated_at=row["updated_at"],
    )


def _task_model(row: sqlite3.Row) -> DailyTask:
    return DailyTask(
        id=row["id"],
        day=int(row["day"]),
        code=row["code"],
        kind=row["kind"],
        title=row["title"],
        description=row["description"],
        target_id=row["target_id"],
        status=row["status"],
        reward=int(row["reward"]),
        penalty=int(row["penalty"]),
        progress=row["progress"],
        completed_at=row["completed_at"],
        failed_at=row["failed_at"],
    )


def _settlement_from_row(row: sqlite3.Row) -> DaySettlement:
    summary = json.loads(row["summary_json"] or "{}")
    return DaySettlement(
        id=row["id"],
        day=int(row["day"]),
        score=int(row["score"]),
        grade=row["grade"],
        task_results=[TaskResult.model_validate(item) for item in summary.get("taskResults", [])],
        bonuses=list(summary.get("bonuses", [])),
        penalties=list(summary.get("penalties", [])),
        next_day=summary.get("nextDay"),
        completed=bool(summary.get("completed", False)),
        already_settled=True,
        cash_cents=summary.get("cashCents"),
        daily_cost_cents=summary.get("dailyCostCents"),
        failed=bool(summary.get("failed", False)),
        failure_reason=summary.get("failureReason"),
        decision_recap=[
            DecisionRecap.model_validate(item) for item in summary.get("decisionRecap", [])
        ],
        created_at=row["created_at"],
    )


def last_settlement(connection: sqlite3.Connection, session_id: str) -> DaySettlement | None:
    row = connection.execute(
        "SELECT * FROM daily_settlements WHERE session_id = ? ORDER BY day DESC LIMIT 1",
        (session_id,),
    ).fetchone()
    return _settlement_from_row(row) if row else None


def operations_state(connection: sqlite3.Connection) -> OperationsState:
    session = ensure_session(connection)
    ensure_tasks(connection, session)
    ensure_ledger_charges(connection)
    refresh_tasks(connection, session)
    tasks = connection.execute(
        "SELECT * FROM daily_tasks WHERE session_id = ? AND day = ? ORDER BY code ASC",
        (session["id"], session["day"]),
    ).fetchall()
    open_repairs = connection.execute(
        "SELECT * FROM repairs WHERE status != 'RESOLVED'"
    ).fetchall()
    now = datetime.now(timezone.utc)
    sla_states = [str(sla_meta(row, now)["slaState"]) for row in open_repairs]
    high_open = sum(1 for row in open_repairs if row["urgency"] == "HIGH")
    relations = connection.execute(
        "SELECT trust_score FROM tenants WHERE role = 'tenant'"
    ).fetchall()
    trusts = [int(row["trust_score"]) for row in relations]
    evidence_count = connection.execute("SELECT COUNT(*) AS count FROM dispute_evidence").fetchone()["count"]
    snapshot_count = connection.execute("SELECT COUNT(*) AS count FROM scene_snapshots").fetchone()["count"]
    case_count = connection.execute("SELECT COUNT(*) AS count FROM dispute_cases").fetchone()["count"]
    return OperationsState(
        session=_session_model(session),
        tasks=[_task_model(row) for row in tasks],
        ledger=portfolio_ledger(connection),
        sla=SlaSummary(
            open_count=len(open_repairs),
            breached_count=sum(1 for state in sla_states if state == "BREACHED"),
            due_soon_count=sum(1 for state in sla_states if state == "DUE_SOON"),
            high_open_count=high_open,
        ),
        relations=RelationSummary(
            average_trust=round(sum(trusts) / len(trusts), 1) if trusts else 0,
            low_trust_count=sum(1 for value in trusts if value < 40),
        ),
        evidence_count=int(evidence_count),
        snapshot_count=int(snapshot_count),
        case_count=int(case_count),
        last_settlement=last_settlement(connection, session["id"]),
    )


def settle_day(connection: sqlite3.Connection, day: int) -> DaySettlement:
    session = ensure_session(connection)
    if int(session["day"]) != day:
        raise ValueError(f"只能结算当前第 {session['day']} 天")
    existing = connection.execute(
        "SELECT * FROM daily_settlements WHERE session_id = ? AND day = ?",
        (session["id"], day),
    ).fetchone()
    if existing is not None:
        return _settlement_from_row(existing)

    ensure_tasks(connection, session)
    ensure_ledger_charges(connection)
    refresh_tasks(connection, session)
    tasks = connection.execute(
        "SELECT * FROM daily_tasks WHERE session_id = ? AND day = ? ORDER BY code ASC",
        (session["id"], day),
    ).fetchall()

    task_results: list[TaskResult] = []
    score = 0
    for task in tasks:
        done = task["status"] == "DONE"
        status = "DONE" if done else "FAILED"
        if not done:
            connection.execute(
                "UPDATE daily_tasks SET status = 'FAILED', failed_at = ? WHERE id = ?",
                (utc_iso(), task["id"]),
            )
        score += int(task["reward"]) if done else -int(task["penalty"])
        task_results.append(
            TaskResult(
                task_id=task["id"],
                code=task["code"],
                title=task["title"],
                status=status,  # type: ignore[arg-type]
                reward=int(task["reward"]),
                penalty=int(task["penalty"]),
                progress=task["progress"],
            )
        )

    portfolio = portfolio_ledger(connection)
    decision_result = settle_decision_day(connection, session)
    sla_rows = connection.execute("SELECT * FROM repairs WHERE status != 'RESOLVED'").fetchall()
    sla_states = [str(sla_meta(row)["slaState"]) for row in sla_rows]
    bonuses: list[str] = []
    penalties: list[str] = []
    if portfolio.outstanding_cents == 0 and portfolio.charged_cents > 0:
        score += 10
        bonuses.append("本月账单全部落账 +10")
    if not any(state == "BREACHED" for state in sla_states):
        score += 10
        bonuses.append("没有超时工单 +10")
    else:
        score -= 10
        penalties.append("存在 SLA 超时工单 -10")
    snapshot_count = connection.execute("SELECT COUNT(*) AS count FROM scene_snapshots").fetchone()["count"]
    if int(snapshot_count) > 0:
        score += 5
        bonuses.append("现场快照已归档 +5")
    if bool(decision_result["failed"]):
        score -= 20
        penalties.append(f"{decision_result['failure_reason']} -20")
    score = max(0, min(100, score))
    failed = bool(decision_result["failed"])
    grade = "F" if failed else "S" if score >= 90 else "A" if score >= 75 else "B" if score >= 60 else "C"

    next_day: int | None = day + 1 if day < int(session["total_days"]) else None
    if failed:
        next_day = None
    completed = failed or next_day is None
    settlement_id = f"settle-{session['id']}-{day}"
    summary = {
        "taskResults": [item.model_dump(mode="json", by_alias=True) for item in task_results],
        "bonuses": bonuses,
        "penalties": penalties,
        "nextDay": next_day,
        "completed": completed,
        "cashCents": decision_result["cash_cents"],
        "dailyCostCents": decision_result["daily_cost_cents"],
        "failed": failed,
        "failureReason": decision_result["failure_reason"],
        "decisionRecap": [
            item.model_dump(mode="json", by_alias=True)
            for item in decision_result["decision_recap"]  # type: ignore[union-attr]
        ],
    }
    created_at = utc_iso()
    connection.execute(
        """
        INSERT INTO daily_settlements (id, session_id, day, score, grade, summary_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (settlement_id, session["id"], day, score, grade, json.dumps(summary, ensure_ascii=False), created_at),
    )

    # Consequences: individual failures move the tenant's relationship state.
    for task in tasks:
        if task["status"] == "DONE":
            continue
        target = str(task["target_id"] or "")
        if task["kind"] in {"RENT_COLLECT", "LEDGER_BALANCED", "RENT_ALL_CURRENT"}:
            for tenant in _tenant_rows(connection):
                if tenant["rent_status"] != "PAID":
                    apply_relation_delta(connection, tenant["id"], trust=-4, anxiety=8, satisfaction=-4)
        elif target.startswith("tenant-"):
            apply_relation_delta(connection, target, trust=-5, anxiety=8, satisfaction=-4)
        elif target.startswith("repair-"):
            repair = connection.execute("SELECT tenant_id FROM repairs WHERE id = ?", (target,)).fetchone()
            if repair is not None:
                apply_relation_delta(connection, repair["tenant_id"], trust=-6, anxiety=9, satisfaction=-4)
        elif target.startswith("thread-"):
            thread = connection.execute("SELECT tenant_id FROM threads WHERE id = ?", (target,)).fetchone()
            if thread is not None:
                apply_relation_delta(connection, thread["tenant_id"], trust=-2, anxiety=3)

    if grade in {"S", "A"}:
        for tenant in _tenant_rows(connection):
            apply_relation_delta(connection, tenant["id"], trust=2, anxiety=-2, satisfaction=2)
    elif grade == "C":
        for tenant in _tenant_rows(connection):
            apply_relation_delta(connection, tenant["id"], trust=-2, anxiety=2, satisfaction=-2)

    if completed:
        connection.execute(
            "UPDATE game_sessions SET status = 'COMPLETED', updated_at = ? WHERE id = ?",
            (created_at, session["id"]),
        )
    else:
        connection.execute(
            "UPDATE game_sessions SET day = ?, status = 'ACTIVE', updated_at = ? WHERE id = ?",
            (next_day, created_at, session["id"]),
        )
        next_session = connection.execute(
            "SELECT * FROM game_sessions WHERE id = ?", (session["id"],)
        ).fetchone()
        assert next_session is not None
        ensure_tasks(connection, next_session)

    return DaySettlement(
        id=settlement_id,
        day=day,
        score=score,
        grade=grade,  # type: ignore[arg-type]
        task_results=task_results,
        bonuses=bonuses,
        penalties=penalties,
        next_day=next_day,
        completed=completed,
        already_settled=False,
        cash_cents=int(decision_result["cash_cents"]),  # type: ignore[arg-type]
        daily_cost_cents=int(decision_result["daily_cost_cents"]),  # type: ignore[arg-type]
        failed=failed,
        failure_reason=decision_result["failure_reason"],  # type: ignore[arg-type]
        decision_recap=decision_result["decision_recap"],  # type: ignore[arg-type]
        created_at=created_at,
    )


def scene_snapshot_list(
    connection: sqlite3.Connection,
    *,
    room_id: str | None = None,
    tenant_id: str | None = None,
    repair_id: str | None = None,
    case_id: str | None = None,
    limit: int = 50,
) -> list[sqlite3.Row]:
    clauses: list[str] = []
    params: list[object] = []
    for column, value in (
        ("room_id", room_id),
        ("tenant_id", tenant_id),
        ("repair_id", repair_id),
        ("case_id", case_id),
    ):
        if value:
            clauses.append(f"{column} = ?")
            params.append(value)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(max(1, min(100, limit)))
    return connection.execute(
        f"SELECT * FROM scene_snapshots {where} ORDER BY created_at DESC, rowid DESC LIMIT ?",
        tuple(params),
    ).fetchall()
