import type { CostBreakdown } from '../costing/furniture-cost.calculator';
import type {
  WorkOrderStagePatch,
  WorkOrderStageStatus,
  WorkOrderStatus,
} from '../work-orders/work-order-rules';

export const PRODUCCION_WORK_ORDER_REPOSITORY = Symbol(
  'ProduccionWorkOrderRepository',
);

export const PRODUCCION_DEFAULT_STAGES = [
  { stageKey: 'planificacion', label: 'Planificación', sortOrder: 0 },
  { stageKey: 'corte', label: 'Corte', sortOrder: 1 },
  { stageKey: 'ensamble', label: 'Ensamble', sortOrder: 2 },
  { stageKey: 'acabados', label: 'Acabados', sortOrder: 3 },
] as const;

export type ProduccionWorkOrderStatus = WorkOrderStatus;
export type ProduccionWorkOrderKind = 'ORDER' | 'STOCK';
export type ProduccionWorkOrderPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type ProduccionWorkOrderStageStatus = WorkOrderStageStatus;

// ─── Registros (tal como están guardados; montos en moneda base) ────────────

export interface ProduccionWorkOrderLineRecord {
  id: string;
  orderLineId: string | null;
  furnitureId: string;
  furnitureCode: string;
  furnitureName: string;
  description: string;
  quantity: number;
  producedQty: number;
  notes: string | null;
}

export interface ProduccionWorkOrderStageRecord {
  id: string;
  stageKey: string;
  label: string;
  sortOrder: number;
  status: ProduccionWorkOrderStageStatus;
  assignee: string | null;
  startedAt: string | null;
  completedAt: string | null;
  notes: string | null;
}

export interface ProduccionWorkOrderMaterialLineRecord {
  id: string;
  workOrderLineId: string | null;
  materialId: string | null;
  materialCode: string | null;
  description: string;
  unit: string;
  plannedQty: number;
  estUnitCost: number;
  sortOrder: number;
}

/** Consumo (cantidad > 0) o devolución (cantidad < 0, movimiento RETURN). */
export interface ProduccionWorkOrderConsumptionRecord {
  id: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  stockMovementId: string | null;
  notes: string | null;
  consumedAt: string;
}

export interface ProduccionWorkOrderLaborLogRecord {
  id: string;
  stageId: string | null;
  laborRateId: string | null;
  workerName: string;
  workedAt: string;
  hours: number;
  hourlyRate: number;
  notes: string | null;
}

export interface ProduccionWorkOrderExpenseRecord {
  id: string;
  description: string;
  amount: number;
  currency: string;
  exchangeRate: number | null;
  incurredAt: string;
  supplierId: string | null;
  supplierName: string | null;
  archivoId: string | null;
}

export interface ProduccionWorkOrderRecord {
  id: string;
  applicationId: string;
  code: string;
  legacyCode: string | null;
  kind: ProduccionWorkOrderKind;
  status: ProduccionWorkOrderStatus;
  priority: ProduccionWorkOrderPriority;
  clientId: string | null;
  clientName: string | null;
  orderId: string | null;
  orderCode: string | null;
  orderStatus: string | null;
  assignedTo: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  dueAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  closedAt: string | null;
  notes: string | null;
  currentStageKey: string | null;
  progressPercent: number;
  estimated: CostBreakdown;
  createdAt: string;
  updatedAt: string;
  lines: ProduccionWorkOrderLineRecord[];
  stages: ProduccionWorkOrderStageRecord[];
  materialLines: ProduccionWorkOrderMaterialLineRecord[];
  consumptions: ProduccionWorkOrderConsumptionRecord[];
  laborLogs: ProduccionWorkOrderLaborLogRecord[];
  expenses: ProduccionWorkOrderExpenseRecord[];
}

export interface ProduccionWorkOrderListRow {
  id: string;
  code: string;
  legacyCode: string | null;
  kind: ProduccionWorkOrderKind;
  status: ProduccionWorkOrderStatus;
  priority: ProduccionWorkOrderPriority;
  clientId: string | null;
  clientName: string | null;
  orderId: string | null;
  orderCode: string | null;
  currentStageKey: string | null;
  currentStageLabel: string | null;
  progressPercent: number;
  assignedTo: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  dueAt: string | null;
  completedAt: string | null;
  firstLineDescription: string | null;
  firstLineQuantity: number | null;
  linesCount: number;
  estimated: CostBreakdown;
  updatedAt: string;
}

/** Insumos del costo real por OT (para listados y KPIs sin N+1). */
export interface ProduccionWorkOrderCostInputs {
  consumptions: { quantity: number; unitCost: number }[];
  laborLogs: { hours: number; hourlyRate: number }[];
  expenses: { amount: number; exchangeRate: number | null }[];
}

// ─── Consultas ──────────────────────────────────────────────────────────────

export interface ProduccionWorkOrderListQuery {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  statuses?: ProduccionWorkOrderStatus[];
  stageKey?: string;
  kind?: ProduccionWorkOrderKind;
  priority?: ProduccionWorkOrderPriority;
  assignedTo?: string;
  clientId?: string;
  /** Hoy en Lima (`YYYY-MM-DD`): solo OT abiertas con compromiso / fin planificado anterior. */
  overdueBefore?: string;
}

export interface ProduccionWorkOrderStatsData {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
  overdue: number;
  completedThisMonth: number;
  byStage: { stageKey: string; count: number }[];
  /** OT terminadas desde `since` con su estimado (para la desviación promedio). */
  recentCompleted: { id: string; estimated: CostBreakdown }[];
}

export interface ProduccionWorkOrderFurniture {
  id: string;
  code: string;
  name: string;
  isCustom: boolean;
  finishedStockQty: number;
  finishedStockAvgCost: number;
}

export interface ProduccionWorkOrderMaterial {
  id: string;
  code: string;
  name: string;
  unit: string;
  currentStock: number;
  avgUnitCost: number;
}

// ─── Escrituras ─────────────────────────────────────────────────────────────

export interface ProduccionWorkOrderCreateWrite {
  applicationId: string;
  code: string;
  kind: ProduccionWorkOrderKind;
  clientId: string | null;
  /** Pedido a vincular (CONFIRMED y sin OT → IN_PRODUCTION) en la misma transacción. */
  orderId: string | null;
  priority: ProduccionWorkOrderPriority;
  assignedTo: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  dueAt: string | null;
  notes: string | null;
  estimated: { materials: number; labor: number; extras: number };
  lines: {
    key: string;
    orderLineId: string | null;
    furnitureId: string;
    description: string;
    quantity: number;
    notes: string | null;
  }[];
  materialLines: {
    lineKey: string | null;
    materialId: string | null;
    description: string;
    unit: string;
    plannedQty: number;
    estUnitCost: number;
    sortOrder: number;
  }[];
  stages: { stageKey: string; label: string; sortOrder: number }[];
}

export interface ProduccionWorkOrderHeaderPatch {
  priority?: ProduccionWorkOrderPriority;
  assignedTo?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  dueAt?: string | null;
  notes?: string | null;
}

export interface ProduccionWorkOrderMaterialLineWrite {
  materialId: string | null;
  description: string;
  unit: string;
  plannedQty: number;
  estUnitCost: number;
}

export interface ProduccionWorkOrderStockItem {
  materialId: string;
  quantity: number;
  notes: string | null;
}

export interface ProduccionWorkOrderLaborLogWrite {
  stageId: string | null;
  laborRateId: string | null;
  workerName: string;
  workedAt: string;
  hours: number;
  hourlyRate: number;
  notes: string | null;
}

export interface ProduccionWorkOrderExpenseWrite {
  description: string;
  amount: number;
  currency: string;
  exchangeRate: number | null;
  incurredAt: string;
  supplierId: string | null;
  archivoId: string | null;
}

export interface ProduccionWorkOrderCloseResult {
  /** Solo OT de stock: ingreso a stock terminado. */
  finishedStock: {
    furnitureId: string;
    producedQty: number;
    qtyAfter: number;
    avgCostAfter: number;
    unitActualCost: number;
  } | null;
}

export interface ProduccionWorkOrderRepository {
  list(
    query: ProduccionWorkOrderListQuery,
  ): Promise<{ data: ProduccionWorkOrderListRow[]; total: number }>;
  findCostInputs(
    workOrderIds: string[],
  ): Promise<Map<string, ProduccionWorkOrderCostInputs>>;
  getStatsData(
    applicationSlug: string,
    range: { todayIso: string; monthStartIso: string; sinceIso: string },
  ): Promise<ProduccionWorkOrderStatsData>;
  findRecord(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionWorkOrderRecord | null>;
  codeExists(applicationId: string, code: string): Promise<boolean>;
  findFurniture(
    applicationId: string,
    ids: string[],
  ): Promise<ProduccionWorkOrderFurniture[]>;
  findMaterials(
    applicationId: string,
    ids: string[],
  ): Promise<ProduccionWorkOrderMaterial[]>;
  findLaborRate(
    applicationId: string,
    id: string,
  ): Promise<{ id: string; name: string; hourlyRate: number } | null>;
  supplierExists(applicationId: string, id: string): Promise<boolean>;
  /** Comprometido (planificado − consumido neto) por material en OT abiertas, salvo una. */
  committedByMaterial(
    materialIds: string[],
    excludeWorkOrderId: string | null,
  ): Promise<Map<string, number>>;

  /** Crea OT + líneas + materiales + etapas (y vincula el pedido) en una transacción; devuelve id. */
  create(write: ProduccionWorkOrderCreateWrite): Promise<string>;
  /** Cabecera; solo OT abiertas (409 si no). */
  updateHeader(
    id: string,
    patch: ProduccionWorkOrderHeaderPatch,
  ): Promise<void>;
  /** PENDING → IN_PROGRESS (409 si no está pendiente). */
  start(id: string, firstStageId: string | null, now: Date): Promise<void>;
  /** Aplica los cambios de etapa y recalcula el avance dentro de la transacción; solo OT abiertas. */
  updateStages(id: string, patches: WorkOrderStagePatch[]): Promise<void>;
  addMaterialLine(
    id: string,
    write: ProduccionWorkOrderMaterialLineWrite,
  ): Promise<string>;
  /** Revalida en la transacción que no baje de lo consumido ni cambie el material con consumos. */
  updateMaterialLine(
    id: string,
    lineId: string,
    patch: Partial<ProduccionWorkOrderMaterialLineWrite>,
  ): Promise<void>;
  /** 409 si la línea tiene consumos (revalidado en la transacción). */
  deleteMaterialLine(id: string, lineId: string): Promise<void>;
  /** Salidas valorizadas al promedio vigente (solo IN_PROGRESS); stock negativo con advertencia. */
  consume(
    id: string,
    items: ProduccionWorkOrderStockItem[],
  ): Promise<{ consumptionIds: string[]; warnings: string[] }>;
  /** Devoluciones (IN_PROGRESS o CANCELLED) al costo promedio de los consumos de la OT; 400 si excede lo neto consumido. */
  returnMaterials(
    id: string,
    items: ProduccionWorkOrderStockItem[],
  ): Promise<{ consumptionIds: string[] }>;
  addLaborLog(
    id: string,
    write: ProduccionWorkOrderLaborLogWrite,
  ): Promise<string>;
  updateLaborLog(
    id: string,
    logId: string,
    patch: Partial<ProduccionWorkOrderLaborLogWrite>,
  ): Promise<void>;
  deleteLaborLog(id: string, logId: string): Promise<void>;
  addExpense(
    id: string,
    write: ProduccionWorkOrderExpenseWrite,
  ): Promise<string>;
  updateExpense(
    id: string,
    expenseId: string,
    patch: Partial<ProduccionWorkOrderExpenseWrite>,
  ): Promise<void>;
  deleteExpense(id: string, expenseId: string): Promise<void>;
  /**
   * IN_PROGRESS con todas las etapas DONE → COMPLETED; pedido IN_PRODUCTION → READY;
   * OT de stock: suma a stock terminado con el costo real. Una transacción.
   */
  close(
    id: string,
    input: { producedQty: number | null; now: Date },
  ): Promise<ProduccionWorkOrderCloseResult>;
  /** PENDING|IN_PROGRESS → CANCELLED; el pedido vuelve a CONFIRMED y se desvincula. */
  cancel(id: string): Promise<void>;
  /** Solo PENDING; el pedido vuelve a CONFIRMED. */
  delete(id: string): Promise<void>;
}
