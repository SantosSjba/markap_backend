import type { CostBreakdown } from './furniture-cost.calculator';
import { round2 } from '../utils/round';

export function computeWorkOrderCost(i: {
  estimated: CostBreakdown;
  consumptions: { quantity: number; unitCost: number }[];
  laborLogs: { hours: number; hourlyRate: number }[];
  expenses: { amount: number; exchangeRate: number | null }[];
}): {
  estimated: CostBreakdown;
  actual: CostBreakdown;
  deviation: CostBreakdown;
} {
  const materials = i.consumptions.reduce(
    (s, c) => s + c.quantity * c.unitCost,
    0,
  );
  const labor = i.laborLogs.reduce((s, l) => s + l.hours * l.hourlyRate, 0);
  const extras = i.expenses.reduce(
    (s, e) => s + e.amount * (e.exchangeRate ?? 1),
    0,
  );
  const actual: CostBreakdown = {
    materials: round2(materials),
    labor: round2(labor),
    extras: round2(extras),
    total: round2(materials + labor + extras),
  };
  const deviation: CostBreakdown = {
    materials: round2(actual.materials - i.estimated.materials),
    labor: round2(actual.labor - i.estimated.labor),
    extras: round2(actual.extras - i.estimated.extras),
    total: round2(actual.total - i.estimated.total),
  };
  return { estimated: i.estimated, actual, deviation };
}
