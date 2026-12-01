import { computeWorkOrderCost } from './work-order-cost.calculator';

describe('computeWorkOrderCost', () => {
  it('calcula real y desviación', () => {
    const r = computeWorkOrderCost({
      estimated: { materials: 350, labor: 130, extras: 20, total: 500 },
      consumptions: [
        { quantity: 2.5, unitCost: 150 },
        { quantity: 8, unitCost: 2.5 },
      ],
      laborLogs: [
        { hours: 7, hourlyRate: 15 },
        { hours: 2, hourlyRate: 20 },
      ],
      expenses: [
        { amount: 30, exchangeRate: null },
        { amount: 10, exchangeRate: 3.75 },
      ],
    });
    expect(r.actual).toEqual({
      materials: 395,
      labor: 145,
      extras: 67.5,
      total: 607.5,
    });
    expect(r.deviation).toEqual({
      materials: 45,
      labor: 15,
      extras: 47.5,
      total: 107.5,
    });
    expect(r.estimated.total).toBe(500);
  });
});
