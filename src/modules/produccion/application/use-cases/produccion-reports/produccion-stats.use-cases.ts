import { Injectable } from '@nestjs/common';
import { computeCommittedByMaterial } from '../../../domain/inventory/committed-stock';
import { sumByCurrency } from '../../../domain/reports/currency-totals';
import {
  currentMonthPeriod,
  inPeriod,
  limaDayOf,
} from '../../../domain/reports/report-period';
import {
  acceptanceRate,
  isSupersededRejection,
} from '../../../domain/reports/sales-metrics';
import {
  BALANCE_EPSILON,
  isOrderOverdue,
  ORDER_OPEN_STATUSES,
} from '../../../domain/sales/order-rules';
import { isQuotationExpired } from '../../../domain/sales/quotation-rules';
import { round2 } from '../../../domain/utils/round';
import { purchaseOrderPendingAmount } from './produccion-reports.use-cases';
import {
  documentTotals,
  ProduccionReportsSupport,
  summarizeReceivables,
} from './produccion-reports.support';

const PO_STATUSES = ['DRAFT', 'SENT', 'PARTIAL', 'RECEIVED', 'CANCELLED'];

/** KPIs de cotizaciones. Periodo (aceptadas/rechazadas) por defecto: mes en curso (Lima). */
@Injectable()
export class GetProduccionQuotationStatsUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute(from?: string, to?: string) {
    const ctx = await this.s.context();
    const period = this.s.period(
      ctx.todayIso,
      from,
      to,
      currentMonthPeriod(ctx.todayIso),
    );
    const [open, decided] = await Promise.all([
      this.s.analytics.openQuotations(ctx.applicationId),
      this.s.analytics.quotationsWithEvents(ctx.applicationId, period, [
        'accepted',
        'rejected',
      ]),
    ]);
    const now = this.s.now();
    const live = open.filter(
      (q) => !isQuotationExpired(q.status, q.validUntil, now),
    );
    const accepted = decided.filter((q) =>
      inPeriod(limaDayOf(q.acceptedAt), period),
    );
    const rejected = decided.filter(
      (q) =>
        q.status === 'REJECTED' &&
        !isSupersededRejection(q.rejectionReason) &&
        inPeriod(limaDayOf(q.rejectedAt), period),
    );
    const draft = live.filter((q) => q.status === 'DRAFT').length;
    const sent = live.filter((q) => q.status === 'SENT').length;
    return {
      period,
      draft,
      sent,
      expired: open.length - live.length,
      open: draft + sent,
      acceptedInRange: accepted.length,
      rejectedInRange: rejected.length,
      acceptanceRate: acceptanceRate(accepted.length, rejected.length),
      acceptedByCurrency: sumByCurrency(
        accepted.map((q) => ({
          currency: q.currency,
          // Ventas netas (sin IGV); la cartera sí va con IGV.
          amount: documentTotals(q).subtotal,
        })),
      ),
      portfolioByCurrency: sumByCurrency(
        live.map((q) => ({
          currency: q.currency,
          amount: documentTotals(q).total,
        })),
      ),
    };
  }
}

/** KPIs de pedidos (estado actual). */
@Injectable()
export class GetProduccionOrderStatsUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute() {
    const ctx = await this.s.context();
    const rows = summarizeReceivables(
      await this.s.analytics.receivableOrders(ctx.applicationId),
    );
    const now = this.s.now();
    const count = (status: string) =>
      rows.filter((r) => r.row.status === status).length;
    const withBalance = rows.filter((r) => r.pending > BALANCE_EPSILON);
    return {
      active: rows.filter((r) =>
        (ORDER_OPEN_STATUSES as readonly string[]).includes(r.row.status),
      ).length,
      pending: count('PENDING'),
      confirmed: count('CONFIRMED'),
      inProduction: count('IN_PRODUCTION'),
      ready: count('READY'),
      overdue: rows.filter((r) =>
        isOrderOverdue(r.row.status, r.row.promisedDeliveryAt, now),
      ).length,
      ordersWithBalance: withBalance.length,
      receivableByCurrency: sumByCurrency(
        withBalance.map((r) => ({
          currency: r.row.currency,
          amount: r.pending,
        })),
      ),
    };
  }
}

/** KPIs de órdenes de compra. */
@Injectable()
export class GetProduccionPurchaseOrderStatsUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute() {
    const ctx = await this.s.context();
    const month = currentMonthPeriod(ctx.todayIso);
    const [counts, receipts, pendingPos] = await Promise.all([
      this.s.analytics.purchaseOrderStatusCounts(ctx.applicationId),
      this.s.analytics.purchaseReceipts(ctx.applicationId, month),
      this.s.analytics.purchaseOrders(ctx.applicationId, {
        statuses: ['SENT', 'PARTIAL'],
      }),
    ]);
    const byStatus = Object.fromEntries(
      PO_STATUSES.map((st) => [
        st,
        counts.find((c) => c.status === st)?.count ?? 0,
      ]),
    ) as Record<string, number>;
    const receivedIds = new Set(
      receipts
        .filter((r) => inPeriod(limaDayOf(r.createdAt), month))
        .map((r) => r.purchaseOrderId),
    );
    return {
      month: month.from.slice(0, 7),
      total: counts.reduce((s, c) => s + c.count, 0),
      byStatus,
      open: byStatus.DRAFT + byStatus.SENT + byStatus.PARTIAL,
      receivedInMonth: receivedIds.size,
      pendingToReceiveByCurrency: sumByCurrency(
        pendingPos.map((po) => ({
          currency: po.currency,
          amount: purchaseOrderPendingAmount(po, ctx.settings.igvPercent),
        })),
      ),
    };
  }
}

/** KPIs de almacén (valorización con costo promedio, moneda base). */
@Injectable()
export class GetProduccionMaterialStatsUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute() {
    const ctx = await this.s.context();
    const [materials, needs] = await Promise.all([
      this.s.analytics.materials(ctx.applicationId),
      this.s.analytics.openWorkOrderMaterialNeeds(ctx.applicationId),
    ]);
    const committed = computeCommittedByMaterial(
      needs.lines,
      needs.consumptions,
    );
    const active = materials.filter((m) => m.isActive).length;
    const belowMin = materials.filter(
      (m) => m.isActive && m.minStockQty > 0 && m.currentStock < m.minStockQty,
    ).length;
    const value = round2(
      materials.reduce((s, m) => s + m.currentStock * m.avgUnitCost, 0),
    );
    const committedMaterials = [...committed.values()].filter(
      (q) => q > 0,
    ).length;
    return {
      baseCurrency: ctx.settings.baseCurrency,
      active,
      belowMin,
      inventoryValue: value,
      committedMaterials,
      // Nombres anteriores (compatibilidad con la pantalla actual).
      totalMaterials: materials.length,
      activeMaterials: active,
      lowStockCount: belowMin,
      totalStockValue: value,
    };
  }
}
