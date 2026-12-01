import {
  CONTABILIDAD_TAX_REGIME,
  type ContabilidadRegimeParameterRow,
} from '../constants/contabilidad-tax-parameters.defaults';
import { roundPenAmount } from './contabilidad-journal-amounts';
import { normalizeTaxRegime } from './contabilidad-tax-params.util';

export interface IncomeTaxAdjustmentAmounts {
  deductibleAdjustments: number;
  nonDeductibleAdjustments: number;
  otherIncomeAdjustments: number;
  otherExpenseAdjustments: number;
}

export function computeTaxableBase(
  netIncome: number,
  adjustments: IncomeTaxAdjustmentAmounts,
): number {
  const base =
    netIncome -
    adjustments.deductibleAdjustments +
    adjustments.nonDeductibleAdjustments +
    adjustments.otherIncomeAdjustments -
    adjustments.otherExpenseAdjustments;
  return roundPenAmount(base);
}

export interface IncomeTaxBracketDto {
  label: string;
  base: number;
  ratePercent: number;
  tax: number;
}

export interface AnnualIncomeTaxResult {
  regime: string;
  taxableBase: number;
  tax: number;
  /** Tasa efectiva (tax / base) en %, 2 decimales. */
  effectiveRatePercent: number;
  brackets: IncomeTaxBracketDto[];
  /** RER no tiene regularización anual: su cuota mensual es definitiva. */
  hasAnnualReturn: boolean;
}

/**
 * Impuesto a la renta anual por régimen.
 * - GENERAL: 29.5% de la renta neta imponible.
 * - RMT: 10% hasta 15 UIT de renta neta; 29.5% por el exceso.
 * - RER: sin impuesto anual (cuota mensual de 1.5% definitiva) → 0.
 */
export function computeAnnualIncomeTax(
  regimeCode: string | null | undefined,
  taxableBase: number,
  uit: number,
  params: ContabilidadRegimeParameterRow,
): AnnualIncomeTaxResult {
  const regime = normalizeTaxRegime(regimeCode);
  const base = roundPenAmount(taxableBase);
  if (regime === CONTABILIDAD_TAX_REGIME.RER || !params.hasAnnualReturn) {
    return {
      regime,
      taxableBase: base,
      tax: 0,
      effectiveRatePercent: 0,
      brackets: [],
      hasAnnualReturn: false,
    };
  }
  if (base <= 0) {
    return {
      regime,
      taxableBase: base,
      tax: 0,
      effectiveRatePercent: 0,
      brackets: [],
      hasAnnualReturn: true,
    };
  }
  const generalRate = params.annualRatePercent ?? 29.5;
  const brackets: IncomeTaxBracketDto[] = [];
  if (
    regime === CONTABILIDAD_TAX_REGIME.RMT &&
    params.reducedBracketRatePercent !== null &&
    params.reducedBracketLimitUit !== null
  ) {
    const limit = roundPenAmount(params.reducedBracketLimitUit * uit);
    const first = Math.min(base, limit);
    const excess = roundPenAmount(Math.max(0, base - limit));
    brackets.push({
      label: `Hasta ${params.reducedBracketLimitUit} UIT`,
      base: roundPenAmount(first),
      ratePercent: params.reducedBracketRatePercent,
      tax: roundPenAmount((first * params.reducedBracketRatePercent) / 100),
    });
    if (excess > 0) {
      brackets.push({
        label: `Exceso de ${params.reducedBracketLimitUit} UIT`,
        base: excess,
        ratePercent: generalRate,
        tax: roundPenAmount((excess * generalRate) / 100),
      });
    }
  } else {
    brackets.push({
      label: 'Renta neta imponible',
      base,
      ratePercent: generalRate,
      tax: roundPenAmount((base * generalRate) / 100),
    });
  }
  const tax = roundPenAmount(brackets.reduce((s, b) => s + b.tax, 0));
  return {
    regime,
    taxableBase: base,
    tax,
    effectiveRatePercent: roundPenAmount((tax / base) * 100),
    brackets,
    hasAnnualReturn: true,
  };
}

/** Compatibilidad: impuesto del régimen general a una tasa dada (sin tramos). */
export function computeEstimatedIncomeTax(
  taxableBase: number,
  ratePercent: number,
): number {
  if (taxableBase <= 0) return 0;
  return roundPenAmount(taxableBase * (ratePercent / 100));
}

export const CONTABILIDAD_ADVANCE_METHOD = {
  RMT_REDUCED: 'RMT_REDUCED',
  COEFFICIENT: 'COEFFICIENT',
  MINIMUM_PERCENT: 'MINIMUM_PERCENT',
  RER_FINAL: 'RER_FINAL',
} as const;

export const CONTABILIDAD_ADVANCE_METHOD_LABELS: Record<string, string> = {
  RMT_REDUCED: 'RMT: 1% de los ingresos netos del mes',
  COEFFICIENT: 'Coeficiente (mayor que 1.5%)',
  MINIMUM_PERCENT: '1.5% de los ingresos netos del mes',
  RER_FINAL: 'RER: cuota mensual definitiva de 1.5%',
};

export interface MonthlyAdvanceInput {
  regime: string | null | undefined;
  /** Ingresos netos del mes (base del pago a cuenta). */
  monthlyNetRevenue: number;
  /** Ingresos netos acumulados del ejercicio hasta el mes, inclusive. */
  ytdNetRevenue: number;
  uit: number;
  /**
   * Coeficiente (ratio, p. ej. 0.0185) del art. 85 LIR. Nulo cuando no hubo
   * impuesto calculado en el ejercicio anterior → se aplica 1.5%.
   */
  coefficient: number | null;
  params: ContabilidadRegimeParameterRow;
}

export interface MonthlyAdvanceResult {
  method: string;
  ratePercent: number;
  base: number;
  amount: number;
}

/**
 * Pago a cuenta mensual del impuesto a la renta (o cuota RER).
 * - RER: 1.5% de los ingresos netos del mes (definitivo).
 * - RMT: 1% mientras los ingresos netos anuales no superen 300 UIT; desde el
 *   mes en que se superan, el mayor entre coeficiente y 1.5%.
 * - GENERAL: el mayor entre coeficiente y 1.5%; sin impuesto calculado el año
 *   anterior (coeficiente nulo) → 1.5%.
 */
export function computeMonthlyAdvancePayment(
  input: MonthlyAdvanceInput,
): MonthlyAdvanceResult {
  const regime = normalizeTaxRegime(input.regime);
  const base = roundPenAmount(Math.max(0, input.monthlyNetRevenue));
  const p = input.params;

  if (regime === CONTABILIDAD_TAX_REGIME.RER) {
    const rate = p.monthlyFinalRatePercent ?? 1.5;
    return {
      method: CONTABILIDAD_ADVANCE_METHOD.RER_FINAL,
      ratePercent: rate,
      base,
      amount: roundPenAmount((base * rate) / 100),
    };
  }

  if (
    regime === CONTABILIDAD_TAX_REGIME.RMT &&
    p.advanceReducedPercent !== null &&
    p.advanceReducedLimitUit !== null &&
    input.ytdNetRevenue <= p.advanceReducedLimitUit * input.uit
  ) {
    return {
      method: CONTABILIDAD_ADVANCE_METHOD.RMT_REDUCED,
      ratePercent: p.advanceReducedPercent,
      base,
      amount: roundPenAmount((base * p.advanceReducedPercent) / 100),
    };
  }

  const minimum = p.advanceMinimumPercent ?? 1.5;
  const coefficient =
    input.coefficient !== null && input.coefficient > 0
      ? input.coefficient
      : null;
  const coefficientPercent =
    coefficient !== null ? Math.round(coefficient * 1000000) / 10000 : null;
  if (
    coefficient !== null &&
    coefficientPercent !== null &&
    coefficientPercent > minimum
  ) {
    return {
      method: CONTABILIDAD_ADVANCE_METHOD.COEFFICIENT,
      ratePercent: coefficientPercent,
      base,
      amount: roundPenAmount(base * coefficient),
    };
  }
  return {
    method: CONTABILIDAD_ADVANCE_METHOD.MINIMUM_PERCENT,
    ratePercent: minimum,
    base,
    amount: roundPenAmount((base * minimum) / 100),
  };
}

/**
 * Saldo del impuesto anual: impuesto propio − pagos a cuenta − retenciones de
 * renta SUFRIDAS. Las retenciones PRACTICADAS (4ta categoría a terceros) no son
 * crédito de la empresa y no deben restarse aquí.
 */
export function computeNetTaxBalance(
  estimatedTax: number,
  sufferedRetentionsTotal: number,
  advancePaymentsTotal: number,
): number {
  // Con signo: positivo = impuesto por regularizar; negativo = saldo a favor.
  return roundPenAmount(
    estimatedTax - sufferedRetentionsTotal - advancePaymentsTotal,
  );
}

/** Ajustes tributarios netos (adiciones − deducciones) de un periodo. */
export function computeAdjustmentsNet(
  adjustments: IncomeTaxAdjustmentAmounts,
): number {
  return roundPenAmount(
    adjustments.nonDeductibleAdjustments -
      adjustments.deductibleAdjustments +
      adjustments.otherIncomeAdjustments -
      adjustments.otherExpenseAdjustments,
  );
}

export const CONTABILIDAD_ADVANCE_SOURCE = {
  REGISTERED: 'REGISTERED',
  COMPUTED: 'COMPUTED',
} as const;
export type ContabilidadAdvanceSource =
  (typeof CONTABILIDAD_ADVANCE_SOURCE)[keyof typeof CONTABILIDAD_ADVANCE_SOURCE];

export interface AdvancePaymentMonth {
  /** Pago a cuenta calculado del mes. */
  computed: number;
  /** Importe pagado registrado por el usuario (0 o null = no registrado). */
  registered: number | null;
}

export interface AppliedAdvancePayments {
  total: number;
  computedTotal: number;
  registeredMonths: number;
  months: { amount: number; source: ContabilidadAdvanceSource }[];
}

/**
 * Regla única de pagos a cuenta que se restan del impuesto anual: **mes a mes**,
 * el importe pagado registrado si existe (> 0); si no, el calculado.
 * Así un mes registrado no anula los meses no registrados.
 */
export function resolveAppliedAdvancePayments(
  months: readonly AdvancePaymentMonth[],
): AppliedAdvancePayments {
  let total = 0;
  let computedTotal = 0;
  let registeredMonths = 0;
  const applied = months.map((m) => {
    computedTotal += m.computed;
    const paid = m.registered ?? 0;
    const registered = paid > 0;
    if (registered) registeredMonths += 1;
    const amount = roundPenAmount(registered ? paid : m.computed);
    total += amount;
    return {
      amount,
      source: registered
        ? CONTABILIDAD_ADVANCE_SOURCE.REGISTERED
        : CONTABILIDAD_ADVANCE_SOURCE.COMPUTED,
    };
  });
  return {
    total: roundPenAmount(total),
    computedTotal: roundPenAmount(computedTotal),
    registeredMonths,
    months: applied,
  };
}
