import { Injectable } from '@nestjs/common';
import { computeWorkOrderCost } from '../../../domain/costing/work-order-cost.calculator';
import type {
  AnalyticsQuotationRow,
  AnalyticsSalesLine,
} from '../../../domain/repositories/produccion-analytics.repository';
import {
  agingDays,
  buildAgingBuckets,
} from '../../../domain/reports/collections';
import {
  compareCurrency,
  sumByCurrency,
  type CurrencyAmount,
} from '../../../domain/reports/currency-totals';
import {
  allocateOrderToLines,
  computeOrderProfitability,
  marginPercentOf,
  workOrderShareFor,
} from '../../../domain/reports/profitability';
import { matchReceiptLine } from '../../../domain/reports/purchases';
import {
  daysBetween,
  inPeriod,
  limaDayOf,
  monthKeysBetween,
} from '../../../domain/reports/report-period';
import {
  acceptanceRate,
  isSupersededRejection,
} from '../../../domain/reports/sales-metrics';
import { BALANCE_EPSILON } from '../../../domain/sales/order-rules';
import { round2, round4 } from '../../../domain/utils/round';
import { isWorkOrderOverdue } from '../../../domain/work-orders/work-order-rules';
import {
  documentTotals,
  ProduccionReportsSupport,
  summarizeReceivables,
} from './produccion-reports.support';

const TOP_CLIENTS = 10;
const TOP_DEBTORS = 10;
const MAX_OVERDUE_ITEMS = 50;
const MAX_BELOW_MIN_ITEMS = 100;
const MAX_CONSUMPTION_ITEMS = 50;
const MAX_PENDING_PO_ITEMS = 20;
const CUSTOM_KEY = '__custom__';

function lineNet(l: {
  quantity: number;
  unitPrice: number;
  discountPercent: number | null;
}): number {
  return l.quantity * l.unitPrice * (1 - (l.discountPercent ?? 0) / 100);
}

/** subtotal / bruto: reparte el descuento global entre las líneas. */
function discountFactor(gross: number, subtotal: number): number {
  return gross > 0 ? subtotal / gross : 0;
}

function categoryOf(l: AnalyticsSalesLine): string {
  if (l.furnitureIsCustom) return 'A medida';
  return l.furnitureCategory.trim() || 'Sin categoría';
}

/** Cotización no reemplazada por otra versión (las reemplazadas no cuentan como oferta). */
function isLiveOffer(q: AnalyticsQuotationRow): boolean {
  return !(q.status === 'REJECTED' && isSupersededRejection(q.rejectionReason));
}

// ─── Ventas ─────────────────────────────────────────────────────────────────

@Injectable()
export class GetProduccionSalesReportUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute(from?: string, to?: string) {
    const ctx = await this.s.context();
    const period = this.s.period(ctx.todayIso, from, to);
    const rows = await this.s.analytics.quotationsWithEvents(
      ctx.applicationId,
      period,
      ['sent', 'accepted', 'rejected'],
    );
    const withTotals = rows.map((q) => ({ q, totals: documentTotals(q) }));

    const quoted = withTotals.filter(
      ({ q }) => isLiveOffer(q) && inPeriod(limaDayOf(q.sentAt), period),
    );
    const accepted = withTotals.filter(({ q }) =>
      inPeriod(limaDayOf(q.acceptedAt), period),
    );
    const rejected = withTotals.filter(
      ({ q }) =>
        q.status === 'REJECTED' &&
        !isSupersededRejection(q.rejectionReason) &&
        inPeriod(limaDayOf(q.rejectedAt), period),
    );
    const amountsOf = (list: typeof withTotals) =>
      sumByCurrency(
        list.map(({ q, totals }) => ({
          currency: q.currency,
          // Ventas netas: subtotal tras descuentos, sin IGV.
          amount: totals.subtotal,
        })),
      );

    const monthly = monthKeysBetween(period.from, period.to).map((month) => {
      const qm = quoted.filter(
        ({ q }) => limaDayOf(q.sentAt)!.slice(0, 7) === month,
      );
      const am = accepted.filter(
        ({ q }) => limaDayOf(q.acceptedAt)!.slice(0, 7) === month,
      );
      return {
        month,
        quotedCount: qm.length,
        acceptedCount: am.length,
        quotedByCurrency: amountsOf(qm),
        acceptedByCurrency: amountsOf(am),
      };
    });

    const clients = new Map<
      string,
      {
        clientId: string;
        clientName: string;
        quoted: typeof withTotals;
        accepted: typeof withTotals;
      }
    >();
    const clientOf = (q: AnalyticsQuotationRow) => {
      let c = clients.get(q.clientId);
      if (!c) {
        c = {
          clientId: q.clientId,
          clientName: q.clientName,
          quoted: [],
          accepted: [],
        };
        clients.set(q.clientId, c);
      }
      return c;
    };
    for (const x of quoted) clientOf(x.q).quoted.push(x);
    for (const x of accepted) clientOf(x.q).accepted.push(x);
    const byClient = [...clients.values()]
      .map((c) => ({
        clientId: c.clientId,
        clientName: c.clientName,
        quotedCount: c.quoted.length,
        acceptedCount: c.accepted.length,
        quotedByCurrency: amountsOf(c.quoted),
        acceptedByCurrency: amountsOf(c.accepted),
      }))
      .sort(
        (a, b) =>
          b.acceptedCount - a.acceptedCount ||
          b.quotedCount - a.quotedCount ||
          a.clientName.localeCompare(b.clientName),
      )
      .slice(0, TOP_CLIENTS);

    const categories = new Map<
      string,
      { quantity: number; lines: number; amounts: CurrencyAmount[] }
    >();
    for (const { q, totals } of accepted) {
      const factor = discountFactor(totals.grossSubtotal, totals.subtotal);
      for (const l of q.lines) {
        const key = categoryOf(l);
        const cur = categories.get(key) ?? {
          quantity: 0,
          lines: 0,
          amounts: [],
        };
        cur.quantity += l.quantity;
        cur.lines += 1;
        cur.amounts.push({ currency: q.currency, amount: lineNet(l) * factor });
        categories.set(key, cur);
      }
    }
    const byCategory = [...categories.entries()]
      .map(([category, c]) => ({
        category,
        quantity: round4(c.quantity),
        linesCount: c.lines,
        acceptedByCurrency: sumByCurrency(c.amounts),
      }))
      .sort(
        (a, b) =>
          b.quantity - a.quantity || a.category.localeCompare(b.category),
      );

    return {
      period,
      baseCurrency: ctx.settings.baseCurrency,
      quoted: { count: quoted.length, byCurrency: amountsOf(quoted) },
      accepted: { count: accepted.length, byCurrency: amountsOf(accepted) },
      rejected: { count: rejected.length },
      acceptanceRate: acceptanceRate(accepted.length, rejected.length),
      monthly,
      byClient,
      byCategory,
    };
  }
}

// ─── Producción ─────────────────────────────────────────────────────────────

@Injectable()
export class GetProduccionProductionReportUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute(from?: string, to?: string) {
    const ctx = await this.s.context();
    const period = this.s.period(ctx.todayIso, from, to);
    const [completed, stages, open, labels] = await Promise.all([
      this.s.analytics.completedWorkOrders(ctx.applicationId, period),
      this.s.analytics.completedStages(ctx.applicationId, period),
      this.s.analytics.openWorkOrders(ctx.applicationId),
      this.s.stageLabels(ctx.applicationId),
    ]);
    const done = completed.filter((w) =>
      inPeriod(limaDayOf(w.completedAt), period),
    );

    const completedByMonth = monthKeysBetween(period.from, period.to).map(
      (month) => ({
        month,
        count: done.filter(
          (w) => limaDayOf(w.completedAt)!.slice(0, 7) === month,
        ).length,
      }),
    );

    const days = (a: string, b: string) =>
      (Date.parse(b) - Date.parse(a)) / 86_400_000;
    const stageAcc = new Map<
      string,
      { label: string; total: number; count: number }
    >();
    for (const st of stages) {
      if (!inPeriod(limaDayOf(st.completedAt), period)) continue;
      const cur = stageAcc.get(st.stageKey) ?? {
        label: labels.get(st.stageKey) ?? st.label ?? st.stageKey,
        total: 0,
        count: 0,
      };
      cur.total += Math.max(0, days(st.startedAt, st.completedAt));
      cur.count += 1;
      stageAcc.set(st.stageKey, cur);
    }
    const order = [...labels.keys()];
    const avgDaysByStage = [...stageAcc.entries()]
      .map(([stageKey, a]) => ({
        stageKey,
        label: a.label,
        avgDays: round2(a.total / a.count),
        count: a.count,
      }))
      .sort((a, b) => {
        const ia = order.indexOf(a.stageKey);
        const ib = order.indexOf(b.stageKey);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });

    const leads = done.filter((w) => w.startedAt && w.completedAt);
    const avgLeadDays = leads.length
      ? round2(
          leads.reduce(
            (s, w) => s + Math.max(0, days(w.startedAt!, w.completedAt!)),
            0,
          ) / leads.length,
        )
      : null;

    let withDue = 0;
    let onTime = 0;
    for (const w of done) {
      const due = limaDayOf(w.dueAt ?? w.scheduledEnd);
      if (!due) continue;
      withDue += 1;
      if (limaDayOf(w.completedAt)! <= due) onTime += 1;
    }

    const overdue = open
      .filter((w) =>
        isWorkOrderOverdue(w.status, w.dueAt, w.scheduledEnd, this.s.now()),
      )
      .map((w) => {
        const dueDay = limaDayOf(w.dueAt ?? w.scheduledEnd)!;
        return {
          id: w.id,
          code: w.code,
          status: w.status,
          clientName: w.clientName,
          orderCode: w.orderCode,
          dueDay,
          daysLate: daysBetween(dueDay, ctx.todayIso),
          currentStageKey: w.currentStageKey,
          stageLabel: w.currentStageKey
            ? (labels.get(w.currentStageKey) ?? w.currentStageKey)
            : null,
          progressPercent: w.progressPercent,
        };
      })
      .sort((a, b) => b.daysLate - a.daysLate);

    return {
      period,
      completedCount: done.length,
      completedByMonth,
      avgDaysByStage,
      avgLeadDays,
      onTime: {
        withDueDate: withDue,
        onTime,
        percent: withDue ? round2((onTime / withDue) * 100) : null,
      },
      overdue: {
        count: overdue.length,
        items: overdue.slice(0, MAX_OVERDUE_ITEMS),
      },
    };
  }
}

// ─── Rentabilidad ───────────────────────────────────────────────────────────

@Injectable()
export class GetProduccionProfitabilityReportUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute(from?: string, to?: string) {
    const ctx = await this.s.context();
    const period = this.s.period(ctx.todayIso, from, to);
    const base = ctx.settings.baseCurrency;
    const rows = await this.s.analytics.profitabilityOrders(
      ctx.applicationId,
      period,
    );

    const furniture = new Map<
      string,
      {
        furnitureId: string | null;
        code: string | null;
        name: string;
        category: string;
        isCustom: boolean;
        quantity: number;
        orders: Set<string>;
        revenueBase: number;
        estimatedCost: number;
        realCost: number;
      }
    >();

    const orders = rows.flatMap((o) => {
      const completedDay = completionDay(o);
      if (!inPeriod(completedDay, period)) return [];
      const totals = documentTotals(o);
      const made = o.lines.filter((l) => !l.fromStock);
      // OT compartida por varios pedidos: a este pedido le toca su parte (por neto).
      const workOrderActualTotals = o.workOrders.map(
        (w) =>
          computeWorkOrderCost({
            estimated: { materials: 0, labor: 0, extras: 0, total: 0 },
            consumptions: w.consumptions,
            laborLogs: w.laborLogs,
            expenses: w.expenses,
          }).actual.total * workOrderShareFor(o.id, w.owners),
      );
      const estimatedCost = o.lines.reduce(
        (s, l) => s + l.quantity * (l.estimatedUnitCost ?? 0),
        0,
      );
      const r = computeOrderProfitability({
        currency: o.currency,
        baseCurrency: base,
        exchangeRate: o.exchangeRate,
        subtotal: totals.subtotal,
        estimatedCost,
        workOrderActualTotals,
        fromStockLines: o.lines
          .filter((l) => l.fromStock)
          .map((l) => ({
            quantity: l.quantity,
            actualUnitCost: l.actualUnitCost,
          })),
        deliveryCosts: o.deliveries
          .filter((d) => d.status !== 'CANCELLED')
          .map((d) => d.deliveryCost ?? 0),
      });
      const workOrdersCost = workOrderActualTotals.reduce((s, x) => s + x, 0);
      const fromStockCost = o.lines
        .filter((l) => l.fromStock)
        .reduce((s, l) => s + l.quantity * (l.actualUnitCost ?? 0), 0);

      if (r.rate !== null) {
        const alloc = allocateOrderToLines({
          rate: r.rate,
          discountFactor: discountFactor(totals.grossSubtotal, totals.subtotal),
          workOrderActualTotal: workOrdersCost,
          deliveryCostBase: r.deliveryCostBase ?? 0,
          lines: o.lines.map((l) => ({
            key: l.id,
            net: lineNet(l),
            quantity: l.quantity,
            estimatedUnitCost: l.estimatedUnitCost,
            fromStock: l.fromStock,
            actualUnitCost: l.actualUnitCost,
          })),
        });
        for (const l of o.lines) {
          const a = alloc.get(l.id)!;
          const key = l.furnitureIsCustom ? CUSTOM_KEY : l.furnitureId;
          const cur = furniture.get(key) ?? {
            furnitureId: l.furnitureIsCustom ? null : l.furnitureId,
            code: l.furnitureIsCustom ? null : l.furnitureCode,
            name: l.furnitureIsCustom ? 'Muebles a medida' : l.furnitureName,
            category: categoryOf(l),
            isCustom: l.furnitureIsCustom,
            quantity: 0,
            orders: new Set<string>(),
            revenueBase: 0,
            estimatedCost: 0,
            realCost: 0,
          };
          cur.quantity += l.quantity;
          cur.orders.add(o.id);
          cur.revenueBase += a.revenueBase;
          cur.estimatedCost += a.estimatedCost;
          cur.realCost += a.realCost;
          furniture.set(key, cur);
        }
      }

      return [
        {
          orderId: o.id,
          code: o.code,
          clientName: o.clientName,
          status: o.status,
          completedDay,
          currency: o.currency,
          exchangeRate: r.rate,
          subtotal: totals.subtotal,
          revenueBase: r.revenueBase,
          estimatedCost: r.estimatedCost,
          estimatedProfit: r.estimatedProfit,
          estimatedMarginPercent: r.estimatedMarginPercent,
          workOrdersCost: round2(workOrdersCost),
          fromStockCost: round2(fromStockCost),
          deliveryCostBase: r.deliveryCostBase,
          realCost: r.realCost,
          realProfit: r.realProfit,
          marginPercent: r.marginPercent,
          estimateBackfilled: o.lines.some((l) => l.estimateBackfilled),
          estimateMissing: made.some((l) => l.estimatedUnitCost == null),
          // Línea de stock sin costo real: el costo real del pedido queda incompleto.
          costMissing: o.lines.some(
            (l) => l.fromStock && l.actualUnitCost == null,
          ),
          missingRate: r.missingRate,
        },
      ];
    });
    orders.sort((a, b) =>
      (b.completedDay ?? '').localeCompare(a.completedDay ?? ''),
    );

    const counted = orders.filter((o) => !o.missingRate);
    const sum = (f: (o: (typeof counted)[number]) => number) =>
      counted.reduce((s, o) => s + f(o), 0);
    const revenue = sum((o) => o.revenueBase ?? 0);
    const estimated = sum((o) => o.estimatedCost);
    const real = sum((o) => o.realCost ?? 0);

    const byFurniture = [...furniture.values()]
      .map((f) => ({
        furnitureId: f.furnitureId,
        code: f.code,
        name: f.name,
        category: f.category,
        isCustom: f.isCustom,
        quantity: round4(f.quantity),
        ordersCount: f.orders.size,
        revenueBase: round2(f.revenueBase),
        estimatedCost: round2(f.estimatedCost),
        realCost: round2(f.realCost),
        realProfit: round2(f.revenueBase - f.realCost),
        marginPercent: marginPercentOf(f.revenueBase, f.realCost),
      }))
      .sort((a, b) => b.revenueBase - a.revenueBase);

    return {
      period,
      baseCurrency: base,
      orders,
      byFurniture,
      totals: {
        ordersCount: counted.length,
        excludedMissingRate: orders.length - counted.length,
        ordersWithMissingCost: counted.filter((o) => o.costMissing).length,
        revenueBase: round2(revenue),
        estimatedCost: round2(estimated),
        estimatedProfit: round2(revenue - estimated),
        estimatedMarginPercent: marginPercentOf(revenue, estimated),
        realCost: round2(real),
        realProfit: round2(revenue - real),
        marginPercent: marginPercentOf(revenue, real),
      },
    };
  }
}

/**
 * Día de término del pedido: DELIVERED → última entrega DELIVERED; READY → cierre de su OT.
 * Si falta el dato, la última actualización del pedido.
 */
function completionDay(o: {
  status: string;
  updatedAt: string;
  workOrderCompletedAt: string | null;
  deliveries: { status: string; deliveredAt: string | null }[];
}): string | null {
  if (o.status === 'DELIVERED') {
    const days = o.deliveries
      .filter((d) => d.status === 'DELIVERED')
      .map((d) => limaDayOf(d.deliveredAt))
      .filter((d): d is string => !!d)
      .sort();
    if (days.length) return days[days.length - 1];
  }
  if (o.status === 'READY' && o.workOrderCompletedAt)
    return limaDayOf(o.workOrderCompletedAt);
  return limaDayOf(o.updatedAt);
}

// ─── Cobranzas ──────────────────────────────────────────────────────────────

@Injectable()
export class GetProduccionCollectionsReportUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute(from?: string, to?: string) {
    const ctx = await this.s.context();
    const period = this.s.period(ctx.todayIso, from, to);
    const [payments, receivables] = await Promise.all([
      this.s.analytics.paidPayments(ctx.applicationId, period),
      this.s.analytics.receivableOrders(ctx.applicationId),
    ]);
    const inRange = payments.filter((p) =>
      inPeriod(limaDayOf(p.paidAt), period),
    );
    const received = inRange.filter((p) => p.kind !== 'REFUND');
    const refunds = inRange.filter((p) => p.kind === 'REFUND');

    const open = summarizeReceivables(receivables).filter(
      (r) => r.pending > BALANCE_EPSILON,
    );
    const withRef = open.map((r) => ({
      ...r,
      referenceDay:
        limaDayOf(r.row.promisedDeliveryAt) ?? limaDayOf(r.row.orderedAt)!,
    }));

    const debtors = new Map<
      string,
      {
        clientId: string;
        clientName: string;
        orders: number;
        amounts: CurrencyAmount[];
        oldestDays: number;
      }
    >();
    for (const r of withRef) {
      const cur = debtors.get(r.row.clientId) ?? {
        clientId: r.row.clientId,
        clientName: r.row.clientName,
        orders: 0,
        amounts: [],
        oldestDays: 0,
      };
      cur.orders += 1;
      cur.amounts.push({ currency: r.row.currency, amount: r.pending });
      cur.oldestDays = Math.max(
        cur.oldestDays,
        agingDays(r.referenceDay, ctx.todayIso),
      );
      debtors.set(r.row.clientId, cur);
    }
    const topDebtors = [...debtors.values()]
      .map((d) => ({
        clientId: d.clientId,
        clientName: d.clientName,
        ordersCount: d.orders,
        pendingByCurrency: sumByCurrency(d.amounts),
        oldestDays: d.oldestDays,
      }))
      .sort((a, b) =>
        compareByCurrencyAmounts(a.pendingByCurrency, b.pendingByCurrency),
      )
      .slice(0, TOP_DEBTORS);

    return {
      period,
      collected: {
        paymentsCount: inRange.length,
        byCurrency: sumByCurrency(
          inRange.map((p) => ({
            currency: p.currency,
            amount: p.kind === 'REFUND' ? -p.amount : p.amount,
          })),
        ),
        receivedByCurrency: sumByCurrency(
          received.map((p) => ({ currency: p.currency, amount: p.amount })),
        ),
        refundedByCurrency: sumByCurrency(
          refunds.map((p) => ({ currency: p.currency, amount: p.amount })),
        ),
      },
      pending: {
        ordersCount: open.length,
        byCurrency: sumByCurrency(
          open.map((r) => ({ currency: r.row.currency, amount: r.pending })),
        ),
      },
      aging: buildAgingBuckets(
        withRef.map((r) => ({
          currency: r.row.currency,
          pending: r.pending,
          referenceDay: r.referenceDay,
        })),
        ctx.todayIso,
      ),
      topDebtors,
    };
  }
}

/**
 * Orden de deudores sin sumar monedas: compara moneda por moneda (PEN, USD, EUR…),
 * de mayor a menor saldo.
 */
function compareByCurrencyAmounts(
  a: CurrencyAmount[],
  b: CurrencyAmount[],
): number {
  const currencies = [...new Set([...a, ...b].map((x) => x.currency))].sort(
    compareCurrency,
  );
  for (const c of currencies) {
    const diff =
      (b.find((x) => x.currency === c)?.amount ?? 0) -
      (a.find((x) => x.currency === c)?.amount ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// ─── Almacén ────────────────────────────────────────────────────────────────

@Injectable()
export class GetProduccionInventoryReportUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute(from?: string, to?: string) {
    const ctx = await this.s.context();
    const period = this.s.period(ctx.todayIso, from, to);
    const [materials, consumption] = await Promise.all([
      this.s.analytics.materials(ctx.applicationId),
      this.s.analytics.workOrderConsumptionByMaterial(
        ctx.applicationId,
        period,
      ),
    ]);
    const byId = new Map(materials.map((m) => [m.id, m]));

    let total = 0;
    let withStock = 0;
    const categories = new Map<string, { itemCount: number; value: number }>();
    for (const m of materials) {
      const value = m.currentStock * m.avgUnitCost;
      if (m.currentStock > 0) withStock += 1;
      total += value;
      const cat = m.category.trim() || 'Sin categoría';
      const cur = categories.get(cat) ?? { itemCount: 0, value: 0 };
      cur.itemCount += 1;
      cur.value += value;
      categories.set(cat, cur);
    }

    const below = materials
      .filter(
        (m) =>
          m.isActive && m.minStockQty > 0 && m.currentStock < m.minStockQty,
      )
      .map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        category: m.category,
        unit: m.unit,
        currentStock: m.currentStock,
        minStockQty: m.minStockQty,
        shortageQty: round4(m.minStockQty - m.currentStock),
        avgUnitCost: m.avgUnitCost,
      }))
      .sort((a, b) => b.shortageQty - a.shortageQty);

    const consumptionRows = consumption
      .map((c) => {
        const m = byId.get(c.materialId);
        const stock = m?.currentStock ?? 0;
        // Aproximación: stock promedio = (stock final + stock inicial ≈ final + consumido) / 2.
        const avgStock = stock + c.quantity / 2;
        return {
          materialId: c.materialId,
          code: m?.code ?? '',
          name: m?.name ?? '',
          unit: m?.unit ?? '',
          quantity: round4(c.quantity),
          cost: round2(c.totalCost),
          avgStockQty: round4(avgStock),
          rotation: avgStock > 0 ? round2(c.quantity / avgStock) : null,
        };
      })
      .sort((a, b) => b.cost - a.cost);

    return {
      period,
      baseCurrency: ctx.settings.baseCurrency,
      valuation: {
        totalValue: round2(total),
        materialsCount: materials.length,
        materialsWithStock: withStock,
        byCategory: [...categories.entries()]
          .map(([category, c]) => ({
            category,
            itemCount: c.itemCount,
            value: round2(c.value),
          }))
          .sort((a, b) => b.value - a.value),
      },
      belowMin: {
        count: below.length,
        items: below.slice(0, MAX_BELOW_MIN_ITEMS),
      },
      consumption: {
        totalCost: round2(consumption.reduce((s, c) => s + c.totalCost, 0)),
        materialsCount: consumptionRows.length,
        items: consumptionRows.slice(0, MAX_CONSUMPTION_ITEMS),
      },
    };
  }
}

// ─── Compras ────────────────────────────────────────────────────────────────

/** Factor IGV de la OC (los montos de OC se muestran con IGV si la OC lo aplica). */
function igvFactor(igvEnabled: boolean, igvPercent: number): number {
  return igvEnabled ? 1 + igvPercent / 100 : 1;
}

/** Σ (pedido − recibido) × precio × IGV, en la moneda de la OC. */
export function purchaseOrderPendingAmount(
  po: {
    igvEnabled: boolean;
    lines: {
      quantityOrdered: number;
      quantityReceived: number;
      unitPrice: number;
    }[];
  },
  igvPercent: number,
): number {
  return (
    po.lines.reduce(
      (s, l) =>
        s + Math.max(0, l.quantityOrdered - l.quantityReceived) * l.unitPrice,
      0,
    ) * igvFactor(po.igvEnabled, igvPercent)
  );
}

@Injectable()
export class GetProduccionPurchasesReportUseCase {
  constructor(private readonly s: ProduccionReportsSupport) {}

  async execute(from?: string, to?: string) {
    const ctx = await this.s.context();
    const period = this.s.period(ctx.todayIso, from, to);
    const igv = ctx.settings.igvPercent;
    const receipts = (
      await this.s.analytics.purchaseReceipts(ctx.applicationId, period)
    ).filter((r) => inPeriod(limaDayOf(r.createdAt), period));
    const receiptPoIds = [...new Set(receipts.map((r) => r.purchaseOrderId))];
    const [receivedPos, pendingPos] = await Promise.all([
      receiptPoIds.length
        ? this.s.analytics.purchaseOrders(ctx.applicationId, {
            ids: receiptPoIds,
          })
        : Promise.resolve([]),
      this.s.analytics.purchaseOrders(ctx.applicationId, {
        statuses: ['SENT', 'PARTIAL'],
      }),
    ]);
    const poById = new Map(receivedPos.map((p) => [p.id, p]));

    const suppliers = new Map<
      string,
      {
        supplierId: string;
        supplierName: string;
        pos: Set<string>;
        amounts: CurrencyAmount[];
        base: number;
      }
    >();
    const amounts: CurrencyAmount[] = [];
    let receivedBase = 0;
    for (const r of receipts) {
      const po = poById.get(r.purchaseOrderId);
      if (!po) continue;
      const price =
        matchReceiptLine(r, po, ctx.settings.baseCurrency)?.unitPrice ?? 0;
      const amount = r.quantity * price * igvFactor(po.igvEnabled, igv);
      amounts.push({ currency: po.currency, amount });
      receivedBase += r.totalCost;
      const cur = suppliers.get(po.supplierId) ?? {
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        pos: new Set<string>(),
        amounts: [],
        base: 0,
      };
      cur.pos.add(po.id);
      cur.amounts.push({ currency: po.currency, amount });
      cur.base += r.totalCost;
      suppliers.set(po.supplierId, cur);
    }

    const pending = pendingPos
      .map((po) => ({
        id: po.id,
        code: po.code,
        status: po.status,
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        currency: po.currency,
        expectedDay: limaDayOf(po.expectedAt),
        pendingAmount: purchaseOrderPendingAmount(po, igv),
      }))
      .filter((p) => p.pendingAmount > 0);

    return {
      period,
      baseCurrency: ctx.settings.baseCurrency,
      received: {
        receiptsCount: receipts.length,
        purchaseOrdersCount: poById.size,
        byCurrency: sumByCurrency(amounts),
        base: round2(receivedBase),
      },
      bySupplier: [...suppliers.values()]
        .map((s) => ({
          supplierId: s.supplierId,
          supplierName: s.supplierName,
          purchaseOrdersCount: s.pos.size,
          receivedByCurrency: sumByCurrency(s.amounts),
          receivedBase: round2(s.base),
        }))
        .sort((a, b) => b.receivedBase - a.receivedBase),
      pending: {
        purchaseOrdersCount: pending.length,
        byCurrency: sumByCurrency(
          pending.map((p) => ({
            currency: p.currency,
            amount: p.pendingAmount,
          })),
        ),
        items: pending
          .sort((a, b) =>
            (a.expectedDay ?? '9999').localeCompare(b.expectedDay ?? '9999'),
          )
          .slice(0, MAX_PENDING_PO_ITEMS)
          .map((p) => ({ ...p, pendingAmount: round2(p.pendingAmount) })),
      },
    };
  }
}
