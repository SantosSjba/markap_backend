import { round4 } from '../utils/round';
import { isoDatePart, limaTodayIso } from './quotation-rules';

export const ORDER_NOT_PENDING_MESSAGE =
  'Solo se puede editar un pedido pendiente (antes de confirmarlo)';
export const ORDER_RATE_REQUIRED_MESSAGE =
  'Indica el tipo de cambio del pedido';
export const ORDER_CLOSED_MESSAGE =
  'El pedido ya está entregado o cancelado y no se puede modificar';
export const ORDER_CANCELLED_PAYMENT_MESSAGE =
  'El pedido está cancelado: solo se pueden registrar devoluciones';
export const ORDER_NOT_CONFIRMED_FOR_WO_MESSAGE =
  'Confirma el pedido antes de generar la OT';
export const ORDER_REFUND_PENDING_MESSAGE =
  'Registra la devolución antes de cancelar';
export const ORDER_CHANGED_MESSAGE =
  'El pedido cambió mientras se confirmaba; recarga e inténtalo de nuevo';
export const ORDER_CLOSED_FOR_DELIVERY_MESSAGE =
  'El pedido está entregado o cancelado: sus entregas ya no se pueden modificar';
export const PAYMENT_VOID_MESSAGE = 'El pago ya está anulado';
export const ORDER_CURRENCY_LOCKED_MESSAGE =
  'No se puede cambiar la moneda: el pedido ya tiene pagos';
export const DELIVERY_NOT_SCHEDULED_MESSAGE =
  'Solo se puede modificar una entrega programada';

/** Estados en los que el pedido ya no cambia. */
export const ORDER_FINAL_STATUSES = ['DELIVERED', 'CANCELLED'] as const;
export const ORDER_OPEN_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'IN_PRODUCTION',
  'READY',
] as const;
/** Estados en los que se pueden programar entregas. */
export const ORDER_DELIVERABLE_STATUSES = [
  'CONFIRMED',
  'IN_PRODUCTION',
  'READY',
] as const;

/** Margen de redondeo para saldos (S/ 0.01 no bloquea una entrega). */
export const BALANCE_EPSILON = 0.009;

/** Atrasado: fecha compromiso anterior a hoy (Lima) y el pedido sigue abierto. */
export function isOrderOverdue(
  status: string,
  promisedDeliveryAt: string | null,
  now: Date = new Date(),
): boolean {
  if ((ORDER_FINAL_STATUSES as readonly string[]).includes(status))
    return false;
  const d = isoDatePart(promisedDeliveryAt);
  return d !== null && d < limaTodayIso(now);
}

/** Entrega atrasada: programada para antes de hoy (Lima) y aún sin entregar. */
export function isDeliveryOverdue(
  status: string,
  scheduledAt: string | null,
  now: Date = new Date(),
): boolean {
  if (status !== 'SCHEDULED') return false;
  const d = isoDatePart(scheduledAt);
  return d !== null && d < limaTodayIso(now);
}

/** Cantidades por línea según el estado de las entregas. */
export function deliveryQuantitiesByLine(
  lines: { id: string; quantity: number }[],
  delivered: { orderLineId: string; quantity: number; status: string }[],
): Map<string, { delivered: number; scheduled: number; pending: number }> {
  const out = new Map<
    string,
    { delivered: number; scheduled: number; pending: number }
  >();
  for (const l of lines)
    out.set(l.id, { delivered: 0, scheduled: 0, pending: l.quantity });
  for (const d of delivered) {
    const cur = out.get(d.orderLineId);
    if (!cur) continue;
    if (d.status === 'DELIVERED')
      cur.delivered = round4(cur.delivered + d.quantity);
    if (d.status === 'SCHEDULED')
      cur.scheduled = round4(cur.scheduled + d.quantity);
  }
  for (const l of lines) {
    const cur = out.get(l.id)!;
    cur.pending = round4(
      Math.max(0, l.quantity - cur.delivered - cur.scheduled),
    );
  }
  return out;
}

/** true si todas las líneas están completas con entregas DELIVERED. */
export function isFullyDelivered(
  lines: { id: string; quantity: number }[],
  delivered: { orderLineId: string; quantity: number; status: string }[],
): boolean {
  if (!lines.length) return false;
  const q = deliveryQuantitiesByLine(lines, delivered);
  return lines.every((l) => q.get(l.id)!.delivered >= round4(l.quantity));
}

/** Cobro neto vigente (PAID; REFUND resta) sin redondeos intermedios. */
export function netPaid(
  payments: { kind: string; amount: number; status: string }[],
): number {
  return payments
    .filter((p) => p.status === 'PAID')
    .reduce((s, p) => s + (p.kind === 'REFUND' ? -p.amount : p.amount), 0);
}

export function refundExceedsMessage(currency: string, paid: number): string {
  return `La devolución no puede superar lo cobrado (${currency} ${Math.max(0, paid).toFixed(2)})`;
}
