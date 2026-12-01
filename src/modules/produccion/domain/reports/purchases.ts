import { effectiveRate } from './profitability';

/**
 * Línea de OC de una recepción. El movimiento de stock guarda la OC (`sourceId`) y el
 * material, no la línea; si el material se repite en la OC se elige la línea cuyo costo
 * base (precio × TC) coincide con el costo unitario del movimiento.
 */
export function matchReceiptLine<
  L extends { id: string; materialId: string; unitPrice: number },
>(
  receipt: { materialId: string; unitCost: number },
  po: { currency: string; exchangeRate: number | null; lines: L[] },
  baseCurrency: string,
): L | null {
  const candidates = po.lines.filter(
    (l) => l.materialId === receipt.materialId,
  );
  if (candidates.length <= 1) return candidates[0] ?? null;
  const rate = effectiveRate(po.currency, baseCurrency, po.exchangeRate) ?? 1;
  return candidates.reduce((best, l) =>
    Math.abs(l.unitPrice * rate - receipt.unitCost) <
    Math.abs(best.unitPrice * rate - receipt.unitCost)
      ? l
      : best,
  );
}
