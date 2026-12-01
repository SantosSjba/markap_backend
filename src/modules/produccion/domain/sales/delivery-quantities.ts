import { round4 } from '../utils/round';

export function remainingByOrderLine(
  orderLines: { id: string; quantity: number }[],
  delivered: {
    orderLineId: string;
    quantity: number;
    status: 'SCHEDULED' | 'DELIVERED' | 'CANCELLED';
  }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of orderLines) out.set(l.id, l.quantity);
  for (const d of delivered) {
    if (d.status === 'CANCELLED' || !out.has(d.orderLineId)) continue;
    out.set(
      d.orderLineId,
      round4((out.get(d.orderLineId) as number) - d.quantity),
    );
  }
  return out;
}

export function validateDeliveryQuantities(
  remaining: Map<string, number>,
  requested: { orderLineId: string; quantity: number }[],
): string[] {
  const errors: string[] = [];
  const totals = new Map<string, number>();
  for (const r of requested) {
    if (!remaining.has(r.orderLineId)) {
      errors.push(`Línea ${r.orderLineId}: no pertenece al pedido`);
      continue;
    }
    if (!(r.quantity > 0)) {
      errors.push(
        `Línea ${r.orderLineId}: la cantidad debe ser mayor que cero`,
      );
      continue;
    }
    totals.set(r.orderLineId, (totals.get(r.orderLineId) ?? 0) + r.quantity);
  }
  for (const [id, qty] of totals) {
    const left = remaining.get(id) as number;
    if (round4(qty) > left) {
      errors.push(
        `Línea ${id}: se solicitan ${round4(qty)} pero quedan ${Math.max(0, left)} por entregar`,
      );
    }
  }
  return errors;
}
