import { round4 } from '../utils/round';

export function nextWeightedAverage(
  stockQty: number,
  avgCost: number,
  inQty: number,
  inUnitCostBase: number,
): number {
  if (stockQty <= 0) return round4(inUnitCostBase);
  if (inQty <= 0) return round4(avgCost);
  return round4(
    (stockQty * avgCost + inQty * inUnitCostBase) / (stockQty + inQty),
  );
}
