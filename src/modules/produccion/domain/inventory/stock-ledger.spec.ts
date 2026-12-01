import {
  planStockMovement,
  planPurchaseReceiptLine,
  receiptUnitCostBase,
} from './stock-ledger';

describe('receiptUnitCostBase', () => {
  it('misma moneda no aplica tipo de cambio', () => {
    expect(receiptUnitCostBase(100, 'PEN', 'PEN', null)).toBe(100);
    expect(receiptUnitCostBase(100, 'PEN', 'PEN', 3.75)).toBe(100);
  });
  it('moneda distinta multiplica por el tipo de cambio', () => {
    expect(receiptUnitCostBase(34.6667, 'USD', 'PEN', 3.75)).toBeCloseTo(
      130.000125,
      6,
    );
  });
});

describe('planPurchaseReceiptLine', () => {
  it('USD TC 3.75: 5 u a 34.6667 sobre stock 10 a 100 deja promedio 110', () => {
    const r = planPurchaseReceiptLine({
      currentStock: 10,
      avgUnitCost: 100,
      quantity: 5,
      unitPrice: 34.6667,
      currency: 'USD',
      baseCurrency: 'PEN',
      exchangeRate: 3.75,
    });
    expect(r.costBase).toBe(130.0001);
    expect(r.avgAfter).toBe(110);
    expect(r.stockAfter).toBe(15);
    expect(r.totalCost).toBe(650);
    expect(r.warning).toBeNull();
  });
  it('PEN sin tipo de cambio usa el precio tal cual', () => {
    const r = planPurchaseReceiptLine({
      currentStock: 0,
      avgUnitCost: 0,
      quantity: 4,
      unitPrice: 50,
      currency: 'PEN',
      baseCurrency: 'PEN',
      exchangeRate: null,
    });
    expect(r.avgAfter).toBe(50);
    expect(r.totalCost).toBe(200);
  });
});

describe('planStockMovement', () => {
  const base = { currentStock: 10, avgUnitCost: 100, materialLabel: 'MAT-1' };
  it('OUT no cambia el promedio y valoriza al promedio', () => {
    const r = planStockMovement({ ...base, type: 'OUT', quantity: 4 });
    expect(r.stockAfter).toBe(6);
    expect(r.avgAfter).toBe(100);
    expect(r.unitCost).toBe(100);
    expect(r.totalCost).toBe(400);
    expect(r.warning).toBeNull();
  });
  it('OUT con stock insuficiente permite negativo y avisa', () => {
    const r = planStockMovement({ ...base, type: 'OUT', quantity: 13 });
    expect(r.stockAfter).toBe(-3);
    expect(r.avgAfter).toBe(100);
    expect(r.warning).toBe('Stock insuficiente de MAT-1: queda -3');
  });
  it('ADJUST fija el stock exacto y no cambia el promedio', () => {
    const r = planStockMovement({ ...base, type: 'ADJUST', quantity: 7 });
    expect(r.stockAfter).toBe(7);
    expect(r.movementQty).toBe(3);
    expect(r.avgAfter).toBe(100);
    expect(r.totalCost).toBe(300);
  });
  it('IN manual con costo base actualiza el promedio', () => {
    const r = planStockMovement({
      ...base,
      type: 'IN',
      quantity: 5,
      unitCostBase: 130,
    });
    expect(r.avgAfter).toBe(110);
    expect(r.stockAfter).toBe(15);
    expect(r.unitCost).toBe(130);
    expect(r.totalCost).toBe(650);
  });
  it('IN manual sin costo conserva el promedio', () => {
    const r = planStockMovement({ ...base, type: 'IN', quantity: 5 });
    expect(r.avgAfter).toBe(100);
    expect(r.unitCost).toBe(100);
  });
  it('IN con stock negativo toma el costo de entrada', () => {
    const r = planStockMovement({
      currentStock: -2,
      avgUnitCost: 100,
      materialLabel: 'X',
      type: 'IN',
      quantity: 5,
      unitCostBase: 130,
    });
    expect(r.avgAfter).toBe(130);
    expect(r.stockAfter).toBe(3);
  });
});
