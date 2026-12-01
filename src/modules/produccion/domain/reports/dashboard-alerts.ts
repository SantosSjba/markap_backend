import { computeCommitted } from '../inventory/material-requirements';
import { BALANCE_EPSILON } from '../sales/order-rules';
import { round2, round4 } from '../utils/round';
import { daysBetween, limaDayOf } from './report-period';
import { addDaysToIsoDate } from '../sales/quotation-rules';

export interface DashboardDeliveryRow {
  id: string;
  code: string;
  orderId: string;
  orderCode: string;
  clientName: string;
  scheduledAt: string | null;
}

/** Entregas SCHEDULED con fecha programada anterior a hoy (Lima). */
export function overdueDeliveries(
  rows: DashboardDeliveryRow[],
  todayIso: string,
) {
  return rows
    .flatMap((r) => {
      const day = limaDayOf(r.scheduledAt);
      if (!day || day >= todayIso) return [];
      return [
        { ...r, scheduledDay: day, daysLate: daysBetween(day, todayIso) },
      ];
    })
    .sort((a, b) => b.daysLate - a.daysLate);
}

/** Pedidos READY con saldo pendiente (en su moneda). */
export function readyOrdersWithBalance(
  rows: {
    id: string;
    code: string;
    clientName: string;
    currency: string;
    total: number;
    paid: number;
  }[],
) {
  return rows.flatMap((r) => {
    const pending = r.total - r.paid;
    if (pending <= BALANCE_EPSILON) return [];
    return [
      {
        id: r.id,
        code: r.code,
        clientName: r.clientName,
        currency: r.currency,
        total: r.total,
        pending: round2(pending),
      },
    ];
  });
}

export interface ShortageMaterial {
  materialId: string;
  code: string;
  name: string;
  unit: string;
  pendingQty: number;
  availableQty: number;
  shortageQty: number;
}

/**
 * OT abiertas con faltante: por material, pendiente de la OT (planificado − consumido)
 * mayor que lo disponible para ella = stock − comprometido por las demás OT abiertas.
 */
export function workOrderShortages(i: {
  workOrders: { id: string; code: string }[];
  lines: { workOrderId: string; materialId: string; plannedQty: number }[];
  consumptions: { workOrderId: string; materialId: string; quantity: number }[];
  materials: {
    id: string;
    code: string;
    name: string;
    unit: string;
    currentStock: number;
  }[];
}): {
  workOrderId: string;
  workOrderCode: string;
  materials: ShortageMaterial[];
}[] {
  const planned = new Map<string, number>();
  for (const l of i.lines) {
    const k = `${l.workOrderId}|${l.materialId}`;
    planned.set(k, (planned.get(k) ?? 0) + l.plannedQty);
  }
  const consumed = new Map<string, number>();
  for (const c of i.consumptions) {
    const k = `${c.workOrderId}|${c.materialId}`;
    consumed.set(k, (consumed.get(k) ?? 0) + c.quantity);
  }
  const pendingByKey = new Map<string, number>();
  for (const [k, p] of planned)
    pendingByKey.set(k, round4(Math.max(0, p - (consumed.get(k) ?? 0))));
  const committed = computeCommitted(
    [...planned.entries()].map(([k, p]) => ({
      materialId: k.split('|')[1],
      plannedQty: p,
      consumedQty: consumed.get(k) ?? 0,
    })),
  );
  const materials = new Map(i.materials.map((m) => [m.id, m]));
  const out: {
    workOrderId: string;
    workOrderCode: string;
    materials: ShortageMaterial[];
  }[] = [];
  for (const wo of i.workOrders) {
    const short: ShortageMaterial[] = [];
    for (const [k, pending] of pendingByKey) {
      const [woId, materialId] = k.split('|');
      if (woId !== wo.id || pending <= 0) continue;
      const m = materials.get(materialId);
      if (!m) continue;
      const others = (committed.get(materialId) ?? 0) - pending;
      const available = round4(m.currentStock - others);
      if (pending > available)
        short.push({
          materialId,
          code: m.code,
          name: m.name,
          unit: m.unit,
          pendingQty: pending,
          availableQty: available,
          shortageQty: round4(pending - Math.max(0, available)),
        });
    }
    if (short.length)
      out.push({
        workOrderId: wo.id,
        workOrderCode: wo.code,
        materials: short,
      });
  }
  return out;
}

/** Cotizaciones SENT cuya vigencia vence entre hoy y hoy + `days` (inclusive). */
export function expiringQuotations<
  T extends { status: string; validUntil: string | null },
>(rows: T[], todayIso: string, days = 7): (T & { daysLeft: number })[] {
  const limit = addDaysToIsoDate(todayIso, days);
  return rows
    .flatMap((r) => {
      if (r.status !== 'SENT') return [];
      const day = limaDayOf(r.validUntil);
      if (!day || day < todayIso || day > limit) return [];
      return [{ ...r, daysLeft: daysBetween(todayIso, day) }];
    })
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
