import {
  addDaysToIsoDate,
  formatDimensionsText,
  isQuotationExpired,
  limaTodayIso,
  quotationBaseCode,
  quotationViewStatus,
  salesLineSubtotal,
} from './quotation-rules';

describe('quotation-rules', () => {
  it('limaTodayIso usa la fecha de America/Lima (UTC-5)', () => {
    expect(limaTodayIso(new Date('2026-11-23T04:59:00Z'))).toBe('2026-11-22');
    expect(limaTodayIso(new Date('2026-11-23T05:00:00Z'))).toBe('2026-11-23');
  });

  it('addDaysToIsoDate suma días calendario', () => {
    expect(addDaysToIsoDate('2026-11-23', 15)).toBe('2026-12-08');
    expect(addDaysToIsoDate('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('EXPIRED solo cuando está SENT y validUntil < hoy (Lima)', () => {
    const now = new Date('2026-11-23T15:00:00Z');
    expect(isQuotationExpired('SENT', '2026-11-22T00:00:00.000Z', now)).toBe(
      true,
    );
    expect(isQuotationExpired('SENT', '2026-11-23T00:00:00.000Z', now)).toBe(
      false,
    );
    expect(isQuotationExpired('DRAFT', '2026-11-01T00:00:00.000Z', now)).toBe(
      false,
    );
    expect(
      isQuotationExpired('ACCEPTED', '2026-11-01T00:00:00.000Z', now),
    ).toBe(false);
    expect(isQuotationExpired('SENT', null, now)).toBe(false);
    expect(quotationViewStatus('SENT', '2026-11-22T00:00:00.000Z', now)).toBe(
      'EXPIRED',
    );
    expect(quotationViewStatus('SENT', '2026-11-30T00:00:00.000Z', now)).toBe(
      'SENT',
    );
  });

  it('quotationBaseCode quita el sufijo -Vn', () => {
    expect(quotationBaseCode('COT-2026-QUISPE-0012')).toBe(
      'COT-2026-QUISPE-0012',
    );
    expect(quotationBaseCode('COT-2026-QUISPE-0012-V3')).toBe(
      'COT-2026-QUISPE-0012',
    );
  });

  it('formatDimensionsText arma ancho×prof×alto cm', () => {
    expect(formatDimensionsText(180, 90, 75)).toBe('180×90×75 cm');
    expect(formatDimensionsText(null, null, null)).toBeNull();
    expect(formatDimensionsText(120, null, 80)).toBe('120×—×80 cm');
  });

  it('salesLineSubtotal aplica el descuento de línea', () => {
    expect(
      salesLineSubtotal({ quantity: 2, unitPrice: 100, discountPercent: 10 }),
    ).toBe(180);
    expect(
      salesLineSubtotal({
        quantity: 3,
        unitPrice: 33.333,
        discountPercent: null,
      }),
    ).toBe(100);
  });
});
