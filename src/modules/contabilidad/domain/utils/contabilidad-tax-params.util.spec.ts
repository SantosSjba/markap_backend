import { CONTABILIDAD_DEFAULT_TAX_TABLES } from '../constants/contabilidad-tax-parameters.defaults';
import {
  computeIgvFromBase,
  normalizeTaxRegime,
  periodReferenceDate,
  splitIgvIpm,
  taxParamsAt,
} from './contabilidad-tax-params.util';

const T = CONTABILIDAD_DEFAULT_TAX_TABLES;

describe('taxParamsAt', () => {
  it('2025: IGV 16% + IPM 2%, UIT 5,350', () => {
    const p = taxParamsAt(T, '2025-06-15');
    expect(p.igv.igvPercent).toBe(16);
    expect(p.igv.ipmPercent).toBe(2);
    expect(p.igv.totalPercent).toBe(18);
    expect(p.uit).toBe(5350);
    expect(p.uitIsProvisional).toBe(false);
  });

  it('2026: IGV 15.5% + IPM 2.5%, UIT 5,500 (Ley 32387, DS 301-2025-EF)', () => {
    const p = taxParamsAt(T, '2026-01-01');
    expect(p.igv.igvPercent).toBe(15.5);
    expect(p.igv.ipmPercent).toBe(2.5);
    expect(p.igv.totalPercent).toBe(18);
    expect(p.uit).toBe(5500);
  });

  it('31/12/2026 todavía usa la tasa 2026', () => {
    expect(taxParamsAt(T, '2026-12-31').igv.igvPercent).toBe(15.5);
  });

  it('2027: IGV 15% + IPM 3%; UIT 2027 aún no publicada → provisional 5,500', () => {
    const p = taxParamsAt(T, '2027-01-01');
    expect(p.igv.igvPercent).toBe(15);
    expect(p.igv.ipmPercent).toBe(3);
    expect(p.uit).toBe(5500);
    expect(p.uitYear).toBe(2026);
    expect(p.uitIsProvisional).toBe(true);
  });

  it('2028 y 2029+: 14.5/3.5 y 14/4', () => {
    expect(taxParamsAt(T, '2028-03-01').igv).toMatchObject({
      igvPercent: 14.5,
      ipmPercent: 3.5,
    });
    expect(taxParamsAt(T, '2031-07-01').igv).toMatchObject({
      igvPercent: 14,
      ipmPercent: 4,
    });
  });

  it('tasa reducida MYPE: 2026 = 10.5%, 2027 = 15%, 2028 = 18%', () => {
    const opts = { igvRateMode: 'REDUCED_MYPE' };
    expect(taxParamsAt(T, '2026-05-01', opts).igv.totalPercent).toBe(10.5);
    expect(taxParamsAt(T, '2027-05-01', opts).igv.totalPercent).toBe(15);
    expect(taxParamsAt(T, '2028-05-01', opts).igv.totalPercent).toBe(18);
    // La tasa general se conserva como referencia.
    expect(taxParamsAt(T, '2026-05-01', opts).standardIgv.totalPercent).toBe(
      18,
    );
  });

  it('tasa personalizada 0% se respeta (no vuelve a 18)', () => {
    const p = taxParamsAt(T, '2026-05-01', {
      igvRateMode: 'CUSTOM',
      customIgvPercent: 0,
    });
    expect(p.igv.totalPercent).toBe(0);
    expect(p.igv.igvPercent).toBe(0);
    expect(p.igv.ipmPercent).toBe(0);
    expect(computeIgvFromBase(1000, p.igv).tax).toBe(0);
  });

  it('régimen por fecha y códigos heredados', () => {
    expect(
      taxParamsAt(T, '2026-01-01', { taxRegime: 'RMT' }).regime,
    ).toMatchObject({
      reducedBracketRatePercent: 10,
      reducedBracketLimitUit: 15,
    });
    expect(normalizeTaxRegime('MYPE')).toBe('RMT');
    expect(normalizeTaxRegime('NRUS')).toBe('RER');
    expect(normalizeTaxRegime(undefined)).toBe('GENERAL');
  });
});

describe('computeIgvFromBase / splitIgvIpm', () => {
  it('base 1,000 en 2026: impuesto 180.00 = IGV 155.00 + IPM 25.00', () => {
    const p = taxParamsAt(T, '2026-03-10');
    expect(computeIgvFromBase(1000, p.igv)).toEqual({
      base: 1000,
      tax: 180,
      igvPart: 155,
      ipmPart: 25,
      total: 1180,
    });
  });

  it('base 2,500.55 en 2027: 450.10 = 375.08 + 75.02', () => {
    const p = taxParamsAt(T, '2027-03-10');
    const r = computeIgvFromBase(2500.55, p.igv);
    expect(r.tax).toBe(450.1);
    expect(r.ipmPart).toBe(75.02);
    expect(r.igvPart).toBe(375.08);
    expect(r.total).toBe(2950.65);
  });

  it('split de 180 al 16/2 = 160 + 20', () => {
    expect(splitIgvIpm(180, { igvPercent: 16, ipmPercent: 2 })).toEqual({
      igv: 160,
      ipm: 20,
    });
  });

  it('fecha de referencia del periodo = último día del mes', () => {
    expect(periodReferenceDate(2026, 2)).toBe('2026-02-28');
    expect(periodReferenceDate(2028, 2)).toBe('2028-02-29');
    expect(periodReferenceDate(2026, 12)).toBe('2026-12-31');
  });
});
