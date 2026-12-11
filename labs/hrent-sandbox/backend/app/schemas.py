from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )


# ---------------------------------------------------------------------------
# Floorplan
# ---------------------------------------------------------------------------


class Point(ApiModel):
    x: float = Field(allow_inf_nan=False)
    y: float = Field(allow_inf_nan=False)


RoomFunction = Literal[
    "living",
    "bedroom",
    "kitchen",
    "toilet",
    "bathroom",
    "corridor",
    "balcony",
    "study",
    "other",
]


class Room(ApiModel):
    id: str
    name: str = Field(min_length=1, max_length=40)
    x: float = Field(allow_inf_nan=False)
    y: float = Field(allow_inf_nan=False)
    width: float = Field(gt=0, allow_inf_nan=False)
    height: float = Field(gt=0, allow_inf_nan=False)
    color: str = "#E8D9BF"
    wall_ids: list[str] = Field(default_factory=list)
    function_type: RoomFunction | None = None


FurnitureType = Literal[
    "bed",
    "sofa",
    "tv",
    "nightstand",
    "table",
    "stove",
    "sink",
    "toilet",
    "shower",
    "fridge",
    "wardrobe",
    "washing_machine",
    "desk",
    "chair",
    "lamp",
]


class Furniture(ApiModel):
    id: str
    type: FurnitureType
    name: str = Field(min_length=1, max_length=40)
    x: float = Field(allow_inf_nan=False)
    y: float = Field(allow_inf_nan=False)
    width: float = Field(gt=0, allow_inf_nan=False)
    height: float = Field(gt=0, allow_inf_nan=False)
    rotation: float = Field(default=0, ge=0, lt=360, allow_inf_nan=False)
    room_id: str | None = None
    wall_id: str | None = None
    color: str = "#B7A58C"


class Wall(ApiModel):
    id: str
    start: Point
    end: Point
    thickness: float = Field(default=16, gt=0, allow_inf_nan=False)
    room_id: str | None = None


class Door(ApiModel):
    id: str
    type: Literal["door"] = "door"
    wall_id: str
    offset: float = Field(allow_inf_nan=False)
    width: float = Field(default=90, gt=0, allow_inf_nan=False)
    swing: Literal["left", "right"] = "left"


class WindowOpening(ApiModel):
    id: str
    type: Literal["window"] = "window"
    wall_id: str
    offset: float = Field(allow_inf_nan=False)
    width: float = Field(default=120, gt=0, allow_inf_nan=False)
    sill_height: float = Field(default=90, allow_inf_nan=False)


class FloorComment(ApiModel):
    id: str
    position: Point
    text: str = Field(default="现场备注", max_length=120)
    color: str = "#F3DE9C"


class CanvasConfig(ApiModel):
    width: float = Field(gt=0, allow_inf_nan=False)
    height: float = Field(gt=0, allow_inf_nan=False)
    snap: float = Field(gt=0, allow_inf_nan=False)


UtilityPointKind = Literal["water_in", "water_out", "electric", "gas"]
UtilityRouteKind = Literal["water", "drain", "electric", "gas"]
UtilityStatus = Literal["OK", "LEAK", "BROKEN"]


class UtilityPoint(ApiModel):
    id: str
    kind: UtilityPointKind
    room_id: str
    x: float = Field(allow_inf_nan=False)
    y: float = Field(allow_inf_nan=False)
    rotation: float = Field(default=0, ge=0, lt=360, allow_inf_nan=False)
    label: str = Field(default="", max_length=40)


class UtilityRoute(ApiModel):
    id: str
    kind: UtilityRouteKind
    from_point_id: str
    to_point_id: str
    path: list[Point] = Field(min_length=2)
    status: UtilityStatus = "OK"


class UtilityNetwork(ApiModel):
    points: list[UtilityPoint] = Field(default_factory=list)
    routes: list[UtilityRoute] = Field(default_factory=list)


SmartNodeType = Literal["sensor", "logic", "actuator"]
SmartNodeSubtype = Literal[
    "door_magnet",
    "water_leak",
    "motion",
    "AND",
    "OR",
    "NOT",
    "TIMER",
    "light",
    "lock",
    "ac",
    "alarm",
]


class SmartNode(ApiModel):
    id: str
    type: SmartNodeType
    subtype: SmartNodeSubtype
    room_id: str
    x: float = Field(allow_inf_nan=False)
    y: float = Field(allow_inf_nan=False)
    config: dict[str, Any] = Field(default_factory=dict)


class SmartEdge(ApiModel):
    id: str
    from_node_id: str
    to_node_id: str


class SmartLogic(ApiModel):
    nodes: list[SmartNode] = Field(default_factory=list)
    edges: list[SmartEdge] = Field(default_factory=list)


class Floorplan(ApiModel):
    schema_version: int = 5
    id: str
    name: str = Field(min_length=1, max_length=80)
    version: int = 0
    canvas: CanvasConfig
    rooms: list[Room] = Field(default_factory=list)
    walls: list[Wall] = Field(default_factory=list)
    doors: list[Door] = Field(default_factory=list)
    windows: list[WindowOpening] = Field(default_factory=list)
    furniture: list[Furniture] = Field(default_factory=list)
    comments: list[FloorComment] = Field(default_factory=list)
    utility: UtilityNetwork = Field(default_factory=UtilityNetwork)
    smart: SmartLogic = Field(default_factory=SmartLogic)
    updated_at: str

    @field_validator("schema_version")
    @classmethod
    def validate_schema_version(cls, value: int) -> int:
        if value != 5:
            raise ValueError("仅支持 schemaVersion = 5 的户型数据")
        return value


class LayoutSaveRequest(ApiModel):
    version: int = Field(ge=0)
    data: Floorplan


class LayoutResponse(ApiModel):
    layout_id: str
    version: int
    data: Floorplan
    updated_at: str


# ---------------------------------------------------------------------------
# Gameplay
# ---------------------------------------------------------------------------

TenantRole = Literal["tenant", "prospect"]
RentStatus = Literal["PAID", "DUE", "OVERDUE", "NONE"]
ThreadType = Literal["rent", "repair", "daily", "viewing"]
MessageSender = Literal["tenant", "landlord", "system"]
MessageKind = Literal["text", "rent_notice", "rent_paid", "repair_update", "system", "viewing"]
RepairStatus = Literal["PENDING", "IN_PROGRESS", "RESOLVED"]
RepairUrgency = Literal["LOW", "MEDIUM", "HIGH"]
RepairFaultType = Literal["plumbing", "electricity", "aircon", "door_lock", "other"]


TenantMood = Literal["calm", "pleased", "anxious", "upset"]


class Tenant(ApiModel):
    id: str
    name: str
    role: TenantRole
    room_id: str
    room_label: str
    monthly_rent_cents: int
    rent_status: RentStatus
    rent_due_date: str | None = None
    paid_at: str | None = None
    lease_start: str | None = None
    lease_end: str | None = None
    avatar_tone: str
    trust_score: int = Field(default=50, ge=0, le=100)
    anxiety_score: int = Field(default=30, ge=0, le=100)
    satisfaction_score: int = Field(default=50, ge=0, le=100)
    mood: TenantMood = "calm"


class TenantSummary(Tenant):
    thread_count: int
    open_repair_count: int
    last_message_at: str | None = None
    last_message_preview: str | None = None


class ModerationFlag(ApiModel):
    rule: str
    label: str
    severity: Literal["low", "medium", "high"]
    message: str
    start: int
    end: int
    excerpt: str


ModerationAction = Literal["FLAG", "TRUNCATE", "BLOCK", "RETAIN"]


class ModerationRuleHit(ModerationFlag):
    action: Literal["FLAG", "TRUNCATE", "BLOCK"]
    guidance: str


class ModerationDecision(ApiModel):
    action: ModerationAction
    score: float
    threshold: float
    block_threshold: float
    rule_hits: list[ModerationRuleHit] = Field(default_factory=list)
    display_content: str
    evidence_id: str | None = None
    reasons: list[str] = Field(default_factory=list)


class Message(ApiModel):
    id: str
    thread_id: str
    sender: MessageSender
    kind: MessageKind
    content: str
    flags: list[ModerationFlag] = Field(default_factory=list)
    moderation: ModerationDecision | None = None
    evidence_id: str | None = None
    meta: dict[str, Any] = Field(default_factory=dict)
    created_at: str


class Thread(ApiModel):
    id: str
    tenant_id: str
    title: str
    type: ThreadType
    created_at: str
    updated_at: str
    messages: list[Message] = Field(default_factory=list)


class RepairEvent(ApiModel):
    type: Literal["created", "accepted", "resolved", "note"]
    at: str
    note: str | None = None


class RepairTicket(ApiModel):
    id: str
    thread_id: str
    tenant_id: str
    room_id: str
    title: str
    fault_type: RepairFaultType
    urgency: RepairUrgency
    description: str
    status: RepairStatus
    assignee: str | None = None
    sla_hours: int = 24
    sla_due_at: str
    sla_state: Literal["ON_TRACK", "DUE_SOON", "BREACHED", "MET"]
    estimated_cost_cents: int | None = None
    actual_cost_cents: int | None = None
    resolution_note: str | None = None
    created_at: str
    updated_at: str
    resolved_at: str | None = None
    history: list[RepairEvent] = Field(default_factory=list)


EvidenceTrigger = Literal["MODERATION", "DISPUTE", "REPAIR_CONFLICT", "RENT_CONFLICT", "MANUAL"]
EvidenceStatus = Literal["OPEN", "SEALED"]


class EvidenceContextMessage(ApiModel):
    id: str
    sender: MessageSender
    kind: MessageKind
    content: str
    flags: list[ModerationFlag] = Field(default_factory=list)
    created_at: str


class EvidenceChainLink(ApiModel):
    index: int
    event: str
    at: str
    actor: str
    payload_digest: str
    previous_hash: str
    hash: str


class DisputeEvidence(ApiModel):
    id: str
    thread_id: str
    tenant_id: str | None = None
    repair_id: str | None = None
    message_id: str | None = None
    trigger: EvidenceTrigger
    status: EvidenceStatus
    action: ModerationAction
    risk_score: float
    threshold: float
    subject_roles: list[str] = Field(default_factory=list)
    rule_hits: list[ModerationRuleHit] = Field(default_factory=list)
    original_content: str
    display_content: str
    context_before: list[EvidenceContextMessage] = Field(default_factory=list)
    context_after: list[EvidenceContextMessage] = Field(default_factory=list)
    note: str | None = None
    created_at: str
    created_by: str
    previous_hash: str
    head_hash: str
    chain: list[EvidenceChainLink] = Field(default_factory=list)
    context_before_count: int = 0
    context_after_count: int = 0
    chain_length: int = 0
    redacted: bool = False


class EvidenceListResponse(ApiModel):
    items: list[DisputeEvidence]
    count: int


class EvidenceCreateInput(ApiModel):
    trigger: Literal["DISPUTE", "REPAIR_CONFLICT", "RENT_CONFLICT", "MANUAL"]
    repair_id: str | None = None
    note: str | None = Field(default=None, max_length=500)


class TenantThreadsResponse(ApiModel):
    tenant: Tenant
    threads: list[Thread]
    repairs: list[RepairTicket]


class RepairTransition(ApiModel):
    ticket_id: str
    status: Literal["IN_PROGRESS", "RESOLVED"]
    assignee: str | None = Field(default=None, max_length=40)
    estimated_cost_cents: int | None = Field(default=None, ge=0)
    actual_cost_cents: int | None = Field(default=None, ge=0)
    resolution_note: str | None = Field(default=None, max_length=300)


class RentAction(ApiModel):
    action: Literal["REMIND", "CONFIRM_PAYMENT"]


class MessageEffects(ApiModel):
    repair: RepairTransition | None = None
    rent: RentAction | None = None


class MessageCreate(ApiModel):
    sender: MessageSender
    content: str = Field(min_length=1, max_length=2000)
    kind: MessageKind = "text"
    meta: dict[str, Any] = Field(default_factory=dict)
    effects: MessageEffects | None = None
    client_request_id: str | None = Field(default=None, min_length=8, max_length=80)


class SystemNoticeCreate(ApiModel):
    """服务端生成的 system 提示请求体；不接受 sender/effects/kind。"""

    content: str = Field(min_length=1, max_length=500)
    source: str = Field(default="smart-logic", max_length=40)
    meta: dict[str, Any] = Field(default_factory=dict)
    client_request_id: str | None = Field(default=None, min_length=8, max_length=80)


class TenantReaction(ApiModel):
    tenant_id: str
    action: str
    text: str
    mood: TenantMood
    trust_delta: int
    anxiety_delta: int
    satisfaction_delta: int
    trust_score: int
    anxiety_score: int
    satisfaction_score: int
    at: str


class MessageMutationResponse(ApiModel):
    message: Message
    tenant: Tenant
    repairs: list[RepairTicket]
    evidence: DisputeEvidence | None = None
    reaction: TenantReaction | None = None


class RepairCreateInput(ApiModel):
    title: str = Field(min_length=2, max_length=60)
    fault_type: RepairFaultType
    urgency: RepairUrgency
    description: str = Field(min_length=2, max_length=600)
    room_id: str = Field(min_length=1)
    client_request_id: str | None = Field(default=None, min_length=8, max_length=80)


class RepairCreateResponse(ApiModel):
    repair: RepairTicket
    message: Message
    repairs: list[RepairTicket]
    evidence: DisputeEvidence | None = None


class HealthResponse(ApiModel):
    status: str
    service: str
    timestamp: str


# ---------------------------------------------------------------------------
# Operations loop
# ---------------------------------------------------------------------------

GameSessionStatus = Literal["ACTIVE", "COMPLETED"]
TaskStatus = Literal["OPEN", "DONE", "FAILED"]
TaskGrade = Literal["S", "A", "B", "C", "F"]
LedgerEntryType = Literal["CHARGE", "PAYMENT", "REMINDER", "ADJUSTMENT"]
DisputeCaseStatus = Literal["OPEN", "NEGOTIATING", "CLOSED"]
DisputeDecision = Literal["LANDLORD_WIN", "TENANT_WIN", "COMPROMISE", "WITHDRAWN"]


class GameSession(ApiModel):
    id: str
    day: int
    total_days: int
    scenario_id: str = "default"
    seed: str = ""
    status: GameSessionStatus
    started_at: str
    updated_at: str


class DailyTask(ApiModel):
    id: str
    day: int
    code: str
    kind: str
    title: str
    description: str
    target_id: str | None = None
    status: TaskStatus
    reward: int
    penalty: int
    progress: str
    completed_at: str | None = None
    failed_at: str | None = None


class LedgerEntry(ApiModel):
    id: str
    tenant_id: str
    thread_id: str | None = None
    period: str
    entry_type: LedgerEntryType
    amount_cents: int
    occurred_at: str
    note: str | None = None
    message_id: str | None = None


class LedgerSummary(ApiModel):
    tenant_id: str | None = None
    period: str
    charged_cents: int
    paid_cents: int
    outstanding_cents: int
    status: RentStatus
    entries: list[LedgerEntry] = Field(default_factory=list)


class PortfolioLedger(ApiModel):
    period: str
    charged_cents: int
    paid_cents: int
    outstanding_cents: int
    paid_ratio: float
    overdue_count: int


class SlaSummary(ApiModel):
    open_count: int
    breached_count: int
    due_soon_count: int
    high_open_count: int


class RelationSummary(ApiModel):
    average_trust: float
    low_trust_count: int


class TaskResult(ApiModel):
    task_id: str
    code: str
    title: str
    status: Literal["DONE", "FAILED"]
    reward: int
    penalty: int
    progress: str


class DecisionPricing(ApiModel):
    layout_id: str
    monthly_rent_cents: int
    market_rent_cents: int
    ratio: float
    demand_score: int
    expected_applicants: int
    days_to_fill: int
    verdict: str
    recommended_rent_cents: int


ApplicantStatus = Literal["OPEN", "ACCEPTED", "REJECTED"]
QuietNeed = Literal["quiet", "street", "any"]
PetsNeed = Literal["yes", "no", "any"]


class RentalApplicant(ApiModel):
    id: str
    name: str
    occupation: str
    monthly_income_cents: int
    budget_cents: int
    quiet_need: QuietNeed
    pets_need: PetsNeed
    fit_score: int
    will_accept: bool
    agreed_rent_cents: int
    avatar_tone: str
    risk_note: str
    status: ApplicantStatus


class DecisionOption(ApiModel):
    label: str
    cash_delta_cents: int
    trust_delta: int
    note: str


class DecisionEvent(ApiModel):
    id: str
    day: int
    code: str
    title: str
    body: str
    tenant_id: str | None = None
    status: Literal["OPEN", "RESOLVED"]
    option_a: DecisionOption
    option_b: DecisionOption
    chosen_option: Literal["A", "B"] | None = None
    chosen_label: str | None = None
    chosen_cash_delta_cents: int | None = None
    chosen_trust_delta: int | None = None
    resolved_at: str | None = None


class DecisionRecap(ApiModel):
    event_id: str
    title: str
    chosen_label: str
    alternative_label: str
    chosen_cash_delta_cents: int
    alternative_cash_delta_cents: int
    chosen_trust_delta: int
    alternative_trust_delta: int
    cash_difference_cents: int
    trust_difference: int


class DecisionState(ApiModel):
    session_day: int
    total_days: int
    layout_id: str
    scenario_id: str = "default"
    scenario_title: str = "三日试营业"
    cash_cents: int
    starting_cash_cents: int
    daily_cost_cents: int
    projected_end_cents: int
    accepted_tenant_id: str | None = None
    accepted_rent_cents: int | None = None
    failure_reason: str | None = None
    pricing: DecisionPricing
    applicants: list[RentalApplicant] = Field(default_factory=list)
    current_event: DecisionEvent | None = None
    events: list[DecisionEvent] = Field(default_factory=list)
    recap: list[DecisionRecap] = Field(default_factory=list)


class ApplicantGenerateInput(ApiModel):
    layout_id: str | None = None


class ApplicantAcceptInput(ApiModel):
    room_label: str = Field(default="B-202", min_length=1, max_length=24)


class EventResolveInput(ApiModel):
    choice: Literal["A", "B"]


class DaySettlement(ApiModel):
    id: str
    day: int
    score: int
    grade: TaskGrade
    task_results: list[TaskResult] = Field(default_factory=list)
    bonuses: list[str] = Field(default_factory=list)
    penalties: list[str] = Field(default_factory=list)
    next_day: int | None = None
    completed: bool = False
    already_settled: bool = False
    cash_cents: int | None = None
    daily_cost_cents: int | None = None
    failed: bool = False
    failure_reason: str | None = None
    decision_recap: list[DecisionRecap] = Field(default_factory=list)
    created_at: str


class OperationsState(ApiModel):
    session: GameSession
    tasks: list[DailyTask] = Field(default_factory=list)
    ledger: PortfolioLedger
    sla: SlaSummary
    relations: RelationSummary
    evidence_count: int
    snapshot_count: int
    case_count: int
    last_settlement: DaySettlement | None = None


class SettleDayInput(ApiModel):
    day: int = Field(ge=1, le=3)
    note: str | None = Field(default=None, max_length=300)


class SceneSnapshotCreateInput(ApiModel):
    layout_id: str = Field(min_length=1, max_length=80)
    room_id: str | None = None
    tenant_id: str | None = None
    repair_id: str | None = None
    case_id: str | None = None
    camera_preset: str = Field(min_length=1, max_length=24)
    floor_level: str = Field(min_length=1, max_length=16)
    time_of_day: float = Field(ge=0, le=24, allow_inf_nan=False)
    azimuth: float = Field(ge=0, le=360, allow_inf_nan=False)
    elevation: float = Field(ge=0, le=90, allow_inf_nan=False)
    image_data_url: str = Field(min_length=32, max_length=3_000_000)
    caption: str | None = Field(default=None, max_length=160)


class SceneSnapshot(ApiModel):
    id: str
    layout_id: str
    room_id: str | None = None
    tenant_id: str | None = None
    repair_id: str | None = None
    case_id: str | None = None
    camera_preset: str
    floor_level: str
    time_of_day: float
    azimuth: float
    elevation: float
    image_data_url: str
    image_digest: str
    caption: str | None = None
    created_at: str
    created_by: str


class SceneSnapshotList(ApiModel):
    items: list[SceneSnapshot]
    count: int


class DisputeCaseEvent(ApiModel):
    id: str
    case_id: str
    event_type: str
    note: str | None = None
    actor: str
    created_at: str


class DisputeCase(ApiModel):
    id: str
    thread_id: str
    tenant_id: str
    repair_id: str | None = None
    title: str
    status: DisputeCaseStatus
    decision: DisputeDecision | None = None
    resolution_note: str | None = None
    compensation_cents: int = 0
    evidence_ids: list[str] = Field(default_factory=list)
    snapshot_ids: list[str] = Field(default_factory=list)
    events: list[DisputeCaseEvent] = Field(default_factory=list)
    created_at: str
    updated_at: str
    closed_at: str | None = None


class DisputeCaseCreateInput(ApiModel):
    title: str | None = Field(default=None, max_length=100)
    repair_id: str | None = None
    evidence_id: str | None = None
    snapshot_id: str | None = None
    note: str | None = Field(default=None, max_length=300)


class DisputeCaseLinkInput(ApiModel):
    evidence_id: str | None = None
    snapshot_id: str | None = None
    note: str | None = Field(default=None, max_length=300)


class DisputeResolveInput(ApiModel):
    decision: DisputeDecision
    note: str = Field(min_length=2, max_length=500)
    compensation_cents: int = Field(default=0, ge=0)


class DisputeCaseList(ApiModel):
    items: list[DisputeCase]
    count: int

# ---------------------------------------------------------------------------
# Listing profile
# ---------------------------------------------------------------------------

ListingOrientation = Literal["N", "S", "E", "W", "NE", "NW", "SE", "SW"]


class ListingProfileInput(ApiModel):
    title: str = Field(default="", max_length=80)
    address: str = Field(default="", max_length=160)
    monthly_rent_cents: int = Field(default=0, ge=0)
    deposit_months: int = Field(default=0, ge=0, le=12)
    utility_water_rate: int = Field(default=0, ge=0)
    utility_electric_rate: int = Field(default=0, ge=0)
    utility_gas_rate: int = Field(default=0, ge=0)
    orientation: ListingOrientation | None = None
    floor: str = Field(default="", max_length=20)
    note: str = Field(default="", max_length=600)
    cover_snapshot_id: str = Field(default="", max_length=80)


class ListingProfile(ApiModel):
    id: str
    layout_id: str
    title: str
    address: str
    monthly_rent_cents: int
    deposit_months: int
    utility_water_rate: int
    utility_electric_rate: int
    utility_gas_rate: int
    orientation: ListingOrientation | None = None
    floor: str
    note: str
    cover_snapshot_id: str
    created_at: str
    updated_at: str

# ---------------------------------------------------------------------------
# Lab / probe
# ---------------------------------------------------------------------------

LabProbeStatus = Literal["ACTIVE", "FINISHED", "ABANDONED"]


class LabScenarioSummary(ApiModel):
    id: str
    title: str
    description: str
    total_days: int
    starting_cash_cents: int
    daily_cost_cents: int
    market_rate_per_sqm_cents: int
    market_rate_note: str
    event_count: int
    applicant_count: int


class LabProbeStartInput(ApiModel):
    probe_id: str = Field(min_length=1, max_length=80)
    scenario_id: str | None = Field(default=None, max_length=80)
    seed: str = Field(default="", max_length=80)


class LabProbeRun(ApiModel):
    id: str
    probe_id: str
    session_id: str | None = None
    scenario_id: str
    seed: str
    status: LabProbeStatus
    started_at: str
    ended_at: str | None = None
    notes: str = ""
    metrics: dict[str, Any] = Field(default_factory=dict)


class LabEventInput(ApiModel):
    run_id: str = Field(min_length=1, max_length=80)
    kind: str = Field(default="action", min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    payload: dict[str, Any] = Field(default_factory=dict)
    duration_ms: int | None = Field(default=None, ge=0)


class LabEvent(ApiModel):
    id: int
    run_id: str
    probe_id: str
    session_id: str | None = None
    kind: str
    name: str
    payload: dict[str, Any] = Field(default_factory=dict)
    duration_ms: int | None = None
    created_at: str


class LabProbeFinishInput(ApiModel):
    notes: str = Field(default="", max_length=4000)
    metrics: dict[str, Any] = Field(default_factory=dict)


class LabProbeExport(ApiModel):
    contract_version: str = "probe-export-v1"
    run: LabProbeRun
    events: list[LabEvent]
    summary: dict[str, Any] = Field(default_factory=dict)
