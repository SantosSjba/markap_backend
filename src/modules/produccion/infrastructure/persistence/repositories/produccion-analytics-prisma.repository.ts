import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  endOfLimaDayInstant,
  startOfLimaDayInstant,
} from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type {
  AnalyticsActivityItem,
  AnalyticsDeliveryRow,
  AnalyticsMaterialNeeds,
  AnalyticsMaterialRow,
  AnalyticsPaymentRow,
  AnalyticsProfitabilityOrderRow,
  AnalyticsPurchaseOrderRow,
  AnalyticsQuotationEvent,
  AnalyticsQuotationRow,
  AnalyticsReceiptRow,
  AnalyticsReceivableOrderRow,
  AnalyticsStageRow,
  AnalyticsWorkOrderCostRow,
  AnalyticsWorkOrderRow,
  ProduccionAnalyticsRepository,
} from '../../../domain/repositories/produccion-analytics.repository';
import type { ReportPeriod } from '../../../domain/reports/report-period';
import { num, numOrNull } from './produccion-prisma.utils';
import { round2, round4 } from '../../../domain/utils/round';

/** Instantes reales (createdAt, acceptedAt…): días Lima exactos. */
function instantRange(p: ReportPeriod) {
  return { gte: startOfLimaDayInstant(p.from), lte: endOfLimaDayInstant(p.to) };
}

/**
 * Campos que pueden ser fecha sin hora (medianoche UTC) o instante (paidAt, orderedAt,
 * deliveredAt): rango amplio que cubre ambos; el caso de uso afina por día Lima.
 */
function wideRange(p: ReportPeriod) {
  return {
    gte: new Date(`${p.from}T00:00:00.000Z`),
    lte: endOfLimaDayInstant(p.to),
  };
}

const iso = (d: Date | null | undefined): string | null =>
  d ? d.toISOString() : null;

const SALES_LINE_SELECT = {
  quantity: true,
  unitPrice: true,
  discountPercent: true,
  furnitureId: true,
  furniture: {
    select: { code: true, name: true, category: true, isCustom: true },
  },
} satisfies Prisma.ProduccionQuotationLineSelect;

type SalesLineRow = Prisma.ProduccionQuotationLineGetPayload<{
  select: typeof SALES_LINE_SELECT;
}>;

function mapSalesLine(l: SalesLineRow) {
  return {
    furnitureId: l.furnitureId,
    furnitureCode: l.furniture.code,
    furnitureName: l.furniture.name,
    furnitureCategory: l.furniture.category ?? '',
    furnitureIsCustom: l.furniture.isCustom,
    quantity: num(l.quantity),
    unitPrice: num(l.unitPrice),
    discountPercent: numOrNull(l.discountPercent),
  };
}

const QUOTATION_SELECT = {
  id: true,
  code: true,
  status: true,
  clientId: true,
  client: { select: { fullName: true } },
  currency: true,
  exchangeRate: true,
  discountAmount: true,
  igvEnabled: true,
  igvPercent: true,
  validUntil: true,
  sentAt: true,
  acceptedAt: true,
  rejectedAt: true,
  rejectionReason: true,
  createdAt: true,
  lines: { select: SALES_LINE_SELECT },
} satisfies Prisma.ProduccionQuotationSelect;

type QuotationRow = Prisma.ProduccionQuotationGetPayload<{
  select: typeof QUOTATION_SELECT;
}>;

function mapQuotation(q: QuotationRow): AnalyticsQuotationRow {
  return {
    id: q.id,
    code: q.code,
    status: q.status,
    clientId: q.clientId,
    clientName: q.client.fullName,
    currency: q.currency,
    exchangeRate: numOrNull(q.exchangeRate),
    discountAmount: num(q.discountAmount),
    igvEnabled: q.igvEnabled,
    igvPercent: num(q.igvPercent),
    validUntil: iso(q.validUntil),
    sentAt: iso(q.sentAt),
    acceptedAt: iso(q.acceptedAt),
    rejectedAt: iso(q.rejectedAt),
    rejectionReason: q.rejectionReason,
    createdAt: q.createdAt.toISOString(),
    lines: q.lines.map(mapSalesLine),
  };
}

const WORK_ORDER_SELECT = {
  id: true,
  code: true,
  status: true,
  kind: true,
  client: { select: { fullName: true } },
  order: { select: { code: true } },
  currentStageKey: true,
  progressPercent: true,
  dueAt: true,
  scheduledEnd: true,
  startedAt: true,
  completedAt: true,
} satisfies Prisma.ProduccionWorkOrderSelect;

type WorkOrderRow = Prisma.ProduccionWorkOrderGetPayload<{
  select: typeof WORK_ORDER_SELECT;
}>;

function mapWorkOrder(w: WorkOrderRow): AnalyticsWorkOrderRow {
  return {
    id: w.id,
    code: w.code,
    status: w.status,
    kind: w.kind,
    clientName: w.client?.fullName ?? null,
    orderCode: w.order?.code ?? null,
    currentStageKey: w.currentStageKey,
    progressPercent: num(w.progressPercent),
    dueAt: iso(w.dueAt),
    scheduledEnd: iso(w.scheduledEnd),
    startedAt: iso(w.startedAt),
    completedAt: iso(w.completedAt),
  };
}

const WO_ACTIVITY_TITLES: Record<string, string> = {
  PENDING: 'OT pendiente',
  IN_PROGRESS: 'OT en proceso',
  COMPLETED: 'OT completada',
  CANCELLED: 'OT cancelada',
};
const DELIVERY_ACTIVITY_TITLES: Record<string, string> = {
  SCHEDULED: 'Entrega programada',
  DELIVERED: 'Entrega realizada',
  CANCELLED: 'Entrega cancelada',
};
const PAYMENT_ACTIVITY_TITLES: Record<string, string> = {
  DEPOSIT: 'Adelanto registrado',
  PARTIAL: 'Pago parcial registrado',
  BALANCE: 'Saldo cobrado',
  REFUND: 'Devolución registrada',
};
const MOVEMENT_SOURCE_TITLES: Record<string, string> = {
  PURCHASE_RECEIPT: 'Recepción de OC',
  WORK_ORDER: 'Salida a OT',
  RETURN: 'Devolución de materiales',
  ADJUSTMENT: 'Ajuste de stock',
};
const MOVEMENT_TYPE_TITLES: Record<string, string> = {
  IN: 'Ingreso de materiales',
  OUT: 'Salida de materiales',
  ADJUST: 'Ajuste de stock',
};

@Injectable()
export class ProduccionAnalyticsPrismaRepository implements ProduccionAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async quotationsWithEvents(
    applicationId: string,
    period: ReportPeriod,
    events: AnalyticsQuotationEvent[],
  ): Promise<AnalyticsQuotationRow[]> {
    const range = wideRange(period);
    const or: Prisma.ProduccionQuotationWhereInput[] = [];
    if (events.includes('sent')) or.push({ sentAt: range });
    if (events.includes('accepted')) or.push({ acceptedAt: range });
    if (events.includes('rejected')) or.push({ rejectedAt: range });
    if (!or.length) return [];
    const rows = await this.prisma.produccionQuotation.findMany({
      where: { applicationId, OR: or },
      select: QUOTATION_SELECT,
    });
    return rows.map(mapQuotation);
  }

  async openQuotations(applicationId: string) {
    const rows = await this.prisma.produccionQuotation.findMany({
      where: { applicationId, status: { in: ['DRAFT', 'SENT'] } },
      select: QUOTATION_SELECT,
    });
    return rows.map(mapQuotation);
  }

  async receivableOrders(
    applicationId: string,
  ): Promise<AnalyticsReceivableOrderRow[]> {
    // Pedidos abiertos + DELIVERED con saldo (los DELIVERED pagados se descartan antes
    // de cargar líneas: crecen sin límite con el historial).
    const deliveredWithBalance =
      await this.deliveredOrderIdsWithBalance(applicationId);
    const where: Prisma.ProduccionOrderWhereInput = {
      applicationId,
      OR: [
        { status: { notIn: ['CANCELLED', 'DELIVERED'] } },
        { id: { in: deliveredWithBalance } },
      ],
    };
    const [rows, payments] = await Promise.all([
      this.prisma.produccionOrder.findMany({
        where,
        select: {
          id: true,
          code: true,
          status: true,
          clientId: true,
          client: { select: { fullName: true } },
          currency: true,
          exchangeRate: true,
          discountAmount: true,
          igvEnabled: true,
          igvPercent: true,
          orderedAt: true,
          promisedDeliveryAt: true,
          lines: {
            select: { quantity: true, unitPrice: true, discountPercent: true },
          },
        },
      }),
      this.prisma.produccionOrderPayment.groupBy({
        by: ['orderId', 'kind'],
        where: { applicationId, status: 'PAID', order: where },
        _sum: { amount: true },
      }),
    ]);
    const byOrder = new Map<
      string,
      { kind: string; amount: number; status: string }[]
    >();
    for (const p of payments) {
      const list = byOrder.get(p.orderId) ?? [];
      list.push({ kind: p.kind, amount: num(p._sum.amount), status: 'PAID' });
      byOrder.set(p.orderId, list);
    }
    return rows.map((o) => ({
      id: o.id,
      code: o.code,
      status: o.status,
      clientId: o.clientId,
      clientName: o.client.fullName,
      currency: o.currency,
      exchangeRate: numOrNull(o.exchangeRate),
      discountAmount: num(o.discountAmount),
      igvEnabled: o.igvEnabled,
      igvPercent: num(o.igvPercent),
      orderedAt: o.orderedAt.toISOString(),
      promisedDeliveryAt: iso(o.promisedDeliveryAt),
      lines: o.lines.map((l) => ({
        quantity: num(l.quantity),
        unitPrice: num(l.unitPrice),
        discountPercent: numOrNull(l.discountPercent),
      })),
      payments: byOrder.get(o.id) ?? [],
    }));
  }

  /**
   * Ids de pedidos DELIVERED con saldo > 0.009. Mismo cálculo que computeDocumentTotals +
   * netPaid: total = round2((Σ qty×precio×(1−desc%) − descuento) × (1 + IGV%)), cobrado =
   * Σ pagos PAID (REFUND resta). Se resuelve en SQL porque el saldo necesita las líneas.
   */
  private async deliveredOrderIdsWithBalance(
    applicationId: string,
  ): Promise<string[]> {
    // eslint-disable-next-line no-restricted-properties -- Lectura agregada (solo SELECT), parámetros enlazados.
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT o.id
      FROM produccion_orders o
      LEFT JOIN (
        SELECT order_id,
               SUM(quantity * unit_price * (1 - COALESCE(discount_percent, 0) / 100)) AS gross
        FROM produccion_order_lines
        GROUP BY order_id
      ) l ON l.order_id = o.id
      LEFT JOIN (
        SELECT order_id,
               SUM(CASE WHEN kind = 'REFUND' THEN -amount ELSE amount END) AS paid
        FROM produccion_order_payments
        WHERE status = 'PAID'
        GROUP BY order_id
      ) p ON p.order_id = o.id
      WHERE o.application_id = ${applicationId}
        AND o.status = 'DELIVERED'
        AND ROUND(
              (COALESCE(l.gross, 0) - o.discount_amount)
              * (CASE WHEN o.igv_enabled THEN 1 + o.igv_percent / 100 ELSE 1 END),
              2
            ) - COALESCE(p.paid, 0) > 0.009`;
    return rows.map((r) => r.id);
  }

  async profitabilityOrders(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsProfitabilityOrderRow[]> {
    const range = wideRange(period);
    const rows = await this.prisma.produccionOrder.findMany({
      where: {
        applicationId,
        status: { in: ['READY', 'DELIVERED'] },
        OR: [
          { deliveries: { some: { status: 'DELIVERED', deliveredAt: range } } },
          { workOrder: { completedAt: range } },
          { updatedAt: range },
        ],
      },
      select: {
        id: true,
        code: true,
        status: true,
        workOrderId: true,
        client: { select: { fullName: true } },
        currency: true,
        exchangeRate: true,
        discountAmount: true,
        igvEnabled: true,
        igvPercent: true,
        updatedAt: true,
        workOrder: { select: { completedAt: true } },
        lines: {
          select: {
            id: true,
            ...SALES_LINE_SELECT,
            fromStock: true,
            actualUnitCost: true,
            estimatedUnitCost: true,
            estimateBackfilled: true,
          },
        },
        deliveries: {
          select: { status: true, deliveredAt: true, deliveryCost: true },
        },
      },
    });
    if (!rows.length) return [];

    const orderIds = rows.map((o) => o.id);
    const directIds = rows.flatMap((o) =>
      o.workOrderId ? [o.workOrderId] : [],
    );
    const workOrders = await this.prisma.produccionWorkOrder.findMany({
      where: {
        applicationId,
        status: { not: 'CANCELLED' },
        OR: [
          { id: { in: directIds } },
          { lines: { some: { orderLine: { orderId: { in: orderIds } } } } },
        ],
      },
      select: {
        id: true,
        code: true,
        order: { select: { id: true } },
        lines: {
          select: {
            quantity: true,
            orderLine: {
              select: { orderId: true, unitPrice: true, discountPercent: true },
            },
          },
        },
        consumptions: { select: { quantity: true, unitCost: true } },
        laborLogs: { select: { hours: true, hourlyRate: true } },
        expenses: { select: { amount: true, exchangeRate: true } },
      },
    });
    const woByOrder = new Map<string, AnalyticsWorkOrderCostRow[]>();
    for (const w of workOrders) {
      const cost: AnalyticsWorkOrderCostRow = {
        id: w.id,
        code: w.code,
        consumptions: w.consumptions.map((c) => ({
          quantity: num(c.quantity),
          unitCost: num(c.unitCost),
        })),
        laborLogs: w.laborLogs.map((l) => ({
          hours: num(l.hours),
          hourlyRate: num(l.hourlyRate),
        })),
        expenses: w.expenses.map((e) => ({
          amount: num(e.amount),
          exchangeRate: numOrNull(e.exchangeRate),
        })),
        owners: [],
      };
      const owners = w.lines.flatMap((l) =>
        l.orderLine
          ? [
              {
                orderId: l.orderLine.orderId,
                quantity: num(l.quantity),
                net:
                  num(l.quantity) *
                  num(l.orderLine.unitPrice) *
                  (1 - num(l.orderLine.discountPercent) / 100),
              },
            ]
          : [],
      );
      if (w.order?.id && !owners.some((x) => x.orderId === w.order!.id))
        owners.push({ orderId: w.order.id, net: 0, quantity: 0 });
      cost.owners = owners;
      for (const id of new Set(owners.map((x) => x.orderId))) {
        const list = woByOrder.get(id) ?? [];
        list.push(cost);
        woByOrder.set(id, list);
      }
    }

    return rows.map((o) => ({
      id: o.id,
      code: o.code,
      status: o.status,
      clientName: o.client.fullName,
      currency: o.currency,
      exchangeRate: numOrNull(o.exchangeRate),
      discountAmount: num(o.discountAmount),
      igvEnabled: o.igvEnabled,
      igvPercent: num(o.igvPercent),
      updatedAt: o.updatedAt.toISOString(),
      workOrderCompletedAt: iso(o.workOrder?.completedAt),
      lines: o.lines.map((l) => ({
        id: l.id,
        ...mapSalesLine(l),
        fromStock: l.fromStock,
        actualUnitCost: numOrNull(l.actualUnitCost),
        estimatedUnitCost: numOrNull(l.estimatedUnitCost),
        estimateBackfilled: l.estimateBackfilled,
      })),
      deliveries: o.deliveries.map((d) => ({
        status: d.status,
        deliveredAt: iso(d.deliveredAt),
        deliveryCost: numOrNull(d.deliveryCost),
      })),
      workOrders: woByOrder.get(o.id) ?? [],
    }));
  }

  async paidPayments(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsPaymentRow[]> {
    const rows = await this.prisma.produccionOrderPayment.findMany({
      where: { applicationId, status: 'PAID', paidAt: wideRange(period) },
      select: {
        orderId: true,
        kind: true,
        amount: true,
        currency: true,
        paidAt: true,
        order: {
          select: { code: true, client: { select: { fullName: true } } },
        },
      },
    });
    return rows.map((p) => ({
      orderId: p.orderId,
      orderCode: p.order.code,
      clientName: p.order.client.fullName,
      kind: p.kind,
      amount: num(p.amount),
      currency: p.currency,
      paidAt: p.paidAt.toISOString(),
    }));
  }

  async completedWorkOrders(applicationId: string, period: ReportPeriod) {
    const rows = await this.prisma.produccionWorkOrder.findMany({
      where: {
        applicationId,
        status: 'COMPLETED',
        completedAt: instantRange(period),
      },
      select: WORK_ORDER_SELECT,
    });
    return rows.map(mapWorkOrder);
  }

  async completedStages(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsStageRow[]> {
    const rows = await this.prisma.produccionWorkOrderStage.findMany({
      where: {
        workOrder: { applicationId },
        status: 'DONE',
        startedAt: { not: null },
        completedAt: instantRange(period),
      },
      select: {
        stageKey: true,
        label: true,
        startedAt: true,
        completedAt: true,
      },
    });
    return rows.map((s) => ({
      stageKey: s.stageKey,
      label: s.label,
      startedAt: s.startedAt!.toISOString(),
      completedAt: s.completedAt!.toISOString(),
    }));
  }

  async openWorkOrders(applicationId: string) {
    const rows = await this.prisma.produccionWorkOrder.findMany({
      where: { applicationId, status: { in: ['PENDING', 'IN_PROGRESS'] } },
      select: WORK_ORDER_SELECT,
    });
    return rows.map(mapWorkOrder);
  }

  async openWorkOrderMaterialNeeds(
    applicationId: string,
  ): Promise<AnalyticsMaterialNeeds> {
    const workOrder = {
      applicationId,
      status: { in: ['PENDING', 'IN_PROGRESS'] },
    };
    const [lines, consumptions] = await Promise.all([
      this.prisma.produccionWorkOrderMaterialLine.groupBy({
        by: ['workOrderId', 'materialId'],
        where: { workOrder, materialId: { not: null } },
        _sum: { plannedQty: true },
      }),
      this.prisma.produccionWorkOrderMaterialConsumption.groupBy({
        by: ['workOrderId', 'materialId'],
        where: { workOrder },
        _sum: { quantity: true },
      }),
    ]);
    return {
      lines: lines.flatMap((l) =>
        l.materialId
          ? [
              {
                workOrderId: l.workOrderId,
                materialId: l.materialId,
                plannedQty: num(l._sum.plannedQty),
              },
            ]
          : [],
      ),
      consumptions: consumptions.map((c) => ({
        workOrderId: c.workOrderId,
        materialId: c.materialId,
        quantity: num(c._sum.quantity),
      })),
    };
  }

  async materials(applicationId: string): Promise<AnalyticsMaterialRow[]> {
    const rows = await this.prisma.produccionMaterial.findMany({
      where: { applicationId },
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
        unit: true,
        isActive: true,
        currentStock: true,
        minStockQty: true,
        avgUnitCost: true,
      },
    });
    return rows.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      category: m.category,
      unit: m.unit,
      isActive: m.isActive,
      currentStock: num(m.currentStock),
      minStockQty: num(m.minStockQty),
      avgUnitCost: num(m.avgUnitCost),
    }));
  }

  async workOrderConsumptionByMaterial(
    applicationId: string,
    period: ReportPeriod,
  ) {
    const group = (movementType: 'OUT' | 'IN', sourceType: string) =>
      this.prisma.produccionStockMovement.groupBy({
        by: ['materialId'],
        where: {
          material: { applicationId },
          movementType,
          sourceType,
          createdAt: instantRange(period),
        },
        _sum: { quantity: true, totalCost: true },
      });
    // Consumo neto: salidas a OT menos devoluciones de OT (RETURN) del periodo.
    const [outs, returns] = await Promise.all([
      group('OUT', 'WORK_ORDER'),
      group('IN', 'RETURN'),
    ]);
    const net = new Map<string, { quantity: number; totalCost: number }>();
    for (const r of outs)
      net.set(r.materialId, {
        quantity: num(r._sum.quantity),
        totalCost: num(r._sum.totalCost),
      });
    for (const r of returns) {
      const cur = net.get(r.materialId) ?? { quantity: 0, totalCost: 0 };
      cur.quantity -= num(r._sum.quantity);
      cur.totalCost -= num(r._sum.totalCost);
      net.set(r.materialId, cur);
    }
    return [...net.entries()]
      .filter(([, v]) => v.quantity > 0)
      .map(([materialId, v]) => ({
        materialId,
        quantity: round4(v.quantity),
        totalCost: round2(v.totalCost),
      }));
  }

  async purchaseReceipts(
    applicationId: string,
    period: ReportPeriod,
  ): Promise<AnalyticsReceiptRow[]> {
    const rows = await this.prisma.produccionStockMovement.findMany({
      where: {
        material: { applicationId },
        sourceType: 'PURCHASE_RECEIPT',
        sourceId: { not: null },
        createdAt: instantRange(period),
      },
      select: {
        sourceId: true,
        materialId: true,
        quantity: true,
        unitCost: true,
        totalCost: true,
        createdAt: true,
      },
    });
    return rows.map((r) => ({
      purchaseOrderId: r.sourceId!,
      materialId: r.materialId,
      quantity: num(r.quantity),
      unitCost: num(r.unitCost),
      totalCost: num(r.totalCost),
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async purchaseOrders(
    applicationId: string,
    filter: { ids?: string[]; statuses?: string[] },
  ): Promise<AnalyticsPurchaseOrderRow[]> {
    const rows = await this.prisma.produccionPurchaseOrder.findMany({
      where: {
        applicationId,
        ...(filter.ids ? { id: { in: filter.ids } } : {}),
        ...(filter.statuses ? { status: { in: filter.statuses } } : {}),
      },
      select: {
        id: true,
        code: true,
        status: true,
        supplierId: true,
        supplier: { select: { companyName: true } },
        currency: true,
        exchangeRate: true,
        igvEnabled: true,
        orderedAt: true,
        expectedAt: true,
        lines: {
          select: {
            id: true,
            materialId: true,
            quantityOrdered: true,
            quantityReceived: true,
            unitPrice: true,
          },
          orderBy: { id: 'asc' },
        },
      },
    });
    return rows.map((p) => ({
      id: p.id,
      code: p.code,
      status: p.status,
      supplierId: p.supplierId,
      supplierName: p.supplier.companyName,
      currency: p.currency,
      exchangeRate: numOrNull(p.exchangeRate),
      igvEnabled: p.igvEnabled,
      orderedAt: p.orderedAt.toISOString(),
      expectedAt: iso(p.expectedAt),
      lines: p.lines.map((l) => ({
        id: l.id,
        materialId: l.materialId,
        quantityOrdered: num(l.quantityOrdered),
        quantityReceived: num(l.quantityReceived),
        unitPrice: num(l.unitPrice),
      })),
    }));
  }

  async purchaseOrderStatusCounts(applicationId: string) {
    const rows = await this.prisma.produccionPurchaseOrder.groupBy({
      by: ['status'],
      where: { applicationId },
      _count: { _all: true },
    });
    return rows.map((r) => ({ status: r.status, count: r._count._all }));
  }

  async scheduledDeliveriesUntil(
    applicationId: string,
    untilIso: string,
  ): Promise<AnalyticsDeliveryRow[]> {
    const rows = await this.prisma.produccionDelivery.findMany({
      where: {
        applicationId,
        status: 'SCHEDULED',
        scheduledAt: { lte: endOfLimaDayInstant(untilIso) },
      },
      select: {
        id: true,
        code: true,
        orderId: true,
        deliveryType: true,
        scheduledAt: true,
        order: {
          select: { code: true, client: { select: { fullName: true } } },
        },
      },
      orderBy: { scheduledAt: 'asc' },
    });
    return rows.map((d) => ({
      id: d.id,
      code: d.code,
      orderId: d.orderId,
      orderCode: d.order.code,
      clientName: d.order.client.fullName,
      deliveryType: d.deliveryType,
      scheduledAt: iso(d.scheduledAt),
    }));
  }

  async recentActivity(
    applicationId: string,
    take: number,
  ): Promise<AnalyticsActivityItem[]> {
    const [wos, deliveries, payments, movements] = await Promise.all([
      this.prisma.produccionWorkOrder.findMany({
        where: { applicationId },
        orderBy: { updatedAt: 'desc' },
        take,
        select: {
          id: true,
          code: true,
          status: true,
          currentStageKey: true,
          updatedAt: true,
          client: { select: { fullName: true } },
        },
      }),
      this.prisma.produccionDelivery.findMany({
        where: { applicationId },
        orderBy: { updatedAt: 'desc' },
        take,
        select: {
          id: true,
          code: true,
          status: true,
          orderId: true,
          deliveredAt: true,
          updatedAt: true,
          order: {
            select: { code: true, client: { select: { fullName: true } } },
          },
        },
      }),
      this.prisma.produccionOrderPayment.findMany({
        where: { applicationId },
        orderBy: { updatedAt: 'desc' },
        take,
        select: {
          id: true,
          orderId: true,
          kind: true,
          status: true,
          amount: true,
          currency: true,
          updatedAt: true,
          order: { select: { code: true } },
        },
      }),
      this.prisma.produccionStockMovement.findMany({
        where: { material: { applicationId } },
        orderBy: { createdAt: 'desc' },
        take,
        select: {
          id: true,
          movementType: true,
          sourceType: true,
          reference: true,
          createdAt: true,
          material: { select: { id: true, code: true, name: true } },
        },
      }),
    ]);
    const items: AnalyticsActivityItem[] = [
      ...wos.map((w) => ({
        type: 'WORK_ORDER' as const,
        entityId: w.id,
        relatedId: null,
        title:
          w.status === 'IN_PROGRESS' && w.currentStageKey
            ? `OT en ${w.currentStageKey}`
            : (WO_ACTIVITY_TITLES[w.status] ?? 'Orden de trabajo'),
        detail: w.client?.fullName
          ? `${w.code} — ${w.client.fullName}`
          : w.code,
        occurredAt: w.updatedAt.toISOString(),
      })),
      ...deliveries.map((d) => ({
        type: 'DELIVERY' as const,
        entityId: d.id,
        relatedId: d.orderId,
        title: DELIVERY_ACTIVITY_TITLES[d.status] ?? 'Entrega',
        detail: `${d.code} · Pedido ${d.order.code} — ${d.order.client.fullName}`,
        occurredAt: d.updatedAt.toISOString(),
      })),
      ...payments.map((p) => ({
        type: 'PAYMENT' as const,
        entityId: p.id,
        relatedId: p.orderId,
        title:
          p.status === 'VOID'
            ? 'Pago anulado'
            : (PAYMENT_ACTIVITY_TITLES[p.kind] ?? 'Pago registrado'),
        detail: `Pedido ${p.order.code} · ${p.currency} ${num(p.amount).toFixed(2)}`,
        occurredAt: p.updatedAt.toISOString(),
      })),
      ...movements.map((m) => ({
        type: 'STOCK_MOVEMENT' as const,
        entityId: m.id,
        relatedId: m.material.id,
        title:
          MOVEMENT_SOURCE_TITLES[m.sourceType] ??
          MOVEMENT_TYPE_TITLES[m.movementType] ??
          'Movimiento de stock',
        detail: m.reference?.trim()
          ? `${m.material.name} — ${m.reference.trim()}`
          : `${m.material.name} (${m.material.code})`,
        occurredAt: m.createdAt.toISOString(),
      })),
    ];
    return items
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, take);
  }
}
