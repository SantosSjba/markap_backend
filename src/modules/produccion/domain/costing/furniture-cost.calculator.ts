import { round2, round4 } from '../utils/round';

export type CostBreakdown = {
  materials: number;
  labor: number;
  extras: number;
  total: number;
};

export function computeEffectiveBomQty(
  l: {
    quantity: number;
    wastePercent: number | null;
    categoryAppliesWaste: boolean;
  },
  woodWastePercent: number,
): number {
  const waste =
    l.wastePercent ?? (l.categoryAppliesWaste ? woodWastePercent : 0);
  return round4(l.quantity * (1 + waste / 100));
}

export function computeFurnitureUnitCost(i: {
  bom: {
    quantity: number;
    wastePercent: number | null;
    categoryAppliesWaste: boolean;
    unitCost: number;
  }[];
  labor: { hours: number; hourlyRate: number }[];
  extras: { amount: number }[];
  woodWastePercent: number;
}): CostBreakdown {
  const materialsRaw = i.bom.reduce(
    (s, l) => s + computeEffectiveBomQty(l, i.woodWastePercent) * l.unitCost,
    0,
  );
  const laborRaw = i.labor.reduce((s, l) => s + l.hours * l.hourlyRate, 0);
  const extrasRaw = i.extras.reduce((s, e) => s + e.amount, 0);
  return {
    materials: round2(materialsRaw),
    labor: round2(laborRaw),
    extras: round2(extrasRaw),
    total: round2(materialsRaw + laborRaw + extrasRaw),
  };
}

export function suggestUnitPrice(
  unitCostBase: number,
  utilityPercent: number,
  exchangeRate: number | null,
): number {
  if (exchangeRate !== null && exchangeRate <= 0) {
    throw new Error('El tipo de cambio debe ser mayor que cero');
  }
  return round2(
    (unitCostBase * (1 + utilityPercent / 100)) / (exchangeRate ?? 1),
  );
}
