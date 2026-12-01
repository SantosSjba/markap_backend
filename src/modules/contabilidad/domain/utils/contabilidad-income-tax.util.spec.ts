import { CONTABILIDAD_DEFAULT_REGIME_PARAMETERS } from '../constants/contabilidad-tax-parameters.defaults';
import {
  computeAdjustmentsNet,
  computeAnnualIncomeTax,
  computeMonthlyAdvancePayment,
  computeNetTaxBalance,
  computeTaxableBase,
  resolveAppliedAdvancePayments,
} from './contabilidad-income-tax.util';

const params = (regime: string) =>
  CONTABILIDAD_DEFAULT_REGIME_PARAMETERS.find((r) => r.regime === regime)!;
const UIT_2026 = 5500;

describe('computeAnnualIncomeTax', () => {
  it('Régimen general: 29.5% de 100,000 = 29,500', () => {
    expect(
      computeAnnualIncomeTax('GENERAL', 100000, UIT_2026, params('GENERAL'))
        .tax,
    ).toBe(29500);
  });

  it('RMT exactamente en 15 UIT (82,500): todo al 10% = 8,250', () => {
    const r = computeAnnualIncomeTax('RMT', 82500, UIT_2026, params('RMT'));
    expect(r.tax).toBe(8250);
    expect(r.brackets).toHaveLength(1);
  });

  it('RMT con 1 sol sobre el límite: 8,250 + 0.30 = 8,250.30', () => {
    const r = computeAnnualIncomeTax('RMT', 82501, UIT_2026, params('RMT'));
    expect(r.brackets[1]).toMatchObject({ base: 1, ratePercent: 29.5 });
    expect(r.tax).toBe(8250.3);
  });

  it('RMT con 100,000: 8,250 + 29.5% × 17,500 = 13,412.50', () => {
    expect(
      computeAnnualIncomeTax('RMT', 100000, UIT_2026, params('RMT')).tax,
    ).toBe(13412.5);
  });

  it('RER no tiene impuesto anual', () => {
    const r = computeAnnualIncomeTax('RER', 100000, UIT_2026, params('RER'));
    expect(r.tax).toBe(0);
    expect(r.hasAnnualReturn).toBe(false);
  });

  it('pérdida → impuesto 0', () => {
    expect(
      computeAnnualIncomeTax('GENERAL', -500, UIT_2026, params('GENERAL')).tax,
    ).toBe(0);
  });
});

describe('computeMonthlyAdvancePayment', () => {
  it('RMT con ingresos acumulados ≤ 300 UIT: 1% de 50,000 = 500', () => {
    const r = computeMonthlyAdvancePayment({
      regime: 'RMT',
      monthlyNetRevenue: 50000,
      ytdNetRevenue: 1650000,
      uit: UIT_2026,
      coefficient: null,
      params: params('RMT'),
    });
    expect(r).toMatchObject({
      method: 'RMT_REDUCED',
      ratePercent: 1,
      amount: 500,
    });
  });

  it('RMT que supera 300 UIT y sin coeficiente: 1.5% = 750', () => {
    const r = computeMonthlyAdvancePayment({
      regime: 'RMT',
      monthlyNetRevenue: 50000,
      ytdNetRevenue: 1650001,
      uit: UIT_2026,
      coefficient: null,
      params: params('RMT'),
    });
    expect(r).toMatchObject({
      method: 'MINIMUM_PERCENT',
      ratePercent: 1.5,
      amount: 750,
    });
  });

  it('General con coeficiente 0.0185 (> 1.5%): 1.85% de 40,000 = 740', () => {
    const r = computeMonthlyAdvancePayment({
      regime: 'GENERAL',
      monthlyNetRevenue: 40000,
      ytdNetRevenue: 40000,
      uit: UIT_2026,
      coefficient: 0.0185,
      params: params('GENERAL'),
    });
    expect(r).toMatchObject({
      method: 'COEFFICIENT',
      ratePercent: 1.85,
      amount: 740,
    });
  });

  it('General con coeficiente 0.0120 (< 1.5%): aplica 1.5% = 600', () => {
    const r = computeMonthlyAdvancePayment({
      regime: 'GENERAL',
      monthlyNetRevenue: 40000,
      ytdNetRevenue: 40000,
      uit: UIT_2026,
      coefficient: 0.012,
      params: params('GENERAL'),
    });
    expect(r).toMatchObject({ method: 'MINIMUM_PERCENT', amount: 600 });
  });

  it('General sin impuesto el año anterior: 1.5%', () => {
    expect(
      computeMonthlyAdvancePayment({
        regime: 'GENERAL',
        monthlyNetRevenue: 12345.67,
        ytdNetRevenue: 12345.67,
        uit: UIT_2026,
        coefficient: null,
        params: params('GENERAL'),
      }).amount,
    ).toBe(185.19);
  });

  it('RER: cuota definitiva 1.5% de 20,000 = 300', () => {
    expect(
      computeMonthlyAdvancePayment({
        regime: 'RER',
        monthlyNetRevenue: 20000,
        ytdNetRevenue: 20000,
        uit: UIT_2026,
        coefficient: null,
        params: params('RER'),
      }),
    ).toMatchObject({ method: 'RER_FINAL', amount: 300 });
  });
});

describe('computeNetTaxBalance', () => {
  it('impuesto 29,500 − pagos a cuenta 18,000 − retenciones sufridas 500 = 11,000', () => {
    expect(computeNetTaxBalance(29500, 500, 18000)).toBe(11000);
  });
});

describe('computeNetTaxBalance con signo', () => {
  it('pagos a cuenta mayores al impuesto → saldo a favor negativo', () => {
    expect(computeNetTaxBalance(100, 0, 126.75)).toBe(-26.75);
  });
});

describe('resolveAppliedAdvancePayments (regla única mes a mes)', () => {
  it('octubre pagado 5.00 (calculado 108.75) + diciembre sin registro (calculado 18.00) = 23.00', () => {
    const r = resolveAppliedAdvancePayments([
      { computed: 108.75, registered: 5 },
      { computed: 18, registered: null },
    ]);
    expect(r.total).toBe(23);
    expect(r.computedTotal).toBe(126.75);
    expect(r.registeredMonths).toBe(1);
    expect(r.months.map((m) => m.source)).toEqual(['REGISTERED', 'COMPUTED']);
  });

  it('registro en 0 se trata como no registrado: usa el calculado', () => {
    const r = resolveAppliedAdvancePayments([
      { computed: 108.75, registered: 0 },
    ]);
    expect(r.total).toBe(108.75);
    expect(r.registeredMonths).toBe(0);
  });

  it('caso local dic-2026: 29.5% × 5,111 = 1,507.75 − 23.00 = 1,484.75', () => {
    const annual = computeAnnualIncomeTax(
      'GENERAL',
      5111,
      UIT_2026,
      params('GENERAL'),
    );
    expect(annual.tax).toBe(1507.75);
    const applied = resolveAppliedAdvancePayments([
      { computed: 108.75, registered: 5 },
      { computed: 18, registered: null },
    ]);
    expect(computeNetTaxBalance(annual.tax, 0, applied.total)).toBe(1484.75);
  });
});

describe('ajustes tributarios', () => {
  it('resultado 5,101 + no deducibles 20 − deducciones 10 = renta neta 5,111 (ajuste neto 10)', () => {
    const adj = {
      deductibleAdjustments: 10,
      nonDeductibleAdjustments: 20,
      otherIncomeAdjustments: 0,
      otherExpenseAdjustments: 0,
    };
    expect(computeAdjustmentsNet(adj)).toBe(10);
    expect(computeTaxableBase(5101, adj)).toBe(5111);
  });
});
