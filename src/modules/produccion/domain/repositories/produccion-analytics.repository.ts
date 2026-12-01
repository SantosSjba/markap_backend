/**
 * Lecturas para reportes, dashboard y KPIs (stats) de Producción.
 * El repositorio filtra por aplicación, estado y rango (amplio); los casos de uso
 * filtran por día Lima exacto y agregan con las funciones de `domain/reports`.
 * Montos en la moneda de cada documento; costos (`unitCost`, `totalCost`, est*) en base.
 */
import type { ReportPeriod } from '../reports/report-period';

export const PRODUCCION_ANALYTICS_REPOSITORY = Symbol(
  'ProduccionAnalyticsRepository',
);

export interface AnalyticsSalesLine {
  furnitureId: string;
  furnitureCode: string;
  furnitureName: string;
  furnitureCategory: string;
  furnitureIsCustom: boolean;
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
}

export interface AnalyticsDocumentHeader {
  currency: string;
  exchangeRate: number | null;
  discountAmount: number;
  igvEnabled: boolean;
  igvPercent: number;
}

export interface AnalyticsQuotationRow extends AnalyticsDocumentHeader {
  id: string;
  code: string;
  status: string;
  clientId: string;
  clientName: string;
  validUntil: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  lines: AnalyticsSalesLine[];
}

export type AnalyticsQuotationEvent = 'sent' | 'accepted' | 'rejected';

export interface AnalyticsReceivableOrderRow extends AnalyticsDocumentHeader {
  id: string;
  code: string;
  status: string;
  clientId: string;
  clientName: string;
  orderedAt: string;
  promisedDeliveryAt: string | null;
  lines: {
    quantity: number;
    unitPrice: number;
    discountPercent: number | null;
  }[];
  /** Σ pagos PAID agrupados por tipo (REFUND resta en el caso de uso). */
  payments: { kind: string; amount: number; status: string }[];
}

export interface AnalyticsWorkOrderCostRow {
  id: string;
  code: string;
  consumptions: { quantity: number; unitCost: number }[];
  laborLogs: { hours: number; hourlyRate: number }[];
  expenses: { amount: number; exchangeRate: number | null }[];
  /**
   * Pedidos dueños de la OT con su peso: neto = cantidad en la OT × precio neto de la línea
   * del pedido. El vínculo directo sin líneas aparece con neto y cantidad 0.
   */
  owners: { orderId: string; net: number; quantity: number }[];
}

export interface AnalyticsProfitabilityOrderRow extends AnalyticsDocumentHeader {
  id: string;
  code: string;
  status: string;
  clientName: string;
  updatedAt: string;
  workOrderCompletedAt: string | null;
  lines: (AnalyticsSalesLine & {
    id: string;
    fromStock: boolean;
    actualUnitCost: number | null;
    estimatedUnitCost: number | null;
    estimateBackfilled: boolean;
  })[];
  deliveries: {
    status: string;
    deliveredAt: string | null;
    deliveryCost: number | null;
  }[];
  /** OT del pedido (vínculo directo o por líneas) con sus insumos de costo real. */
  workOrders: AnalyticsWorkOrderCostRow[];
}

export interface AnalyticsPaymentRow {
  orderId: string;
  orderCode: string;
  clientName: string;
  kind: string;
  amount: number;
  currency: string;
  paidAt: string;
}

export interface AnalyticsWorkOrderRow {
  id: string;
  code: string;
  status: string;
  kind: string;
  clientName: string | null;
  orderCode: string | null;
  currentStageKey: string | null;
  progressPercent: number;
  dueAt: string | null;
  scheduledEnd: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AnalyticsStageRow {
  stageKey: string;
  label: string;
  startedAt: string;
  completedAt: string;
}

export interface AnalyticsMaterialRow {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  isActive: boolean;
  currentStock: number;
  minStockQty: number;
  avgUnitCost: number;
}

export interface AnalyticsMaterialNeeds {
  lines: { workOrderId: string; materialId: string; plannedQty: number }[];
  consumptions: { workOrderId: string; materialId: string; quantity: number }[];
}

export interface AnalyticsPurchaseOrderRow {
  id: string;
  code: string;
  status: string;
  supplierId: string;
  supplierName: string;
  currency: string;
  exchangeRate: number | null;
  igvEnabled: boolean;
  orderedAt: string;
  expectedAt: string | null;
  lines: {
    id: string;
    materialId: string;
    quantityOrdered: number;
    quantityReceived: number;
    unitPrice: number;
  }[];
}

export interface AnalyticsReceiptRow {
  purchaseOrderId: string;
  materialId: string;
  quantity: number;
  /** Costo unitario base del movimiento (precio × TC de la OC). */
  unitCost: number;
  /** Base. */
  totalCost: number;
  createdAt: string;
}

export interface AnalyticsDeliveryRow {
  id: string;
  code: string;
  orderId: string;
  orderCode: string;
  clientName: string;
  deliveryType: string;
  scheduledAt: string | null;
}

export type AnalyticsActivityType =
  | 'WORK_ORDER'
  | 'DELIVERY'
  | 'PAYMENT'
  | 'STOCK_MOVEMENT';

export interface AnalyticsActivityItem {
  type: AnalyticsActivityType;
  entityId: string;
  /** Pedido / material para enlazar desde la UI. */
  relatedId: string | null;
  title: string;
  detail: string;
  occurredAt: string;
}

export interface ProduccionAnalyticsRepository {
  /** Cotizaciones con algún evento (enviada / aceptada / rechazada) en el periodo. */
  quotationsWithEvents(
    applicationId: string,
    period: ReportPeriod,
    events: AnalyticsQuotationEvent[],
  ): Promise<AnalyticsQuotationRow[]>;
  /** Cotizaciones DRAFT y SENT (incluye vencidas; el caso de uso las separa). */
  openQuotations(applicationId: string): Promise<AnalyticsQuotationRow[]>;
  /** Pedidos no cancelados con sus líneas y pagos PAID (por cobrar / KPIs). */
  receivableOrders(
    applicationId: string,
  ): Promise<AnalyticsReceivableOrderRow[]>;
  /** Pedidos READY/DELIVERED que pudieron completarse en el periodo. */
  profitabilityOrders(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsProfitabilityOrderRow[]>;
  /** Pagos PAID con fecha (rango amplio) en el periodo. */
  paidPayments(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsPaymentRow[]>;
  /** OT COMPLETED con completedAt en el periodo. */
  completedWorkOrders(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsWorkOrderRow[]>;
  /** Etapas terminadas en el periodo con inicio y fin. */
  completedStages(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsStageRow[]>;
  /** OT PENDING e IN_PROGRESS. */
  openWorkOrders(applicationId: string): Promise<AnalyticsWorkOrderRow[]>;
  /** Líneas de materiales y consumos de las OT abiertas. */
  openWorkOrderMaterialNeeds(
    applicationId: string,
  ): Promise<AnalyticsMaterialNeeds>;
  materials(applicationId: string): Promise<AnalyticsMaterialRow[]>;
  /** Consumo neto a OT por material en el periodo: salidas OUT WORK_ORDER − devoluciones IN RETURN. */
  workOrderConsumptionByMaterial(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<{ materialId: string; quantity: number; totalCost: number }[]>;
  /** Recepciones de OC (movimientos PURCHASE_RECEIPT) en el periodo. */
  purchaseReceipts(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsReceiptRow[]>;
  purchaseOrders(
    applicationId: string,
    filter: { ids?: string[]; statuses?: string[] },
  ): Promise<AnalyticsPurchaseOrderRow[]>;
  purchaseOrderStatusCounts(
    applicationId: string,
  ): Promise<{ status: string; count: number }[]>;
  /** Entregas SCHEDULED con fecha programada hasta `untilIso` (incluye atrasadas). */
  scheduledDeliveriesUntil(
    applicationId: string,
    untilIso: string,
  ): Promise<AnalyticsDeliveryRow[]>;
  recentActivity(
    applicationId: string,
    take: number,
  ): Promise<AnalyticsActivityItem[]>;
}
