from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator

SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS layouts (
    layout_id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listing_profiles (
    layout_id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    monthly_rent_cents INTEGER NOT NULL DEFAULT 0,
    deposit_months INTEGER NOT NULL DEFAULT 0,
    utility_water_rate INTEGER NOT NULL DEFAULT 0,
    utility_electric_rate INTEGER NOT NULL DEFAULT 0,
    utility_gas_rate INTEGER NOT NULL DEFAULT 0,
    orientation TEXT NOT NULL DEFAULT '',
    floor TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    cover_snapshot_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    room_id TEXT NOT NULL,
    room_label TEXT NOT NULL,
    monthly_rent_cents INTEGER NOT NULL DEFAULT 0,
    rent_status TEXT NOT NULL,
    rent_due_date TEXT,
    paid_at TEXT,
    lease_start TEXT,
    lease_end TEXT,
    avatar_tone TEXT NOT NULL,
    trust_score INTEGER NOT NULL DEFAULT 50,
    anxiety_score INTEGER NOT NULL DEFAULT 30,
    satisfaction_score INTEGER NOT NULL DEFAULT 50,
    mood TEXT NOT NULL DEFAULT 'calm'
);

CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    sender TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    display_content TEXT,
    flags_json TEXT NOT NULL DEFAULT '[]',
    moderation_json TEXT NOT NULL DEFAULT 'null',
    evidence_id TEXT,
    meta_json TEXT NOT NULL DEFAULT '{}',
    client_request_id TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS repairs (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    room_id TEXT NOT NULL,
    title TEXT NOT NULL,
    fault_type TEXT NOT NULL,
    urgency TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL,
    assignee TEXT,
    sla_hours INTEGER,
    sla_due_at TEXT,
    estimated_cost_cents INTEGER,
    actual_cost_cents INTEGER,
    resolution_note TEXT,
    client_request_id TEXT,
    message_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    resolved_at TEXT,
    history_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS dispute_evidence (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    tenant_id TEXT,
    repair_id TEXT,
    message_id TEXT,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL,
    action TEXT NOT NULL,
    risk_score REAL NOT NULL DEFAULT 0,
    threshold REAL NOT NULL DEFAULT 0,
    subject_roles_json TEXT NOT NULL DEFAULT '[]',
    rule_hits_json TEXT NOT NULL DEFAULT '[]',
    original_content TEXT NOT NULL,
    display_content TEXT NOT NULL,
    context_before_json TEXT NOT NULL DEFAULT '[]',
    context_after_json TEXT NOT NULL DEFAULT '[]',
    note TEXT,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    client_request_id TEXT,
    previous_hash TEXT NOT NULL,
    head_hash TEXT NOT NULL,
    chain_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS game_sessions (
    id TEXT PRIMARY KEY,
    day INTEGER NOT NULL,
    total_days INTEGER NOT NULL DEFAULT 3,
    scenario_id TEXT NOT NULL DEFAULT 'default',
    seed TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_tasks (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    code TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    target_id TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN',
    reward INTEGER NOT NULL DEFAULT 0,
    penalty INTEGER NOT NULL DEFAULT 0,
    progress TEXT NOT NULL DEFAULT '',
    completed_at TEXT,
    failed_at TEXT,
    UNIQUE(session_id, day, code)
);

CREATE TABLE IF NOT EXISTS daily_settlements (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    score INTEGER NOT NULL,
    grade TEXT NOT NULL,
    summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(session_id, day)
);

CREATE TABLE IF NOT EXISTS ledger_entries (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    thread_id TEXT,
    period TEXT NOT NULL,
    entry_type TEXT NOT NULL,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    occurred_at TEXT NOT NULL,
    note TEXT,
    message_id TEXT
);

CREATE TABLE IF NOT EXISTS scene_snapshots (
    id TEXT PRIMARY KEY,
    layout_id TEXT NOT NULL,
    room_id TEXT,
    tenant_id TEXT,
    repair_id TEXT,
    case_id TEXT,
    camera_preset TEXT NOT NULL,
    floor_level TEXT NOT NULL,
    time_of_day REAL NOT NULL,
    azimuth REAL NOT NULL,
    elevation REAL NOT NULL,
    image_data_url TEXT NOT NULL,
    image_digest TEXT NOT NULL,
    caption TEXT,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dispute_cases (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    repair_id TEXT,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    decision TEXT,
    resolution_note TEXT,
    compensation_cents INTEGER NOT NULL DEFAULT 0,
    evidence_ids_json TEXT NOT NULL DEFAULT '[]',
    snapshot_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    closed_at TEXT
);

CREATE TABLE IF NOT EXISTS dispute_case_events (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES dispute_cases(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    note TEXT,
    actor TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tour_bookings (
    id TEXT PRIMARY KEY,
    layout_id TEXT NOT NULL,
    layout_name TEXT NOT NULL,
    slot TEXT NOT NULL,
    name TEXT NOT NULL,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tour_slot ON tour_bookings(layout_id, slot, status);
CREATE INDEX IF NOT EXISTS idx_tour_created ON tour_bookings(created_at);

CREATE TABLE IF NOT EXISTS decision_economy (
    session_id TEXT PRIMARY KEY REFERENCES game_sessions(id) ON DELETE CASCADE,
    layout_id TEXT NOT NULL,
    cash_cents INTEGER NOT NULL DEFAULT 0,
    starting_cash_cents INTEGER NOT NULL DEFAULT 0,
    daily_cost_cents INTEGER NOT NULL DEFAULT 0,
    accepted_tenant_id TEXT,
    accepted_rent_cents INTEGER,
    failure_reason TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rental_applicants (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
    layout_id TEXT NOT NULL,
    name TEXT NOT NULL,
    occupation TEXT NOT NULL,
    monthly_income_cents INTEGER NOT NULL,
    budget_cents INTEGER NOT NULL,
    quiet_need TEXT NOT NULL,
    pets_need TEXT NOT NULL,
    fit_score INTEGER NOT NULL,
    will_accept INTEGER NOT NULL DEFAULT 0,
    agreed_rent_cents INTEGER NOT NULL,
    avatar_tone TEXT NOT NULL,
    risk_note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'OPEN',
    created_at TEXT NOT NULL,
    decided_at TEXT
);

CREATE TABLE IF NOT EXISTS decision_events (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    tenant_id TEXT,
    option_a_label TEXT NOT NULL,
    option_a_cash_delta INTEGER NOT NULL,
    option_a_trust_delta INTEGER NOT NULL,
    option_a_note TEXT NOT NULL,
    option_b_label TEXT NOT NULL,
    option_b_cash_delta INTEGER NOT NULL,
    option_b_trust_delta INTEGER NOT NULL,
    option_b_note TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    chosen_option TEXT,
    chosen_label TEXT,
    chosen_cash_delta INTEGER,
    chosen_trust_delta INTEGER,
    resolved_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_applicants_session ON rental_applicants(session_id, status);
CREATE INDEX IF NOT EXISTS idx_decision_events_session ON decision_events(session_id, day);

CREATE INDEX IF NOT EXISTS idx_messages_thread_created ON messages(thread_id, created_at);
CREATE INDEX IF NOT EXISTS idx_threads_tenant ON threads(tenant_id);
CREATE INDEX IF NOT EXISTS idx_repairs_thread ON repairs(thread_id);
CREATE INDEX IF NOT EXISTS idx_repairs_tenant ON repairs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_evidence_thread_created ON dispute_evidence(thread_id, created_at);
CREATE INDEX IF NOT EXISTS idx_evidence_repair ON dispute_evidence(repair_id);
CREATE INDEX IF NOT EXISTS idx_tasks_session_day ON daily_tasks(session_id, day);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_payment_once
    ON ledger_entries(tenant_id, period, entry_type)
    WHERE entry_type IN ('CHARGE', 'PAYMENT');
CREATE INDEX IF NOT EXISTS idx_snapshots_room ON scene_snapshots(room_id, created_at);
CREATE INDEX IF NOT EXISTS idx_snapshots_thread_tenant ON scene_snapshots(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cases_thread ON dispute_cases(thread_id, created_at);

CREATE TABLE IF NOT EXISTS lab_probe_runs (
    id TEXT PRIMARY KEY,
    probe_id TEXT NOT NULL,
    session_id TEXT,
    scenario_id TEXT NOT NULL DEFAULT 'default',
    seed TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    started_at TEXT NOT NULL,
    ended_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    metrics_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS lab_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES lab_probe_runs(id) ON DELETE CASCADE,
    probe_id TEXT NOT NULL,
    session_id TEXT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    duration_ms INTEGER,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lab_events_run ON lab_events(run_id, created_at);
CREATE INDEX IF NOT EXISTS idx_lab_runs_probe ON lab_probe_runs(probe_id, started_at);
"""


def _table_columns(connection: sqlite3.Connection, table: str) -> set[str]:
    return {row["name"] for row in connection.execute(f"PRAGMA table_info({table})").fetchall()}


def _ensure_column(connection: sqlite3.Connection, table: str, name: str, ddl: str) -> None:
    if name in _table_columns(connection, table):
        return
    connection.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")


def migrate_db(connection: sqlite3.Connection) -> None:
    """轻量迁移：兼容上一阶段已存在的 landlord.db，不丢数据。"""
    _ensure_column(connection, "messages", "display_content", "TEXT")
    _ensure_column(connection, "messages", "moderation_json", "TEXT NOT NULL DEFAULT 'null'")
    _ensure_column(connection, "messages", "evidence_id", "TEXT")
    _ensure_column(connection, "tenants", "trust_score", "INTEGER NOT NULL DEFAULT 50")
    _ensure_column(connection, "tenants", "anxiety_score", "INTEGER NOT NULL DEFAULT 30")
    _ensure_column(connection, "tenants", "satisfaction_score", "INTEGER NOT NULL DEFAULT 50")
    _ensure_column(connection, "tenants", "mood", "TEXT NOT NULL DEFAULT 'calm'")
    _ensure_column(connection, "repairs", "assignee", "TEXT")
    _ensure_column(connection, "repairs", "sla_hours", "INTEGER")
    _ensure_column(connection, "repairs", "sla_due_at", "TEXT")
    _ensure_column(connection, "repairs", "estimated_cost_cents", "INTEGER")
    _ensure_column(connection, "repairs", "actual_cost_cents", "INTEGER")
    _ensure_column(connection, "repairs", "resolution_note", "TEXT")
    _ensure_column(connection, "messages", "client_request_id", "TEXT")
    _ensure_column(connection, "repairs", "client_request_id", "TEXT")
    _ensure_column(connection, "repairs", "message_id", "TEXT")
    _ensure_column(connection, "dispute_evidence", "client_request_id", "TEXT")
    _ensure_column(connection, "game_sessions", "scenario_id", "TEXT NOT NULL DEFAULT 'default'")
    _ensure_column(connection, "game_sessions", "seed", "TEXT NOT NULL DEFAULT ''")
    connection.execute(
        "UPDATE messages SET display_content = content WHERE display_content IS NULL OR display_content = ''"
    )
    connection.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client_request
            ON messages(thread_id, client_request_id)
         WHERE client_request_id IS NOT NULL
        """
    )
    connection.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_repairs_client_request
            ON repairs(thread_id, client_request_id)
         WHERE client_request_id IS NOT NULL
        """
    )
    connection.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_evidence_client_request
            ON dispute_evidence(thread_id, client_request_id)
         WHERE client_request_id IS NOT NULL
        """
    )
    # 同一线程只能有一条证据指向同一个前驱。并发写若都读到同一 head，
    # 第二条 INSERT 会撞唯一约束，而不是静默分叉出两条“合法”链。
    try:
        connection.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS idx_evidence_thread_previous
                ON dispute_evidence(thread_id, previous_hash)
            """
        )
    except sqlite3.IntegrityError:
        # 旧演示库若已经分叉，不在启动时删证据；保留数据并让 verify_chain 报失败。
        pass
    connection.commit()


def utc_iso(moment: datetime | None = None) -> str:
    value = moment or datetime.now(timezone.utc)
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def connect(db_path: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(db_path, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


@contextmanager
def open_db(db_path: Path) -> Iterator[sqlite3.Connection]:
    connection = connect(db_path)
    try:
        yield connection
    finally:
        connection.close()


@contextmanager
def immediate_transaction(connection: sqlite3.Connection) -> Iterator[None]:
    """串行化写事务，避免证据链/幂等键在“先读后写”窗口分叉。

    调用方若已经处于事务中（例如业务路由先写了消息），直接复用当前事务；
    否则显式 `BEGIN IMMEDIATE`，在 SQLite 层先拿到写锁再读取链头。
    """
    if connection.in_transaction:
        yield
        return
    connection.execute("BEGIN IMMEDIATE")
    try:
        yield
    except BaseException:
        connection.rollback()
        raise
    else:
        connection.commit()


def init_db(db_path: Path) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with open_db(db_path) as connection:
        connection.executescript(SCHEMA)
        migrate_db(connection)
        connection.commit()


def _seed_layout(connection: sqlite3.Connection, starter_path: Path | None) -> None:
    bundled = Path(__file__).resolve().parent / "data" / "floorplan.starter.json"
    path = starter_path if starter_path is not None and starter_path.is_file() else bundled
    if not path.exists():
        raise FileNotFoundError("缺少示例户型 floorplan.starter.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    now = utc_iso()
    data["version"] = 1
    data["updatedAt"] = now
    connection.execute(
        "INSERT OR IGNORE INTO layouts (layout_id, version, data_json, updated_at) VALUES (?, ?, ?, ?)",
        (data["id"], 1, json.dumps(data, ensure_ascii=False), now),
    )


def _seed_tenants_and_gameplay(connection: sqlite3.Connection) -> None:
    count = connection.execute("SELECT COUNT(*) AS count FROM tenants").fetchone()["count"]
    if count:
        return

    now = datetime.now(timezone.utc)
    today = date.today()

    def at(*, days: int = 0, hours: int = 0, minutes: int = 0) -> str:
        return utc_iso(now + timedelta(days=days, hours=hours, minutes=minutes))

    due_date = (today - timedelta(days=1)).isoformat()
    lease_start = f"{today.year}-01-01"
    lease_end = f"{today.year}-12-31"

    tenants = [
        (
            "tenant-lu",
            "陆嘉宁",
            "tenant",
            "room-a101",
            "A-101",
            320_000,
            "PAID",
            due_date,
            at(days=-3),
            lease_start,
            lease_end,
            "#C7D8CE",
        ),
        (
            "tenant-chen",
            "陈志远",
            "tenant",
            "room-a102",
            "A-102",
            360_000,
            "OVERDUE",
            due_date,
            None,
            lease_start,
            lease_end,
            "#E8D2B8",
        ),
        (
            "tenant-su",
            "苏晴",
            "tenant",
            "room-b201",
            "B-201",
            340_000,
            "PAID",
            due_date,
            at(days=-2),
            lease_start,
            lease_end,
            "#CADDE3",
        ),
        (
            "tenant-zhou",
            "周予安",
            "prospect",
            "room-b202",
            "B-202",
            350_000,
            "NONE",
            None,
            None,
            None,
            None,
            "#E4D7C4",
        ),
    ]
    connection.executemany(
        """
        INSERT INTO tenants (
            id, name, role, room_id, room_label, monthly_rent_cents, rent_status,
            rent_due_date, paid_at, lease_start, lease_end, avatar_tone
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        tenants,
    )

    thread_rows = [
        ("thread-lu", "tenant-lu", "周末与楼道清洁", "daily", at(days=-4), at(hours=-2, minutes=45)),
        ("thread-chen", "tenant-chen", f"{today.month} 月房租", "rent", at(days=-1), at(hours=-20)),
        ("thread-su", "tenant-su", "B-201 卫生间报修", "repair", at(hours=-5), at(hours=-4)),
        ("thread-zhou", "tenant-zhou", "周六看房预约", "viewing", at(days=-2), at(days=-1, hours=-6)),
    ]
    connection.executemany(
        "INSERT INTO threads (id, tenant_id, title, type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        thread_rows,
    )

    messages = [
        (
            "msg-lu-1",
            "thread-lu",
            "tenant",
            "text",
            "房东您好，周末楼道消杀的时间定了吗？我周六下午都在家。",
            "[]",
            json.dumps({"source": "seed"}, ensure_ascii=False),
            at(hours=-3),
        ),
        (
            "msg-lu-2",
            "thread-lu",
            "landlord",
            "text",
            "定在周六 14:00，师傅会在群里提前通知，麻烦你把门口鞋架稍微收一下。",
            "[]",
            json.dumps({"source": "seed"}, ensure_ascii=False),
            at(hours=-2, minutes=53),
        ),
        (
            "msg-lu-3",
            "thread-lu",
            "tenant",
            "text",
            "收到，谢谢房东～",
            "[]",
            json.dumps({"source": "seed"}, ensure_ascii=False),
            at(hours=-2, minutes=45),
        ),
        (
            "msg-chen-1",
            "thread-chen",
            "system",
            "rent_notice",
            f"{today.month} 月租金账单已生成：¥3,600.00，到期日 {due_date}。",
            "[]",
            json.dumps({"source": "seed", "amountCents": 360000}, ensure_ascii=False),
            at(days=-1, hours=-3),
        ),
        (
            "msg-chen-2",
            "thread-chen",
            "tenant",
            "text",
            "哥，这个月工资晚两天到，8 号前一定补上，可以吗？",
            "[]",
            json.dumps({"source": "seed", "intent": "delay_rent"}, ensure_ascii=False),
            at(hours=-20),
        ),
        (
            "msg-su-1",
            "thread-su",
            "tenant",
            "text",
            "卫生间上水管接口一直渗水，地垫都湿了，能今天安排师傅看看吗？",
            "[]",
            json.dumps({"source": "seed", "roomId": "room-b201"}, ensure_ascii=False),
            at(hours=-5),
        ),
        (
            "msg-su-2",
            "thread-su",
            "system",
            "repair_update",
            "租客提交报修工单 · 卫生间上水管渗水 · 高优先级",
            "[]",
            json.dumps({"source": "seed", "repairId": "repair-su-pipe"}, ensure_ascii=False),
            at(hours=-4),
        ),
        (
            "msg-zhou-1",
            "thread-zhou",
            "tenant",
            "viewing",
            "你好，我看到 B-202 在出租，周六上午方便看房吗？",
            "[]",
            json.dumps({"source": "seed", "intent": "viewing"}, ensure_ascii=False),
            at(days=-1, hours=-6),
        ),
    ]
    connection.executemany(
        """
        INSERT INTO messages (id, thread_id, sender, kind, content, flags_json, meta_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        messages,
    )

    repair_rows = [
        (
            "repair-su-pipe",
            "thread-su",
            "tenant-su",
            "room-b201",
            "卫生间上水管渗水",
            "plumbing",
            "HIGH",
            "洗手台下方上水管接口持续渗水，地面已有积水，希望今天处理。",
            "PENDING",
            at(hours=-5),
            at(hours=-5),
            None,
            json.dumps([{"type": "created", "at": at(hours=-5), "note": "租客提交"}], ensure_ascii=False),
        ),
        (
            "repair-chen-lock",
            "thread-chen",
            "tenant-chen",
            "room-a102",
            "门锁转动发涩",
            "door_lock",
            "MEDIUM",
            "卧室门锁偶尔卡住，还能使用，希望本周内上门保养。",
            "PENDING",
            at(days=-2),
            at(days=-1),
            None,
            json.dumps(
                [
                    {"type": "created", "at": at(days=-2), "note": "租客提交"},
                    {"type": "accepted", "at": at(days=-1), "note": "已联系维修师傅"},
                ],
                ensure_ascii=False,
            ),
        ),
        (
            "repair-lu-ac",
            "thread-lu",
            "tenant-lu",
            "room-a101",
            "空调异响",
            "aircon",
            "LOW",
            "空调开启时有轻微共振声，已约师傅检查。",
            "RESOLVED",
            at(days=-9),
            at(days=-6),
            at(days=-6),
            json.dumps(
                [
                    {"type": "created", "at": at(days=-9), "note": "租客提交"},
                    {"type": "accepted", "at": at(days=-8), "note": "已受理"},
                    {"type": "resolved", "at": at(days=-6), "note": "紧固风扇支架，测试正常"},
                ],
                ensure_ascii=False,
            ),
        ),
    ]
    connection.executemany(
        """
        INSERT INTO repairs (
            id, thread_id, tenant_id, room_id, title, fault_type, urgency, description,
            status, created_at, updated_at, resolved_at, history_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        repair_rows,
    )


def seed_demo(db_path: Path, starter_path: Path | None = None) -> None:
    with open_db(db_path) as connection:
        with connection:
            _seed_layout(connection, starter_path)
            _seed_tenants_and_gameplay(connection)
