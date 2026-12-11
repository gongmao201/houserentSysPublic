/**
 * 全站共享的领域模型。
 * 坐标系单位统一为厘米（cm），消息、工单与户型通过稳定 ID 关联。
 */

export interface Point {
  x: number
  y: number
}

export type RoomFunction =
  | 'living'
  | 'bedroom'
  | 'kitchen'
  | 'toilet'
  | 'bathroom'
  | 'corridor'
  | 'balcony'
  | 'study'
  | 'other'

export interface Room {
  id: string
  name: string
  x: number
  y: number
  width: number
  height: number
  color: string
  wallIds: string[]
  /** 空间功能由房东在沙盒中标注，缺省按房名推断。 */
  functionType?: RoomFunction
}

export type FurnitureType =
  | 'bed'
  | 'sofa'
  | 'tv'
  | 'nightstand'
  | 'table'
  | 'stove'
  | 'sink'
  | 'toilet'
  | 'shower'
  | 'fridge'
  | 'wardrobe'
  | 'washing_machine'
  | 'desk'
  | 'chair'
  | 'lamp'

export type FurnitureMount = 'floor' | 'wall'

/**
 * 家具坐标 (x, y) 表示矩形中心点，单位为 cm。
 * rotation 以度为单位，顺时针为正；0° 表示宽度沿 X 轴。
 */
export interface Furniture {
  id: string
  type: FurnitureType
  name: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  color?: string
  roomId?: string | null
  wallId?: string | null
}

export interface Wall {
  id: string
  start: Point
  end: Point
  thickness: number
  /** 由矩形自动生成的墙会记录归属房间；共享墙可为空。 */
  roomId?: string
}

interface OpeningBase {
  id: string
  wallId: string
  /** 沿墙起点到开口中心线的距离（cm）。 */
  offset: number
  width: number
}

export interface Door extends OpeningBase {
  type: 'door'
  swing: 'left' | 'right'
}

export interface WindowOpening extends OpeningBase {
  type: 'window'
  sillHeight: number
}

export type Opening = Door | WindowOpening

export interface FloorComment {
  id: string
  position: Point
  text: string
  color: string
}

export interface CanvasConfig {
  width: number
  height: number
  snap: number
}

export type UtilityPointKind = 'water_in' | 'water_out' | 'electric' | 'gas'
export type UtilityRouteKind = 'water' | 'drain' | 'electric' | 'gas'
export type UtilityStatus = 'OK' | 'LEAK' | 'BROKEN'

export interface UtilityPoint {
  id: string
  kind: UtilityPointKind
  roomId: string
  x: number
  y: number
  rotation: number
  label: string
}

export interface UtilityRoute {
  id: string
  kind: UtilityRouteKind
  fromPointId: string
  toPointId: string
  path: Point[]
  status: UtilityStatus
}

export interface UtilityNetwork {
  points: UtilityPoint[]
  routes: UtilityRoute[]
}

export type SmartNodeType = 'sensor' | 'logic' | 'actuator'
export type SmartNodeSubtype =
  | 'door_magnet'
  | 'water_leak'
  | 'motion'
  | 'AND'
  | 'OR'
  | 'NOT'
  | 'TIMER'
  | 'light'
  | 'lock'
  | 'ac'
  | 'alarm'

/** 节点配置保持扁平的 JSON，便于后端无损透传和 409 合并。 */
export interface SmartNodeConfig {
  doorId?: string
  routeId?: string
  lightKey?: string
  delayMs?: number
  label?: string
}

export interface SmartNode {
  id: string
  type: SmartNodeType
  subtype: SmartNodeSubtype
  roomId: string
  x: number
  y: number
  config: SmartNodeConfig
}

export interface SmartEdge {
  id: string
  fromNodeId: string
  toNodeId: string
}

export interface SmartLogic {
  nodes: SmartNode[]
  edges: SmartEdge[]
}

export interface Floorplan {
  schemaVersion: number
  id: string
  name: string
  version: number
  canvas: CanvasConfig
  rooms: Room[]
  walls: Wall[]
  doors: Door[]
  windows: WindowOpening[]
  comments: FloorComment[]
  furniture: Furniture[]
  utility: UtilityNetwork
  smart: SmartLogic
  updatedAt: string
}

export type FloorplanTool =
  | 'select'
  | 'wall'
  | 'door'
  | 'window'
  | 'furniture'
  | 'comment'
  | 'utility'
  | 'smart'
  | 'delete'
export type WallMode = 'room' | 'segment'
export type FloorplanObjectKind =
  | 'comment'
  | 'door'
  | 'window'
  | 'furniture'
  | 'wall'
  | 'room'
  | 'utility_point'
  | 'utility_route'
  | 'smart_node'
  | 'smart_edge'

export interface ObjectRef {
  kind: FloorplanObjectKind
  id: string
}

export interface HitRef extends ObjectRef {
  distance: number
}

export interface WallProjection {
  point: Point
  /** 0–1 的线段参数。 */
  t: number
  /** 距墙起点的距离（cm）。 */
  offset: number
  distance: number
  wall: Wall
}

export interface ValidationIssue {
  code: string
  message: string
  objectId?: string
}

export type SpatialRuleSeverity = 'error' | 'warning' | 'info'

export interface SpatialRuleIssue {
  code: string
  rule: string
  severity: SpatialRuleSeverity
  message: string
  hint?: string
  objectId?: string
  objectKind?: 'furniture' | 'room' | 'wall'
}

export interface SpatialRuleReport {
  issues: SpatialRuleIssue[]
  errorCount: number
  warningCount: number
  byObject: Record<string, SpatialRuleIssue[]>
}

/* ------------------------------------------------------------------ */
/* 后端契约                                                            */
/* ------------------------------------------------------------------ */

export interface LayoutResponse {
  layoutId: string
  version: number
  data: Floorplan
  updatedAt: string
}

export type ListingOrientation = 'N' | 'S' | 'E' | 'W' | 'NE' | 'NW' | 'SE' | 'SW'

export interface ListingProfileInput {
  title: string
  address: string
  monthlyRentCents: number
  depositMonths: number
  utilityWaterRate: number
  utilityElectricRate: number
  utilityGasRate: number
  orientation: ListingOrientation | null
  floor: string
  note: string
  coverSnapshotId: string
}

export interface ListingProfile extends ListingProfileInput {
  id: string
  layoutId: string
  createdAt: string
  updatedAt: string
}

export interface WallCandidate {
  id: string
  start: Point
  end: Point
  selected: boolean
  length: number
}


export interface VersionConflictDetail {
  code: 'VERSION_CONFLICT'
  message: string
  currentVersion: number
  latest: LayoutResponse
}

export interface SaveLayoutInput {
  version: number
  data: Floorplan
}

export type TenantRole = 'tenant' | 'prospect'
export type TenantMood = 'calm' | 'pleased' | 'anxious' | 'upset'
export type RentStatus = 'PAID' | 'DUE' | 'OVERDUE' | 'NONE'
export type ThreadType = 'rent' | 'repair' | 'daily' | 'viewing'
export type MessageSender = 'tenant' | 'landlord' | 'system'
export type MessageKind =
  | 'text'
  | 'rent_notice'
  | 'rent_paid'
  | 'repair_update'
  | 'system'
  | 'viewing'
export type FlagSeverity = 'low' | 'medium' | 'high'
export type ModerationAction = 'FLAG' | 'TRUNCATE' | 'BLOCK' | 'RETAIN'

export interface ModerationFlag {
  rule: string
  label: string
  severity: FlagSeverity
  message: string
  start: number
  end: number
  excerpt: string
}

export interface ModerationRuleHit extends ModerationFlag {
  action: Exclude<ModerationAction, 'RETAIN'>
  guidance: string
  /** 前端预检评分权重；后端返回的规则命中不携带该字段。 */
  weight?: number
}

export interface ModerationDecision {
  action: ModerationAction
  score: number
  threshold: number
  blockThreshold: number
  ruleHits: ModerationRuleHit[]
  displayContent: string
  evidenceId: string | null
  reasons: string[]
}

export interface Tenant {
  id: string
  name: string
  role: TenantRole
  roomId: string
  roomLabel: string
  monthlyRentCents: number
  rentStatus: RentStatus
  rentDueDate: string | null
  paidAt: string | null
  leaseStart: string | null
  leaseEnd: string | null
  avatarTone: string
  trustScore: number
  anxietyScore: number
  satisfactionScore: number
  mood: TenantMood
}

export interface TenantSummary extends Tenant {
  threadCount: number
  openRepairCount: number
  lastMessageAt: string | null
  lastMessagePreview: string | null
}

export interface GameMessage {
  id: string
  threadId: string
  sender: MessageSender
  kind: MessageKind
  content: string
  flags: ModerationFlag[]
  moderation?: ModerationDecision | null
  evidenceId?: string | null
  meta: Record<string, unknown>
  createdAt: string
  /** 仅前端乐观更新使用，不会持久化。 */
  delivery?: 'sending' | 'failed'
}

export interface GameThread {
  id: string
  tenantId: string
  title: string
  type: ThreadType
  createdAt: string
  updatedAt: string
  messages: GameMessage[]
}

export type RepairStatus = 'PENDING' | 'IN_PROGRESS' | 'RESOLVED'
export type RepairUrgency = 'LOW' | 'MEDIUM' | 'HIGH'
export type RepairFaultType =
  | 'plumbing'
  | 'electricity'
  | 'aircon'
  | 'door_lock'
  | 'other'

export interface RepairEvent {
  type: 'created' | 'accepted' | 'resolved' | 'note'
  at: string
  note?: string
}

export interface RepairTicket {
  id: string
  threadId: string
  tenantId: string
  roomId: string
  title: string
  faultType: RepairFaultType
  urgency: RepairUrgency
  description: string
  status: RepairStatus
  assignee: string | null
  slaHours: number
  slaDueAt: string
  slaState: RepairSlaState
  estimatedCostCents: number | null
  actualCostCents: number | null
  resolutionNote: string | null
  createdAt: string
  updatedAt: string
  resolvedAt: string | null
  history: RepairEvent[]
}

export type RepairSlaState = 'ON_TRACK' | 'DUE_SOON' | 'BREACHED' | 'MET'

export interface TenantThreadsResponse {
  tenant: Tenant
  threads: GameThread[]
  repairs: RepairTicket[]
}

export interface RepairTransition {
  ticketId: string
  status: Exclude<RepairStatus, 'PENDING'>
  assignee?: string | null
  estimatedCostCents?: number | null
  actualCostCents?: number | null
  resolutionNote?: string | null
}

export interface RentAction {
  action: 'REMIND' | 'CONFIRM_PAYMENT'
}

export interface MessageEffects {
  repair?: RepairTransition
  rent?: RentAction
}

export interface MessageCreateInput {
  sender: MessageSender
  content: string
  kind?: MessageKind
  meta?: Record<string, unknown>
  effects?: MessageEffects
  clientRequestId?: string
}

export interface MessageMutationResponse {
  message: GameMessage
  tenant: Tenant
  repairs: RepairTicket[]
  evidence?: DisputeEvidence | null
  reaction?: TenantReaction | null
}

export interface RepairCreateInput {
  title: string
  faultType: RepairFaultType
  urgency: RepairUrgency
  description: string
  roomId: string
  clientRequestId?: string
}

export interface RepairCreateResponse {
  repair: RepairTicket
  message: GameMessage
  repairs: RepairTicket[]
  evidence?: DisputeEvidence | null
}

export type EvidenceTrigger = 'MODERATION' | 'DISPUTE' | 'REPAIR_CONFLICT' | 'RENT_CONFLICT' | 'MANUAL'
export type EvidenceStatus = 'OPEN' | 'SEALED'

export interface EvidenceContextMessage {
  id: string
  sender: MessageSender
  kind: MessageKind
  content: string
  flags: ModerationFlag[]
  createdAt: string
}

export interface EvidenceChainLink {
  index: number
  event: string
  at: string
  actor: MessageSender | 'system' | 'landlord'
  payloadDigest: string
  previousHash: string
  hash: string
}

export interface DisputeEvidence {
  id: string
  threadId: string
  tenantId: string | null
  repairId: string | null
  messageId: string | null
  trigger: EvidenceTrigger
  status: EvidenceStatus
  action: ModerationAction
  riskScore: number
  threshold: number
  subjectRoles: string[]
  ruleHits: ModerationRuleHit[]
  originalContent: string
  displayContent: string
  contextBefore: EvidenceContextMessage[]
  contextAfter: EvidenceContextMessage[]
  note: string | null
  createdAt: string
  createdBy: string
  previousHash: string
  headHash: string
  chain: EvidenceChainLink[]
  contextBeforeCount: number
  contextAfterCount: number
  chainLength: number
  redacted: boolean
}

export interface EvidenceListResponse {
  items: DisputeEvidence[]
  count: number
}

export interface EvidenceCreateInput {
  trigger: 'DISPUTE' | 'REPAIR_CONFLICT' | 'RENT_CONFLICT' | 'MANUAL'
  repairId?: string | null
  note?: string
}

export type FloorLevel = 'ground' | 'middle' | 'top'
export type CameraPresetId = 'birdseye' | 'entry' | 'living' | 'bedroom' | 'walkthrough'
/** Sims-style wall cutaway: full height, dollhouse half wall, or hidden walls. */
export type WallDisplayMode = 'full' | 'cutaway' | 'down'
export type InteractiveObjectKind =
  | 'door'
  | 'window'
  | 'tv'
  | 'light'
  | 'stove'
  | 'faucet'
  | 'seat'
  | 'bed'
  | 'fridge'
  | 'washer'
export type DoorOpenAngle = 0 | 30 | 60 | 90
export type WindowOpenRatio = 0 | 45 | 90
export type WalkPosture = 'standing' | 'seated' | 'sleeping'

export interface ViewerPickInfo {
  kind: InteractiveObjectKind
  objectId: string
  label: string
  roomId: string | null
  roomName: string | null
}

export interface WalkPose {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}

export interface RoomBlueprint {
  id: string
  name: string
  width: number
  height: number
  room: Room
  walls: Wall[]
  doors: Door[]
  windows: WindowOpening[]
  furniture: Furniture[]
  createdAt: number
}

export interface SceneInteractionState {  doors: Record<string, DoorOpenAngle>
  windows: Record<string, WindowOpenRatio>
  tvs: Record<string, boolean>
  lights: Record<string, boolean>
  stoves: Record<string, boolean>
  faucets: Record<string, boolean>
  fridges: Record<string, boolean>
  washers: Record<string, boolean>
}

export interface ThreadExportPayload {
  schemaVersion: number
  exportedAt: string
  tenant: Tenant
  thread: GameThread
  repairs: RepairTicket[]
  evidence?: DisputeEvidence[]
  summary: {
    messageCount: number
    flaggedMessageCount: number
    repairCount: number
    repairStatuses: Record<string, number>
    evidenceCount?: number
    evidenceReturned?: number
    evidenceTruncated?: boolean
    checksumScope: string
  }
  integrity: {
    algorithm: 'SHA-256'
    digest: string
    canonicalDigest?: string
    fileDigestPolicy?: string
  }
}

/* ------------------------------------------------------------------ */
/* 经营闭环                                                            */
/* ------------------------------------------------------------------ */

export interface TenantReaction {
  tenantId: string
  action: string
  text: string
  mood: TenantMood
  trustDelta: number
  anxietyDelta: number
  satisfactionDelta: number
  trustScore: number
  anxietyScore: number
  satisfactionScore: number
  at: string
}

export type GameSessionStatus = 'ACTIVE' | 'COMPLETED'
export type TaskStatus = 'OPEN' | 'DONE' | 'FAILED'
export type TaskGrade = 'S' | 'A' | 'B' | 'C' | 'F'

export interface GameSession {
  id: string
  day: number
  totalDays: number
  scenarioId: string
  seed: string
  status: GameSessionStatus
  startedAt: string
  updatedAt: string
}

export interface DailyTask {
  id: string
  day: number
  code: string
  kind: string
  title: string
  description: string
  targetId: string | null
  status: TaskStatus
  reward: number
  penalty: number
  progress: string
  completedAt: string | null
  failedAt: string | null
}

export type LedgerEntryType = 'CHARGE' | 'PAYMENT' | 'REMINDER' | 'ADJUSTMENT'

export interface LedgerEntry {
  id: string
  tenantId: string
  threadId: string | null
  period: string
  entryType: LedgerEntryType
  amountCents: number
  occurredAt: string
  note: string | null
  messageId: string | null
}

export interface LedgerSummary {
  tenantId: string | null
  period: string
  chargedCents: number
  paidCents: number
  outstandingCents: number
  status: RentStatus
  entries: LedgerEntry[]
}

export interface PortfolioLedger {
  period: string
  chargedCents: number
  paidCents: number
  outstandingCents: number
  paidRatio: number
  overdueCount: number
}

export interface SlaSummary {
  openCount: number
  breachedCount: number
  dueSoonCount: number
  highOpenCount: number
}

export interface RelationSummary {
  averageTrust: number
  lowTrustCount: number
}

export interface TaskResult {
  taskId: string
  code: string
  title: string
  status: 'DONE' | 'FAILED'
  reward: number
  penalty: number
  progress: string
}

export type ApplicantStatus = 'OPEN' | 'ACCEPTED' | 'REJECTED'
export type QuietNeed = 'quiet' | 'street' | 'any'
export type PetsNeed = 'yes' | 'no' | 'any'

export interface DecisionPricing {
  layoutId: string
  monthlyRentCents: number
  marketRentCents: number
  ratio: number
  demandScore: number
  expectedApplicants: number
  daysToFill: number
  verdict: string
  recommendedRentCents: number
}

export interface RentalApplicant {
  id: string
  name: string
  occupation: string
  monthlyIncomeCents: number
  budgetCents: number
  quietNeed: QuietNeed
  petsNeed: PetsNeed
  fitScore: number
  willAccept: boolean
  agreedRentCents: number
  avatarTone: string
  riskNote: string
  status: ApplicantStatus
}

export interface DecisionOption {
  label: string
  cashDeltaCents: number
  trustDelta: number
  note: string
}

export interface DecisionEvent {
  id: string
  day: number
  code: string
  title: string
  body: string
  tenantId: string | null
  status: 'OPEN' | 'RESOLVED'
  optionA: DecisionOption
  optionB: DecisionOption
  chosenOption: 'A' | 'B' | null
  chosenLabel: string | null
  chosenCashDeltaCents: number | null
  chosenTrustDelta: number | null
  resolvedAt: string | null
}

export interface DecisionRecap {
  eventId: string
  title: string
  chosenLabel: string
  alternativeLabel: string
  chosenCashDeltaCents: number
  alternativeCashDeltaCents: number
  chosenTrustDelta: number
  alternativeTrustDelta: number
  cashDifferenceCents: number
  trustDifference: number
}

export interface DecisionState {
  sessionDay: number
  totalDays: number
  layoutId: string
  scenarioId: string
  scenarioTitle: string
  cashCents: number
  startingCashCents: number
  dailyCostCents: number
  projectedEndCents: number
  acceptedTenantId: string | null
  acceptedRentCents: number | null
  failureReason: string | null
  pricing: DecisionPricing
  applicants: RentalApplicant[]
  currentEvent: DecisionEvent | null
  events: DecisionEvent[]
  recap: DecisionRecap[]
}

export interface DaySettlement {
  id: string
  day: number
  score: number
  grade: TaskGrade
  taskResults: TaskResult[]
  bonuses: string[]
  penalties: string[]
  nextDay: number | null
  completed: boolean
  alreadySettled: boolean
  cashCents: number | null
  dailyCostCents: number | null
  failed: boolean
  failureReason: string | null
  decisionRecap: DecisionRecap[]
  createdAt: string
}

export interface OperationsState {
  session: GameSession
  tasks: DailyTask[]
  ledger: PortfolioLedger
  sla: SlaSummary
  relations: RelationSummary
  evidenceCount: number
  snapshotCount: number
  caseCount: number
  lastSettlement: DaySettlement | null
}

export interface SceneSnapshotInput {
  layoutId: string
  roomId?: string | null
  tenantId?: string | null
  repairId?: string | null
  caseId?: string | null
  cameraPreset: string
  floorLevel: string
  timeOfDay: number
  azimuth: number
  elevation: number
  imageDataUrl: string
  caption?: string | null
}

export interface SceneSnapshot {
  id: string
  layoutId: string
  roomId: string | null
  tenantId: string | null
  repairId: string | null
  caseId: string | null
  cameraPreset: string
  floorLevel: string
  timeOfDay: number
  azimuth: number
  elevation: number
  imageDataUrl: string
  imageDigest: string
  caption: string | null
  createdAt: string
  createdBy: string
}

export interface SceneSnapshotList {
  items: SceneSnapshot[]
  count: number
}

export type DisputeCaseStatus = 'OPEN' | 'NEGOTIATING' | 'CLOSED'
export type DisputeDecision = 'LANDLORD_WIN' | 'TENANT_WIN' | 'COMPROMISE' | 'WITHDRAWN'

export interface DisputeCaseEvent {
  id: string
  caseId: string
  eventType: string
  note: string | null
  actor: string
  createdAt: string
}

export interface DisputeCase {
  id: string
  threadId: string
  tenantId: string
  repairId: string | null
  title: string
  status: DisputeCaseStatus
  decision: DisputeDecision | null
  resolutionNote: string | null
  compensationCents: number
  evidenceIds: string[]
  snapshotIds: string[]
  events: DisputeCaseEvent[]
  createdAt: string
  updatedAt: string
  closedAt: string | null
}

export interface DisputeCaseList {
  items: DisputeCase[]
  count: number
}

export interface DisputeCaseCreateInput {
  title?: string | null
  repairId?: string | null
  evidenceId?: string | null
  snapshotId?: string | null
  note?: string | null
}

export interface DisputeCaseLinkInput {
  evidenceId?: string | null
  snapshotId?: string | null
  note?: string | null
}

export type ViewId = 'floorplan' | 'viewer' | 'gameplay'

export type TourBookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED'

export interface TourBooking {
  id: string
  layoutId: string
  layoutName: string
  slot: string
  name: string
  note: string
  status: TourBookingStatus
  createdAt: string
  updatedAt: string
  notifiedThreadId?: string | null
  systemMessageId?: string | null
}

export interface TourSlotSummary {
  slot: string
  taken: number
  capacity: number
  available: boolean
}

export interface TourBookingInput {
  layoutId: string
  layoutName: string
  slot: string
  name: string
  note?: string
}

/** 户型底图：存在 browser storage，不进户型 JSON，避免把大图写入后端版本。 */
export interface UnderlayImage {
  dataUrl: string
  /** 图纸坐标（cm），x/y 为左上角。 */
  x: number
  y: number
  width: number
  height: number
  opacity: number
  visible: boolean
}

// ---------------------------------------------------------------------------
// Lab / probe
// ---------------------------------------------------------------------------

export type LabProbeStatus = 'ACTIVE' | 'FINISHED' | 'ABANDONED'

export interface LabScenarioSummary {
  id: string
  title: string
  description: string
  totalDays: number
  startingCashCents: number
  dailyCostCents: number
  marketRatePerSqmCents: number
  marketRateNote: string
  eventCount: number
  applicantCount: number
}

export interface LabProbeRun {
  id: string
  probeId: string
  sessionId: string | null
  scenarioId: string
  seed: string
  status: LabProbeStatus
  startedAt: string
  endedAt: string | null
  notes: string
  metrics: Record<string, unknown>
}

export interface LabEvent {
  id: number
  runId: string
  probeId: string
  sessionId: string | null
  kind: string
  name: string
  payload: Record<string, unknown>
  durationMs: number | null
  createdAt: string
}

export interface LabProbeExport {
  contractVersion: string
  run: LabProbeRun
  events: LabEvent[]
  summary: Record<string, unknown>
}
