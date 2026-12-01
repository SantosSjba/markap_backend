import {
  computePurchaseOrderStatus,
  computePurchaseOrderTotals,
  resolvePurchaseOrderCurrency,
} from './purchase-order-rules';

describe('computePurchaseOrderStatus', () => {
  it('parcial deja la OC en PARTIAL', () => {
    expect(
      computePurchaseOrderStatus([
        { quantityOrdered: 10, quantityReceived: 4 },
        { quantityOrdered: 5, quantityReceived: 0 },
      ]),
    ).toBe('PARTIAL');
  });
  it('todo recibido deja RECEIVED', () => {
    expect(
      computePurchaseOrderStatus([
        { quantityOrdered: 10, quantityReceived: 10 },
      ]),
    ).toBe('RECEIVED');
  });
  it('nada recibido sigue SENT', () => {
    expect(
      computePurchaseOrderStatus([
        { quantityOrdered: 10, quantityReceived: 0 },
      ]),
    ).toBe('SENT');
  });
});

describe('computePurchaseOrderTotals', () => {
  const lines = [
    { quantityOrdered: 2, unitPrice: 50 },
    { quantityOrdered: 1, unitPrice: 33.33 },
  ];
  it('con IGV habilitado', () => {
    expect(computePurchaseOrderTotals(lines, true, 18)).toEqual({
      subtotal: 133.33,
      igv: 24,
      total: 157.33,
    });
  });
  it('sin IGV', () => {
    expect(computePurchaseOrderTotals(lines, false, 18)).toEqual({
      subtotal: 133.33,
      igv: 0,
      total: 133.33,
    });
  });
});

describe('resolvePurchaseOrderCurrency', () => {
  it('usa la moneda del proveedor cuando no se indica', () => {
    expect(
      resolvePurchaseOrderCurrency({
        supplierDefaultCurrency: 'USD',
        baseCurrency: 'PEN',
        exchangeRate: 3.8,
      }),
    ).toEqual({ currency: 'USD', exchangeRate: 3.8, missingRate: false });
  });
  it('usa la moneda base si no hay proveedor ni moneda', () => {
    expect(resolvePurchaseOrderCurrency({ baseCurrency: 'PEN' })).toEqual({
      currency: 'PEN',
      exchangeRate: null,
      missingRate: false,
    });
  });
  it('moneda distinta de la base sin tipo de cambio es inválida', () => {
    expect(
      resolvePurchaseOrderCurrency({ currency: 'USD', baseCurrency: 'PEN' })
        .missingRate,
    ).toBe(true);
    expect(
      resolvePurchaseOrderCurrency({
        currency: 'USD',
        baseCurrency: 'PEN',
        exchangeRate: 0,
      }).missingRate,
    ).toBe(true);
  });
  it('misma moneda que la base descarta el tipo de cambio', () => {
    expect(
      resolvePurchaseOrderCurrency({
        currency: 'PEN',
        baseCurrency: 'PEN',
        exchangeRate: 3.7,
      }),
    ).toEqual({ currency: 'PEN', exchangeRate: null, missingRate: false });
  });
});
