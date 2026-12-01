import {
  CONTABILIDAD_RATE_NATURE,
  convertForeignToPen,
  formatExchangeRate,
  normalizeExchangeRatePair,
  parseExchangeRate,
  pickPublishedRate,
  rateFor,
  rateNatureForAccountType,
} from './contabilidad-multicurrency.util';

describe('Tipo de cambio', () => {
  it('se guarda con 3 decimales (SBS)', () => {
    expect(parseExchangeRate('3.7456')).toBe(3.746);
    expect(parseExchangeRate(3.7454)).toBe(3.745);
    expect(parseExchangeRate('3,752')).toBe(3.752);
    expect(formatExchangeRate(3.7)).toBe('3.700');
    expect(parseExchangeRate(0)).toBeNaN();
    expect(parseExchangeRate(-1)).toBeNaN();
    expect(parseExchangeRate('')).toBeNaN();
  });

  it('valida compra ≤ venta y ambos mayores que cero', () => {
    expect(normalizeExchangeRatePair('3.7451', '3.7529')).toEqual({
      buyRate: 3.745,
      sellRate: 3.753,
    });
    expect(() => normalizeExchangeRatePair('3.760', '3.750')).toThrow(
      'El tipo de cambio compra no puede ser mayor que el de venta.',
    );
    expect(() => normalizeExchangeRatePair('0', '3.750')).toThrow(
      'El tipo de cambio compra debe ser mayor que cero.',
    );
    expect(() => normalizeExchangeRatePair('3.7', '-1')).toThrow(
      'El tipo de cambio venta debe ser mayor que cero.',
    );
  });

  it('usa compra para activos, ventas y cobranzas; venta para pasivos, compras, pagos e IGV', () => {
    const rate = { buyRate: 3.745, sellRate: 3.752 };
    expect(rateFor(CONTABILIDAD_RATE_NATURE.ASSET, rate)).toBe(3.745);
    expect(rateFor(CONTABILIDAD_RATE_NATURE.SALE, rate)).toBe(3.745);
    expect(rateFor(CONTABILIDAD_RATE_NATURE.COLLECTION, rate)).toBe(3.745);
    expect(rateFor(CONTABILIDAD_RATE_NATURE.LIABILITY, rate)).toBe(3.752);
    expect(rateFor(CONTABILIDAD_RATE_NATURE.PURCHASE, rate)).toBe(3.752);
    expect(rateFor(CONTABILIDAD_RATE_NATURE.PAYMENT, rate)).toBe(3.752);
    expect(rateFor(CONTABILIDAD_RATE_NATURE.TAX, rate)).toBe(3.752);
    expect(rateNatureForAccountType('ASSET')).toBe('ASSET');
    expect(rateNatureForAccountType('INCOME')).toBe('SALE');
    expect(rateNatureForAccountType('EXPENSE')).toBe('PURCHASE');
    expect(rateNatureForAccountType('LIABILITY')).toBe('LIABILITY');
  });

  it('convierte con el tipo de 3 decimales (USD 100,000 × 3.752 = S/ 375,200.00)', () => {
    expect(convertForeignToPen(100000, 3.752)).toBe(375200);
    expect(convertForeignToPen(1234.56, 3.745)).toBe(4623.43);
  });

  it('respalda al último tipo publicado cuando no hay publicación ese día', () => {
    const rates = [
      { rateDate: '2026-10-29', buyRate: 3.74, sellRate: 3.748 },
      { rateDate: '2026-10-30', buyRate: 3.745, sellRate: 3.752 },
      { rateDate: '2026-11-03', buyRate: 3.75, sellRate: 3.758 },
    ];
    expect(pickPublishedRate(rates, '2026-10-30')?.rateDate).toBe('2026-10-30');
    expect(pickPublishedRate(rates, '2026-11-01')?.rateDate).toBe('2026-10-30');
    expect(pickPublishedRate(rates, '2026-11-02')?.sellRate).toBe(3.752);
    expect(pickPublishedRate(rates, '2026-10-28')).toBeNull();
  });
});
