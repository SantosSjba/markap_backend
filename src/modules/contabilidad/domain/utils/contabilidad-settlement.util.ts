import { CONTABILIDAD_PURCHASE_MAX_RECORDING_PERIODS } from '../constants/contabilidad-documents.defaults';
import { roundPenAmount } from './contabilidad-journal-amounts';
import {
  convertForeignToPen,
  FUNCTIONAL_CURRENCY,
} from './contabilidad-multicurrency.util';
import { splitIgvIpm } from './contabilidad-tax-params.util';

/** Tasa IGV + IPM vigente a la fecha del comprobante (Ley 32387). */
export interface DocumentTaxRate {
  igvPercent: number;
  ipmPercent: number;
}

export interface DocumentAmounts {
  /** Base imponible en soles. */
  taxableBase: number;
  /** Tributo 1000 (IGV + IPM) en soles. */
  igvAmount: number;
  /** Parte IGV (40111). */
  igvPart: number;
  /** Parte IPM (40112). */
  ipmPart: number;
  totalAmount: number;
  /** Tasa total aplicada (%). */
  ratePercent: number;
  /** Importes en la moneda del comprobante (null si es PEN). */
  foreignTaxableBase: number | null;
  foreignIgvAmount: number | null;
  foreignTotalAmount: number | null;
}

/**
 * Importes de un comprobante. En moneda extranjera se calculan base e impuesto
 * en la moneda original y luego se convierten: el total en soles es siempre
 * total extranjero × TC (lo que se registra en 1212/421 y se revalúa al cierre).
 * Afectación distinta de gravada → impuesto 0. `igvOverride` respeta el IGV
 * indicado en el comprobante (en su moneda) y solo lo separa en IGV/IPM.
 */
export function computeDocumentAmounts(input: {
  taxableBase: number;
  taxable: boolean;
  rate: DocumentTaxRate;
  igvOverride?: number | null;
  exchangeRate?: number | null;
}): DocumentAmounts {
  const ratePercent = input.taxable
    ? input.rate.igvPercent + input.rate.ipmPercent
    : 0;
  const base = roundPenAmount(input.taxableBase);
  const tax = !input.taxable
    ? 0
    : input.igvOverride != null && Number.isFinite(input.igvOverride)
      ? roundPenAmount(input.igvOverride)
      : roundPenAmount((base * ratePercent) / 100);
  const total = roundPenAmount(base + tax);
  const fx = input.exchangeRate ?? null;

  if (fx == null) {
    const split = splitIgvIpm(tax, input.rate);
    return {
      taxableBase: base,
      igvAmount: tax,
      igvPart: input.taxable ? split.igv : 0,
      ipmPart: input.taxable ? split.ipm : 0,
      totalAmount: total,
      ratePercent,
      foreignTaxableBase: null,
      foreignIgvAmount: null,
      foreignTotalAmount: null,
    };
  }

  const totalPen = convertForeignToPen(total, fx);
  const basePen = convertForeignToPen(base, fx);
  const taxPen = roundPenAmount(totalPen - basePen);
  const split = splitIgvIpm(taxPen, input.rate);
  return {
    taxableBase: basePen,
    igvAmount: taxPen,
    igvPart: input.taxable ? split.igv : 0,
    ipmPart: input.taxable ? split.ipm : 0,
    totalAmount: totalPen,
    ratePercent,
    foreignTaxableBase: base,
    foreignIgvAmount: tax,
    foreignTotalAmount: total,
  };
}

/** Movimientos que componen el saldo de un comprobante (en soles al TC del comprobante). */
export interface InvoiceSettlementState {
  totalAmount: number;
  /** Cobros (ventas) o pagos (compras). */
  settledAmount: number;
  creditedAmount: number;
  debitedAmount: number;
  /** Retenciones (sufridas en ventas, practicadas en compras). */
  retentionAmount: number;
  /** Percepciones (practicadas en ventas, sufridas en compras): aumentan el saldo. */
  perceptionAmount: number;
  /** Detracción aplicada (depositada) que cancela parte del comprobante. */
  detraccionAmount: number;
}

/** Saldo pendiente del comprobante (puede ser negativo si se cobró/pagó de más). */
export function invoiceOpenBalance(state: InvoiceSettlementState): number {
  return roundPenAmount(
    state.totalAmount +
      state.debitedAmount +
      state.perceptionAmount -
      state.creditedAmount -
      state.settledAmount -
      state.retentionAmount -
      state.detraccionAmount,
  );
}

export const CONTABILIDAD_INVOICE_SETTLEMENT_STATUS = {
  PENDING: 'PENDING',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
} as const;

/** Estado según el saldo: pagado/cobrado si no queda saldo, parcial si hubo alguna aplicación. */
export function invoiceStatusFor(state: InvoiceSettlementState): string {
  const balance = invoiceOpenBalance(state);
  if (balance <= 0) return CONTABILIDAD_INVOICE_SETTLEMENT_STATUS.PAID;
  const applied =
    state.settledAmount +
    state.creditedAmount +
    state.retentionAmount +
    state.detraccionAmount;
  return applied > 0
    ? CONTABILIDAD_INVOICE_SETTLEMENT_STATUS.PARTIAL
    : CONTABILIDAD_INVOICE_SETTLEMENT_STATUS.PENDING;
}

/** Saldo en la moneda del comprobante (para comprobantes en moneda extranjera). */
export function foreignOpenBalance(
  openBalancePen: number,
  exchangeRate: number | null | undefined,
): number | null {
  if (!exchangeRate || exchangeRate <= 0) return null;
  return roundPenAmount(openBalancePen / exchangeRate);
}

/**
 * Tope de una nota de crédito: no puede superar el saldo pendiente del
 * comprobante que modifica. Devuelve el error o null.
 */
export function creditNoteCapViolation(
  noteTotal: number,
  openBalance: number,
): string | null {
  if (noteTotal <= 0) return 'El importe de la nota debe ser mayor que cero.';
  if (roundPenAmount(noteTotal) > roundPenAmount(openBalance) + 0.001) {
    return `La nota de crédito (S/ ${roundPenAmount(noteTotal).toFixed(2)}) supera el saldo pendiente del comprobante (S/ ${Math.max(0, roundPenAmount(openBalance)).toFixed(2)}).`;
  }
  return null;
}

export interface FxSettlementInput {
  /** COLLECTION: cobro (entra dinero, se abona 1212). PAYMENT: pago (sale dinero, se carga 421). */
  kind: 'COLLECTION' | 'PAYMENT';
  invoiceCurrency: string;
  /** TC con que se registró el comprobante (null si es PEN). */
  invoiceExchangeRate: number | null;
  /** Saldo pendiente del comprobante en soles (al TC del comprobante). */
  invoiceOpenBalancePen: number;
  /** Moneda de la caja/cuenta bancaria. */
  paymentCurrency: string;
  /** Importe en la moneda de la caja/cuenta bancaria. */
  paymentAmount: number;
  /**
   * TC del día para la moneda extranjera involucrada (compra para cobros, venta
   * para pagos). Obligatorio si alguna de las monedas no es PEN.
   */
  dayExchangeRate: number | null;
}

export interface FxSettlementResult {
  /** Soles que entran/salen de caja o banco. */
  cashPen: number;
  /** Importe de la caja/banco en moneda extranjera (null si es PEN). */
  cashForeign: number | null;
  /** Soles aplicados a 1212/421 (al TC del comprobante). */
  appliedPen: number;
  /** Parte de appliedPen que equivale exactamente a appliedForeign × TC del comprobante. */
  appliedPenAtBookRate: number;
  /** Importe aplicado en la moneda del comprobante (null si es PEN). */
  appliedForeign: number | null;
  /**
   * Diferencia de cambio en soles: positiva = ganancia (776), negativa = pérdida (676).
   * Cobros: caja − aplicado. Pagos: aplicado − caja.
   */
  fxDifference: number;
  /** true si con esta aplicación el comprobante queda cancelado. */
  settlesInvoice: boolean;
}

/**
 * Cobro/pago de un comprobante, posiblemente en moneda distinta (NIC 21):
 * el comprobante se cancela a su TC de registro y la caja/banco al TC del día;
 * la diferencia va a 776 (ganancia) o 676 (pérdida).
 */
export function computeFxSettlement(
  input: FxSettlementInput,
): FxSettlementResult {
  const invoiceForeign = input.invoiceCurrency !== FUNCTIONAL_CURRENCY;
  const paymentForeign = input.paymentCurrency !== FUNCTIONAL_CURRENCY;
  const amount = roundPenAmount(input.paymentAmount);
  if (!(amount > 0)) throw new Error('El importe debe ser mayor que cero.');
  if (
    invoiceForeign &&
    paymentForeign &&
    input.invoiceCurrency !== input.paymentCurrency
  ) {
    throw new Error(
      'La cuenta debe estar en soles o en la misma moneda del comprobante.',
    );
  }
  if ((invoiceForeign || paymentForeign) && !(input.dayExchangeRate! > 0)) {
    throw new Error('Falta el tipo de cambio del día.');
  }
  if (invoiceForeign && !(input.invoiceExchangeRate! > 0)) {
    throw new Error('El comprobante no tiene tipo de cambio registrado.');
  }
  const open = roundPenAmount(input.invoiceOpenBalancePen);
  const day = input.dayExchangeRate ?? 0;
  const book = input.invoiceExchangeRate ?? 0;

  const cashPen = paymentForeign ? convertForeignToPen(amount, day) : amount;
  const cashForeign = paymentForeign ? amount : null;

  let appliedForeign: number | null = null;
  let appliedPenAtBookRate: number;
  if (!invoiceForeign) {
    appliedPenAtBookRate = cashPen;
  } else {
    appliedForeign = paymentForeign ? amount : roundPenAmount(amount / day);
    appliedPenAtBookRate = convertForeignToPen(appliedForeign, book);
  }

  const tolerance = invoiceForeign ? Math.max(0.05, book * 0.01) : 0.001;
  if (appliedPenAtBookRate > open + tolerance) {
    throw new Error(
      input.kind === 'COLLECTION'
        ? 'El cobro supera el saldo pendiente del comprobante.'
        : 'El pago supera el saldo pendiente del comprobante.',
    );
  }
  // Último cobro/pago en moneda extranjera: se cancela el saldo exacto en soles
  // (la diferencia de redondeo entre aplicaciones parciales va a diferencia de cambio).
  const settlesInvoice = appliedPenAtBookRate >= open - tolerance;
  const appliedPen =
    invoiceForeign && settlesInvoice ? open : appliedPenAtBookRate;
  const fxDifference = roundPenAmount(
    input.kind === 'COLLECTION' ? cashPen - appliedPen : appliedPen - cashPen,
  );
  return {
    cashPen,
    cashForeign,
    appliedPen: roundPenAmount(appliedPen),
    appliedPenAtBookRate,
    appliedForeign,
    fxDifference: invoiceForeign || paymentForeign ? fxDifference : 0,
    settlesInvoice: roundPenAmount(appliedPen) >= open,
  };
}

/**
 * Transferencia entre cajas/bancos de distinta moneda: cada lado se valoriza
 * en soles a su TC; la diferencia va a 776 (ganancia) o 676 (pérdida).
 */
export function computeTransferFx(input: {
  fromCurrency: string;
  fromAmount: number;
  fromRate: number | null;
  toCurrency: string;
  toAmount: number;
  toRate: number | null;
}): { fromPen: number; toPen: number; fxDifference: number } {
  const value = (currency: string, amount: number, rate: number | null) => {
    if (currency === FUNCTIONAL_CURRENCY) return roundPenAmount(amount);
    if (!(rate! > 0))
      throw new Error(`Falta el tipo de cambio de ${currency}.`);
    return convertForeignToPen(amount, rate!);
  };
  if (!(input.fromAmount > 0) || !(input.toAmount > 0))
    throw new Error(
      'Los importes de la transferencia deben ser mayores que cero.',
    );
  const fromPen = value(input.fromCurrency, input.fromAmount, input.fromRate);
  const toPen =
    input.fromCurrency === input.toCurrency &&
    roundPenAmount(input.fromAmount) === roundPenAmount(input.toAmount)
      ? fromPen
      : value(input.toCurrency, input.toAmount, input.toRate);
  return {
    fromPen,
    toPen,
    fxDifference: roundPenAmount(toPen - fromPen),
  };
}

function monthIndex(date: string): number {
  const [y, m] = date.slice(0, 10).split('-').map(Number);
  return y * 12 + (m - 1);
}

/**
 * Compras: la fecha de registro (periodo contable) no puede ser anterior a la
 * de emisión ni más de 12 periodos posterior.
 */
export function purchaseRecordingViolation(
  issueDate: string,
  accountingDate: string,
): string | null {
  if (accountingDate.slice(0, 10) < issueDate.slice(0, 10))
    return 'La fecha de registro no puede ser anterior a la fecha de emisión.';
  const diff = monthIndex(accountingDate) - monthIndex(issueDate);
  if (diff > CONTABILIDAD_PURCHASE_MAX_RECORDING_PERIODS)
    return `El comprobante solo puede registrarse hasta ${CONTABILIDAD_PURCHASE_MAX_RECORDING_PERIODS} periodos después del mes de emisión.`;
  return null;
}

/**
 * Movimientos manuales de tesorería: no se permiten contrapartidas de cuentas
 * por cobrar (12) o por pagar (42) — van por cobros/pagos para no descuadrar el
 * auxiliar — ni de efectivo (10), que van por transferencias.
 */
export function treasuryOffsetViolation(accountCode: string): string | null {
  const code = accountCode.trim();
  if (code.startsWith('12'))
    return 'Las cuentas por cobrar (12) se mueven registrando un cobro del comprobante.';
  if (code.startsWith('42'))
    return 'Las cuentas por pagar (42) se mueven registrando un pago del comprobante.';
  if (code.startsWith('10'))
    return 'Entre cajas y bancos use una transferencia.';
  return null;
}

/** Conciliación: solo se cierra con diferencia 0 o con una justificación escrita. */
export function reconciliationCloseViolation(
  difference: number,
  justification: string | null | undefined,
): string | null {
  if (Math.abs(roundPenAmount(difference)) < 0.005) return null;
  if ((justification ?? '').trim().length >= 10) return null;
  return `La conciliación tiene una diferencia de ${roundPenAmount(difference).toFixed(2)}. Para cerrarla indique una justificación (mínimo 10 caracteres).`;
}

/**
 * Conciliación bancaria: saldo según libros al cierre del periodo, menos las
 * partidas en tránsito (registradas en libros y aún no en el extracto).
 */
export function computeReconciliation(input: {
  bookBalance: number;
  statementBalance: number;
  pendingIn: number;
  pendingOut: number;
}): { adjustedBookBalance: number; difference: number } {
  const adjustedBookBalance = roundPenAmount(
    input.bookBalance - input.pendingIn + input.pendingOut,
  );
  return {
    adjustedBookBalance,
    difference: roundPenAmount(input.statementBalance - adjustedBookBalance),
  };
}
