import { round4 } from '../utils/round';

export function computeCommitted(
  lines: { materialId: string; plannedQty: number; consumedQty: number }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) {
    out.set(
      l.materialId,
      round4(
        (out.get(l.materialId) ?? 0) +
          Math.max(0, l.plannedQty - l.consumedQty),
      ),
    );
  }
  return out;
}

export function computeMaterialRequirements(
  needs: { materialId: string; qty: number }[],
  stock: Map<string, { currentStock: number; committedOther: number }>,
): {
  materialId: string;
  required: number;
  inStock: number;
  committed: number;
  shortage: number;
}[] {
  const required = new Map<string, number>();
  for (const n of needs)
    required.set(
      n.materialId,
      round4((required.get(n.materialId) ?? 0) + n.qty),
    );
  return [...required.entries()].map(([materialId, req]) => {
    const s = stock.get(materialId) ?? { currentStock: 0, committedOther: 0 };
    return {
      materialId,
      required: round4(req),
      inStock: round4(s.currentStock),
      committed: round4(s.committedOther),
      shortage: round4(Math.max(0, req - (s.currentStock - s.committedOther))),
    };
  });
}
