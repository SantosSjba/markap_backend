import { Injectable } from '@nestjs/common';
import { sumByCurrency } from '../../../domain/reports/currency-totals';
import {
  expiringQuotations,
  overdueDeliveries,
  readyOrdersWithBalance,
  workOrderShortages,
} from '../../../domain/reports/dashboard-alerts';
import {
  inPeriod,
  limaDayOf,
  limaWeekRange,
  monthKeysBetween,
  monthStartMinus,
} from '../../../domain/reports/report-period';
import { BALANCE_EPSILON } from '../../../domain/sales/order-rules';
import { isQuotationExpired } from '../../../domain/sales/quotation-rules';
import { isWorkOrderOverdue } from '../../../domain/work-orders/work-order-rules';
import {
  documentTotals,
  ProduccionReportsSupport,
  summarizeReceivables,
} from './produccion-reports.support';

const ALERT_ITEMS = 10;
const ACTIVITY_ITEMS = 10;

const alert = <T>(items: T[]) => ({
  count: items.length,
  items: items.slice(0, ALERT_ITEMS),
});

@Injectable()
export class GetProduccionDashboardUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute() {
    const ctx = await this.s.context();
    const appId = ctx.applicationId;
    const now = this.s.now();
    const week = limaWeekRange(ctx.todayIso);
    const salesPeriod = {
      from: monthStartMinus(ctx.todayIso, 11),
      to: ctx.todayIso,
    };
    const [
      openWos,
      needs,
      materials,
      receivables,
      openQuotes,
      accepted,
      deliveries,
      stages,
      activity,
    ] = await Promise.all([
      this.s.analytics.openWorkOrders(appId),
      this.s.analytics.openWorkOrderMaterialNeeds(appId),
      this.s.analytics.materials(appId),
      this.s.analytics.receivableOrders(appId),
      this.s.analytics.openQuotations(appId),
      this.s.analytics.quotationsWithEvents(appId, salesPeriod, ['accepted']),
      this.s.analytics.scheduledDeliveriesUntil(appId, week.to),
      this.s.stageOrder(appId),
      this.s.analytics.recentActivity(appId, ACTIVITY_ITEMS),
    ]);

    const orders = summarizeReceivables(receivables);
    const withBalance = orders.filter((o) => o.pending > BALANCE_EPSILON);
    const liveQuotes = openQuotes.filter(
      (q) => !isQuotationExpired(q.status, q.validUntil, now),
    );
    const belowMin = materials.filter(
      (m) => m.isActive && m.minStockQty > 0 && m.currentStock < m.minStockQty,
    );
    const deliveriesThisWeek = deliveries.filter((d) =>
      inPeriod(limaDayOf(d.scheduledAt), week),
    );

    const acceptedInRange = accepted
      .filter((q) => inPeriod(limaDayOf(q.acceptedAt), salesPeriod))
      .map((q) => ({ q, total: documentTotals(q).subtotal })); // neto sin IGV
    const monthlyAcceptedSales = monthKeysBetween(
      salesPeriod.from,
      salesPeriod.to,
    ).map((month) => {
      const list = acceptedInRange.filter(
        ({ q }) => limaDayOf(q.acceptedAt)!.slice(0, 7) === month,
      );
      return {
        month,
        count: list.length,
        byCurrency: sumByCurrency(
          list.map(({ q, total }) => ({ currency: q.currency, amount: total })),
        ),
      };
    });

    const stageCounts = new Map<string | null, number>();
    for (const w of openWos) {
      const key =
        w.status === 'IN_PROGRESS' ? (w.currentStageKey ?? null) : null;
      stageCounts.set(key, (stageCounts.get(key) ?? 0) + 1);
    }
    const workOrdersByStage = [
      { stageKey: null as string | null, label: 'Sin iniciar' },
      ...stages.map((st) => ({
        stageKey: st.stageKey,
        label: st.label,
      })),
      ...[...stageCounts.keys()]
        .filter((k) => k !== null && !stages.some((st) => st.stageKey === k))
        .map((k) => ({ stageKey: k, label: k as string })),
    ].map((st) => ({ ...st, count: stageCounts.get(st.stageKey) ?? 0 }));

    return {
      today: ctx.todayIso,
      week,
      baseCurrency: ctx.settings.baseCurrency,
      kpis: {
        activeWorkOrders: openWos.length,
        overdueWorkOrders: openWos.filter((w) =>
          isWorkOrderOverdue(w.status, w.dueAt, w.scheduledEnd, now),
        ).length,
        deliveriesThisWeek: deliveriesThisWeek.length,
        receivableByCurrency: sumByCurrency(
          withBalance.map((o) => ({
            currency: o.row.currency,
            amount: o.pending,
          })),
        ),
        openQuotations: liveQuotes.length,
        materialsBelowMin: belowMin.length,
      },
      monthlyAcceptedSales,
      workOrdersByStage,
      alerts: {
        overdueDeliveries: alert(overdueDeliveries(deliveries, ctx.todayIso)),
        readyWithBalance: alert(
          readyOrdersWithBalance(
            orders
              .filter((o) => o.row.status === 'READY')
              .map((o) => ({
                id: o.row.id,
                code: o.row.code,
                clientName: o.row.clientName,
                currency: o.row.currency,
                total: o.total,
                paid: o.paid,
              })),
          ),
        ),
        workOrderShortages: alert(
          workOrderShortages({
            workOrders: openWos.map((w) => ({ id: w.id, code: w.code })),
            lines: needs.lines,
            consumptions: needs.consumptions,
            materials,
          }),
        ),
        expiringQuotations: alert(
          expiringQuotations(
            openQuotes.map((q) => ({
              id: q.id,
              code: q.code,
              clientName: q.clientName,
              status: q.status,
              validUntil: q.validUntil,
              currency: q.currency,
              total: documentTotals(q).total,
            })),
            ctx.todayIso,
          ),
        ),
      },
      recentActivity: activity.slice(0, ACTIVITY_ITEMS),
    };
  }
}
