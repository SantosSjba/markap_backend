import {
  CONTABILIDAD_IGV_RETENTION_PERCENT,
  CONTABILIDAD_PERCEPTION_RATES,
  CONTABILIDAD_RENTA_4TA_RETENTION_PERCENT,
  CONTABILIDAD_WITHHOLDING_THRESHOLD_PEN,
} from '../constants/contabilidad-taxes.defaults';
import { roundPenAmount } from './contabilidad-journal-amounts';

export interface WithholdingResult {
  applies: boolean;
  base: number;
  ratePercent: number;
  amount: number;
  reason: string | null;
}

function notApplicable(
  base: number,
  ratePercent: number,
  reason: string,
): WithholdingResult {
  return { applies: false, base, ratePercent, amount: 0, reason };
}

/** ¿La fecha (AAAA-MM-DD) está dentro de la vigencia [validFrom, validTo]? */
export function isRateValidOn(
  date: string,
  validFrom: string | null | undefined,
  validTo: string | null | undefined,
): boolean {
  const iso = date.slice(0, 10);
  if (validFrom && iso < validFrom.slice(0, 10)) return false;
  if (validTo && iso > validTo.slice(0, 10)) return false;
  return true;
}

/**
 * Detracción SPOT: se aplica cuando el importe TOTAL de la operación (con IGV)
 * es mayor al umbral (S/ 700 por defecto). El depósito se calcula sobre el total.
 * SUNAT exige depósitos sin decimales: se redondea al entero más próximo.
 */
export function computeDetraccion(input: {
  totalWithIgv: number;
  ratePercent: number;
  minAmount?: number | null;
}): WithholdingResult {
  const base = roundPenAmount(input.totalWithIgv);
  const threshold = input.minAmount ?? CONTABILIDAD_WITHHOLDING_THRESHOLD_PEN;
  if (base <= threshold) {
    return notApplicable(
      base,
      input.ratePercent,
      `El importe total (con IGV) no supera S/ ${threshold.toFixed(2)}.`,
    );
  }
  return {
    applies: true,
    base,
    ratePercent: input.ratePercent,
    amount: Math.round((base * input.ratePercent) / 100),
    reason: null,
  };
}

/**
 * Retención del IGV (3%) sobre el importe total con IGV, solo si la empresa es
 * agente designado y la operación supera S/ 700.
 */
export function computeIgvRetention(input: {
  totalWithIgv: number;
  isRetentionAgent: boolean;
  supplierIsExcluded?: boolean;
}): WithholdingResult {
  const base = roundPenAmount(input.totalWithIgv);
  const rate = CONTABILIDAD_IGV_RETENTION_PERCENT;
  if (!input.isRetentionAgent)
    return notApplicable(base, rate, 'La empresa no es agente de retención.');
  if (input.supplierIsExcluded)
    return notApplicable(
      base,
      rate,
      'El proveedor es buen contribuyente o agente de retención.',
    );
  if (base <= CONTABILIDAD_WITHHOLDING_THRESHOLD_PEN)
    return notApplicable(
      base,
      rate,
      'El importe total (con IGV) no supera S/ 700.00.',
    );
  return {
    applies: true,
    base,
    ratePercent: rate,
    amount: roundPenAmount((base * rate) / 100),
    reason: null,
  };
}

/** Percepción del IGV en venta interna: 2% general, 0.5% si el comprador es agente, 1% combustibles. */
export function computeIgvPerception(input: {
  totalWithIgv: number;
  isPerceptionAgent: boolean;
  buyerIsAgent?: boolean;
  isFuel?: boolean;
}): WithholdingResult {
  const base = roundPenAmount(input.totalWithIgv);
  const rate = input.isFuel
    ? CONTABILIDAD_PERCEPTION_RATES.FUEL
    : input.buyerIsAgent
      ? CONTABILIDAD_PERCEPTION_RATES.BUYER_IS_AGENT
      : CONTABILIDAD_PERCEPTION_RATES.GENERAL;
  if (!input.isPerceptionAgent)
    return notApplicable(base, rate, 'La empresa no es agente de percepción.');
  return {
    applies: true,
    base,
    ratePercent: rate,
    amount: roundPenAmount((base * rate) / 100),
    reason: null,
  };
}

/** Monto a partir del cual se retiene renta de cuarta categoría por recibo. */
export const CONTABILIDAD_RENTA_4TA_RETENTION_THRESHOLD_PEN = 1500;

/** Retención de renta de cuarta categoría (8%) en recibos por honorarios > S/ 1,500. */
export function computeRenta4taRetention(input: {
  grossFee: number;
  supplierHasSuspension?: boolean;
}): WithholdingResult {
  const base = roundPenAmount(input.grossFee);
  const rate = CONTABILIDAD_RENTA_4TA_RETENTION_PERCENT;
  if (input.supplierHasSuspension)
    return notApplicable(
      base,
      rate,
      'El emisor tiene suspensión de retenciones de cuarta categoría.',
    );
  if (base <= CONTABILIDAD_RENTA_4TA_RETENTION_THRESHOLD_PEN)
    return notApplicable(base, rate, 'El recibo no supera S/ 1,500.00.');
  return {
    applies: true,
    base,
    ratePercent: rate,
    amount: roundPenAmount((base * rate) / 100),
    reason: null,
  };
}
