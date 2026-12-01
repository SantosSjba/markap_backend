import { round2, round4 } from '../utils/round';
import { nextWeightedAverage } from './inventory-valuation';

export type StockMovementKind = 'IN' | 'OUT' | 'ADJUST';

export interface StockMovementPlan {
  stockAfter: number;
  avgAfter: number;
  /** Cantidad registrada en el kardex (en ADJUST es la diferencia absoluta). */
  movementQty: number;
  /** Costo unitario (base) con el que se valoriza el movimiento. */
  unitCost: number;
  totalCost: number;
  warning: string | null;
}

/** Costo unitario en moneda base (sin redondear) de una línea de OC: precio × TC si la moneda difiere de la base. */
export function receiptUnitCostBase(
  unitPrice: number,
  currency: string,
  baseCurrency: string,
  exchangeRate: number | null | undefined,
): number {
  const rate = currency !== baseCurrency ? (exchangeRate ?? 0) : 1;
  return unitPrice * rate;
}

/**
 * Calcula saldo, promedio ponderado y valorización de un movimiento.
 * Solo las entradas con costo recalculan el promedio; salidas y ajustes lo conservan.
 * Se permite stock negativo: devuelve una advertencia en lugar de fallar.
 */
export function planStockMovement(i: {
  currentStock: number;
  avgUnitCost: number;
  type: StockMovementKind;
  quantity: number;
  /** Solo IN: costo unitario en moneda base de la entrada. */
  unitCostBase?: number | null;
  materialLabel: string;
}): StockMovementPlan {
  const { currentStock, avgUnitCost, quantity } = i;
  if (i.type === 'IN') {
    const hasCost = i.unitCostBase != null;
    const avgAfter = hasCost
      ? nextWeightedAverage(
          currentStock,
          avgUnitCost,
          quantity,
          i.unitCostBase as number,
        )
      : round4(avgUnitCost);
    const rawCost = hasCost ? (i.unitCostBase as number) : avgUnitCost;
    const unitCost = round4(rawCost);
    return {
      stockAfter: round4(currentStock + quantity),
      avgAfter,
      movementQty: round4(quantity),
      unitCost,
      totalCost: round2(quantity * rawCost),
      warning: null,
    };
  }
  if (i.type === 'OUT') {
    const stockAfter = round4(currentStock - quantity);
    const unitCost = round4(avgUnitCost);
    return {
      stockAfter,
      avgAfter: unitCost,
      movementQty: round4(quantity),
      unitCost,
      totalCost: round2(quantity * unitCost),
      warning:
        stockAfter < 0
          ? `Stock insuficiente de ${i.materialLabel}: queda ${stockAfter}`
          : null,
    };
  }
  const movementQty = round4(Math.abs(quantity - currentStock));
  const unitCost = round4(avgUnitCost);
  return {
    stockAfter: round4(quantity),
    avgAfter: unitCost,
    movementQty,
    unitCost,
    totalCost: round2(movementQty * unitCost),
    warning: null,
  };
}

/** Recepción de una línea de OC: entrada valorizada al costo base de la OC. */
export function planPurchaseReceiptLine(i: {
  currentStock: number;
  avgUnitCost: number;
  quantity: number;
  unitPrice: number;
  currency: string;
  baseCurrency: string;
  exchangeRate: number | null | undefined;
}): StockMovementPlan & { costBase: number } {
  const costBase = receiptUnitCostBase(
    i.unitPrice,
    i.currency,
    i.baseCurrency,
    i.exchangeRate,
  );
  const plan = planStockMovement({
    currentStock: i.currentStock,
    avgUnitCost: i.avgUnitCost,
    type: 'IN',
    quantity: i.quantity,
    unitCostBase: costBase,
    materialLabel: '',
  });
  return { ...plan, costBase: round4(costBase) };
}
