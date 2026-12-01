import { round4 } from '../utils/round';
import { computeCommitted } from './material-requirements';

/**
 * Comprometido por material a partir de las líneas de materiales de OT activas.
 * Consumido = Σ consumos de esa OT y ese material (no se reparte por línea).
 */
export function computeCommittedByMaterial(
  lines: { workOrderId: string; materialId: string; plannedQty: number }[],
  consumptions: { workOrderId: string; materialId: string; quantity: number }[],
): Map<string, number> {
  const planned = new Map<
    string,
    { workOrderId: string; materialId: string; plannedQty: number }
  >();
  for (const l of lines) {
    const key = `${l.workOrderId}|${l.materialId}`;
    const cur = planned.get(key);
    if (cur) cur.plannedQty = round4(cur.plannedQty + l.plannedQty);
    else
      planned.set(key, {
        workOrderId: l.workOrderId,
        materialId: l.materialId,
        plannedQty: l.plannedQty,
      });
  }
  const consumed = new Map<string, number>();
  for (const c of consumptions) {
    const key = `${c.workOrderId}|${c.materialId}`;
    consumed.set(key, round4((consumed.get(key) ?? 0) + c.quantity));
  }
  return computeCommitted(
    [...planned.entries()].map(([key, p]) => ({
      materialId: p.materialId,
      plannedQty: p.plannedQty,
      consumedQty: consumed.get(key) ?? 0,
    })),
  );
}

export function withAvailability(
  currentStock: number,
  committed: number | undefined,
): { committed: number; available: number } {
  const c = committed ?? 0;
  return { committed: c, available: round4(currentStock - c) };
}
