import {
  computeDetraccion,
  computeIgvPerception,
  computeIgvRetention,
  computeRenta4taRetention,
  isRateValidOn,
} from './contabilidad-withholding.util';
import {
  CONTABILIDAD_DEFAULT_DETRACTION_RATES,
  CONTABILIDAD_DEFAULT_RETENTION_RATES,
} from '../constants/contabilidad-taxes.defaults';

describe('detracciones', () => {
  it('S/ 700.00 exactos con IGV no están sujetos (umbral: mayor a 700)', () => {
    expect(
      computeDetraccion({ totalWithIgv: 700, ratePercent: 12 }),
    ).toMatchObject({
      applies: false,
      amount: 0,
    });
  });

  it('S/ 700.01: 12% = 84 (depósito sin decimales)', () => {
    expect(
      computeDetraccion({ totalWithIgv: 700.01, ratePercent: 12 }),
    ).toMatchObject({ applies: true, amount: 84 });
  });

  it('servicio de arquitectura S/ 11,800 (con IGV) al 12% = 1,416', () => {
    expect(
      computeDetraccion({ totalWithIgv: 11800, ratePercent: 12 }).amount,
    ).toBe(1416);
  });

  it('tabla corregida: arrendamiento 10%, fabricación por encargo 10%, otros servicios empresariales 12%, construcción 4%', () => {
    const byCode = new Map(
      CONTABILIDAD_DEFAULT_DETRACTION_RATES.map((r) => [r.sunatCode, r]),
    );
    expect(byCode.get('019')?.ratePercent).toBe(10);
    expect(byCode.get('025')?.ratePercent).toBe(10);
    expect(byCode.get('022')?.ratePercent).toBe(12);
    expect(byCode.get('030')?.ratePercent).toBe(4);
    expect(byCode.get('037')?.ratePercent).toBe(12);
    expect(
      CONTABILIDAD_DEFAULT_DETRACTION_RATES.every((r) => r.minAmount === 700),
    ).toBe(true);
  });

  it('vigencia de la tasa', () => {
    expect(isRateValidOn('2026-12-01', '2004-01-01', null)).toBe(true);
    expect(isRateValidOn('2026-12-01', '2027-01-01', null)).toBe(false);
    expect(isRateValidOn('2026-12-01', null, '2026-11-30')).toBe(false);
  });
});

describe('retenciones y percepciones', () => {
  it('retención IGV 3% solo si es agente y supera S/ 700', () => {
    expect(
      computeIgvRetention({ totalWithIgv: 1180, isRetentionAgent: true })
        .amount,
    ).toBe(35.4);
    expect(
      computeIgvRetention({ totalWithIgv: 1180, isRetentionAgent: false })
        .applies,
    ).toBe(false);
    expect(
      computeIgvRetention({ totalWithIgv: 700, isRetentionAgent: true })
        .applies,
    ).toBe(false);
  });

  it('percepción 2% general, 0.5% comprador agente, 1% combustibles', () => {
    expect(
      computeIgvPerception({ totalWithIgv: 1000, isPerceptionAgent: true })
        .amount,
    ).toBe(20);
    expect(
      computeIgvPerception({
        totalWithIgv: 1000,
        isPerceptionAgent: true,
        buyerIsAgent: true,
      }).amount,
    ).toBe(5);
    expect(
      computeIgvPerception({
        totalWithIgv: 1000,
        isPerceptionAgent: true,
        isFuel: true,
      }).amount,
    ).toBe(10);
  });

  it('retención de cuarta categoría 8% (> S/ 1,500); ya no existe la "retención renta 1.5%"', () => {
    expect(computeRenta4taRetention({ grossFee: 2000 }).amount).toBe(160);
    expect(computeRenta4taRetention({ grossFee: 1500 }).applies).toBe(false);
    expect(CONTABILIDAD_DEFAULT_RETENTION_RATES.RENTA).toBe(8);
  });
});
