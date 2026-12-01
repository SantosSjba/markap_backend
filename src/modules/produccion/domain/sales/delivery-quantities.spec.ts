import {
  remainingByOrderLine,
  validateDeliveryQuantities,
} from './delivery-quantities';

describe('delivery-quantities', () => {
  const lines = [{ id: 'L1', quantity: 4 }];
  it('descuenta entregas no canceladas', () => {
    const rem = remainingByOrderLine(lines, [
      { orderLineId: 'L1', quantity: 2, status: 'DELIVERED' },
      { orderLineId: 'L1', quantity: 1, status: 'SCHEDULED' },
      { orderLineId: 'L1', quantity: 5, status: 'CANCELLED' },
    ]);
    expect(rem.get('L1')).toBe(1);
  });
  it('error si se pide más de lo restante', () => {
    const rem = remainingByOrderLine(lines, [
      { orderLineId: 'L1', quantity: 3, status: 'DELIVERED' },
    ]);
    expect(
      validateDeliveryQuantities(rem, [{ orderLineId: 'L1', quantity: 2 }]),
    ).toEqual(['Línea L1: se solicitan 2 pero quedan 1 por entregar']);
    expect(
      validateDeliveryQuantities(rem, [{ orderLineId: 'L1', quantity: 1 }]),
    ).toEqual([]);
  });
  it('canceladas no cuentan', () => {
    const rem = remainingByOrderLine(lines, [
      { orderLineId: 'L1', quantity: 3, status: 'CANCELLED' },
    ]);
    expect(
      validateDeliveryQuantities(rem, [{ orderLineId: 'L1', quantity: 4 }]),
    ).toEqual([]);
  });
  it('cantidad <= 0 y línea desconocida', () => {
    const rem = remainingByOrderLine(lines, []);
    expect(
      validateDeliveryQuantities(rem, [{ orderLineId: 'L1', quantity: 0 }]),
    ).toHaveLength(1);
    expect(
      validateDeliveryQuantities(rem, [{ orderLineId: 'X', quantity: 1 }]),
    ).toHaveLength(1);
  });
  it('suma solicitudes repetidas de la misma línea', () => {
    const rem = remainingByOrderLine(lines, []);
    expect(
      validateDeliveryQuantities(rem, [
        { orderLineId: 'L1', quantity: 3 },
        { orderLineId: 'L1', quantity: 2 },
      ]),
    ).toHaveLength(1);
  });
});

describe('delivery-quantities fractional', () => {
  it('entrega exacta 0.1 + 0.2 de 0.3 no da error', () => {
    const rem = remainingByOrderLine([{ id: 'L1', quantity: 0.3 }], []);
    expect(
      validateDeliveryQuantities(rem, [
        { orderLineId: 'L1', quantity: 0.1 },
        { orderLineId: 'L1', quantity: 0.2 },
      ]),
    ).toEqual([]);
  });
});
