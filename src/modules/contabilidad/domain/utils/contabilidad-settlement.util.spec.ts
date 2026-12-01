import { CONTABILIDAD_DEFAULT_TAX_TABLES } from '../constants/contabilidad-tax-parameters.defaults';
import {
  computeDocumentAmounts,
  computeFxSettlement,
  computeReconciliation,
  computeTransferFx,
  creditNoteCapViolation,
  foreignOpenBalance,
  invoiceOpenBalance,
  invoiceStatusFor,
  purchaseRecordingViolation,
  reconciliationCloseViolation,
  treasuryOffsetViolation,
  type InvoiceSettlementState,
} from './contabilidad-settlement.util';
import { taxParamsAt } from './contabilidad-tax-params.util';
import {
  computeDetraccion,
  computeIgvRetention,
  computeRenta4taRetention,
} from './contabilidad-withholding.util';

const rateAt = (date: string) => {
  const igv = taxParamsAt(CONTABILIDAD_DEFAULT_TAX_TABLES, date).igv;
  return { igvPercent: igv.igvPercent, ipmPercent: igv.ipmPercent };
};

function state(
  partial: Partial<InvoiceSettlementState>,
): InvoiceSettlementState {
  return {
    totalAmount: 0,
    settledAmount: 0,
    creditedAmount: 0,
    debitedAmount: 0,
    retentionAmount: 0,
    perceptionAmount: 0,
    detraccionAmount: 0,
    ...partial,
  };
}

describe('computeDocumentAmounts: IGV e IPM separados (Ley 32387)', () => {
  it('2026: base 1,000 → IGV 155.00 (40111) + IPM 25.00 (40112) = 180.00', () => {
    const a = computeDocumentAmounts({
      taxableBase: 1000,
      taxable: true,
      rate: rateAt('2026-12-15'),
    });
    expect(a.igvAmount).toBe(180);
    expect(a.igvPart).toBe(155);
    expect(a.ipmPart).toBe(25);
    expect(a.totalAmount).toBe(1180);
    expect(a.ratePercent).toBe(18);
  });

  it('2027: base 1,000 → IGV 150.00 + IPM 30.00, total sigue en 18%', () => {
    const a = computeDocumentAmounts({
      taxableBase: 1000,
      taxable: true,
      rate: rateAt('2027-01-15'),
    });
    expect(a.igvPart).toBe(150);
    expect(a.ipmPart).toBe(30);
    expect(a.igvAmount).toBe(180);
    expect(a.totalAmount).toBe(1180);
  });

  it('IGV indicado en el comprobante se respeta y solo se separa', () => {
    const a = computeDocumentAmounts({
      taxableBase: 847.46,
      taxable: true,
      rate: rateAt('2026-06-01'),
      igvOverride: 152.54,
    });
    expect(a.igvAmount).toBe(152.54);
    expect(a.ipmPart).toBe(21.19);
    expect(a.igvPart).toBe(131.35);
    expect(a.totalAmount).toBe(1000);
  });

  it('exonerada o inafecta: sin impuesto', () => {
    const a = computeDocumentAmounts({
      taxableBase: 500,
      taxable: false,
      rate: rateAt('2026-06-01'),
    });
    expect(a.igvAmount).toBe(0);
    expect(a.totalAmount).toBe(500);
  });

  it('USD: total en soles = total USD × TC (lo que se revalúa en 1212)', () => {
    const a = computeDocumentAmounts({
      taxableBase: 847.46,
      taxable: true,
      rate: rateAt('2026-06-01'),
      exchangeRate: 3.7,
    });
    expect(a.foreignTaxableBase).toBe(847.46);
    expect(a.foreignIgvAmount).toBe(152.54);
    expect(a.foreignTotalAmount).toBe(1000);
    expect(a.totalAmount).toBe(3700);
    expect(a.taxableBase).toBe(3135.6);
    expect(a.igvAmount).toBe(564.4);
    expect(a.igvPart + a.ipmPart).toBe(564.4);
  });
});

describe('computeFxSettlement: cobros y pagos en moneda extranjera', () => {
  it('factura USD 1,000 registrada a 3.70 y cobrada a 3.75 → ganancia 776 S/ 50.00', () => {
    const r = computeFxSettlement({
      kind: 'COLLECTION',
      invoiceCurrency: 'USD',
      invoiceExchangeRate: 3.7,
      invoiceOpenBalancePen: 3700,
      paymentCurrency: 'USD',
      paymentAmount: 1000,
      dayExchangeRate: 3.75,
    });
    expect(r.cashPen).toBe(3750);
    expect(r.cashForeign).toBe(1000);
    expect(r.appliedPen).toBe(3700);
    expect(r.appliedForeign).toBe(1000);
    expect(r.fxDifference).toBe(50);
    expect(r.settlesInvoice).toBe(true);
  });

  it('el importe del banco en USD no se vuelve a multiplicar (A8)', () => {
    const r = computeFxSettlement({
      kind: 'COLLECTION',
      invoiceCurrency: 'PEN',
      invoiceExchangeRate: null,
      invoiceOpenBalancePen: 4425,
      paymentCurrency: 'USD',
      paymentAmount: 1180,
      dayExchangeRate: 3.75,
    });
    expect(r.cashPen).toBe(4425);
    expect(r.appliedPen).toBe(4425);
    expect(r.fxDifference).toBe(0);
  });

  it('factura USD cobrada en una cuenta en soles al TC del día', () => {
    const r = computeFxSettlement({
      kind: 'COLLECTION',
      invoiceCurrency: 'USD',
      invoiceExchangeRate: 3.7,
      invoiceOpenBalancePen: 3700,
      paymentCurrency: 'PEN',
      paymentAmount: 1860,
      dayExchangeRate: 3.72,
    });
    expect(r.appliedForeign).toBe(500);
    expect(r.appliedPen).toBe(1850);
    expect(r.cashPen).toBe(1860);
    expect(r.fxDifference).toBe(10);
    expect(r.settlesInvoice).toBe(false);
  });

  it('pago a proveedor USD a un TC mayor → pérdida 676', () => {
    const r = computeFxSettlement({
      kind: 'PAYMENT',
      invoiceCurrency: 'USD',
      invoiceExchangeRate: 3.7,
      invoiceOpenBalancePen: 3700,
      paymentCurrency: 'USD',
      paymentAmount: 1000,
      dayExchangeRate: 3.76,
    });
    expect(r.cashPen).toBe(3760);
    expect(r.appliedPen).toBe(3700);
    expect(r.fxDifference).toBe(-60);
  });

  it('último cobro: cancela el saldo exacto y el redondeo va a diferencia de cambio', () => {
    const r = computeFxSettlement({
      kind: 'COLLECTION',
      invoiceCurrency: 'USD',
      invoiceExchangeRate: 3.733,
      invoiceOpenBalancePen: 1244.34,
      paymentCurrency: 'USD',
      paymentAmount: 333.33,
      dayExchangeRate: 3.733,
    });
    expect(r.appliedPenAtBookRate).toBe(1244.32);
    expect(r.appliedPen).toBe(1244.34);
    expect(r.fxDifference).toBe(-0.02);
    expect(r.settlesInvoice).toBe(true);
  });

  it('rechaza cobros mayores al saldo', () => {
    expect(() =>
      computeFxSettlement({
        kind: 'COLLECTION',
        invoiceCurrency: 'PEN',
        invoiceExchangeRate: null,
        invoiceOpenBalancePen: 100,
        paymentCurrency: 'PEN',
        paymentAmount: 100.5,
        dayExchangeRate: null,
      }),
    ).toThrow('El cobro supera el saldo pendiente del comprobante.');
  });

  it('saldo en moneda del comprobante', () => {
    expect(foreignOpenBalance(2220, 3.7)).toBe(600);
  });
});

describe('Saldo del comprobante con notas, retenciones, detracciones y percepciones', () => {
  it('NC aplicada rebaja el saldo y no puede superarlo', () => {
    const invoice = state({ totalAmount: 1180, settledAmount: 500 });
    expect(invoiceOpenBalance(invoice)).toBe(680);
    expect(creditNoteCapViolation(590, invoiceOpenBalance(invoice))).toBeNull();
    const afterNc = state({ ...invoice, creditedAmount: 590 });
    expect(invoiceOpenBalance(afterNc)).toBe(90);
    expect(invoiceStatusFor(afterNc)).toBe('PARTIAL');
    expect(creditNoteCapViolation(118, invoiceOpenBalance(afterNc))).toBe(
      'La nota de crédito (S/ 118.00) supera el saldo pendiente del comprobante (S/ 90.00).',
    );
  });

  it('NC por el total deja el comprobante cancelado; ND lo reabre', () => {
    const credited = state({ totalAmount: 1180, creditedAmount: 1180 });
    expect(invoiceOpenBalance(credited)).toBe(0);
    expect(invoiceStatusFor(credited)).toBe('PAID');
    const debited = state({ ...credited, debitedAmount: 118 });
    expect(invoiceOpenBalance(debited)).toBe(118);
    expect(invoiceStatusFor(debited)).toBe('PARTIAL');
  });

  it('detracción 12% sobre S/ 1,180 → depósito S/ 142 que rebaja la cuenta por pagar', () => {
    const d = computeDetraccion({ totalWithIgv: 1180, ratePercent: 12 });
    expect(d.applies).toBe(true);
    expect(d.amount).toBe(142);
    // Al depositarse, la detracción cancela esa parte de la factura (Dr 421 / Cr banco).
    const purchase = state({ totalAmount: 1180, detraccionAmount: d.amount });
    expect(invoiceOpenBalance(purchase)).toBe(1038);
    const paid = state({ ...purchase, settledAmount: 1038 });
    expect(invoiceOpenBalance(paid)).toBe(0);
    expect(invoiceStatusFor(paid)).toBe('PAID');
  });

  it('retención sufrida 3% rebaja el saldo por cobrar (Dr 40114 / Cr 1212)', () => {
    const r = computeIgvRetention({
      totalWithIgv: 1180,
      isRetentionAgent: true,
    });
    expect(r.amount).toBe(35.4);
    const sale = state({ totalAmount: 1180, retentionAmount: r.amount });
    expect(invoiceOpenBalance(sale)).toBe(1144.6);
    expect(invoiceStatusFor(sale)).toBe('PARTIAL');
  });

  it('percepción practicada 2% aumenta lo que se cobra al cliente', () => {
    const sale = state({ totalAmount: 1180, perceptionAmount: 23.6 });
    expect(invoiceOpenBalance(sale)).toBe(1203.6);
  });

  it('recibo por honorarios > S/ 1,500: retención de 4ta 8%', () => {
    const r = computeRenta4taRetention({ grossFee: 2000 });
    expect(r.amount).toBe(160);
    expect(computeRenta4taRetention({ grossFee: 1500 }).applies).toBe(false);
    const fees = state({ totalAmount: 2000, retentionAmount: 160 });
    expect(invoiceOpenBalance(fees)).toBe(1840);
  });

  it('cobro en exceso deja saldo negativo (saldo a favor, sin recorte)', () => {
    expect(
      invoiceOpenBalance(state({ totalAmount: 100, settledAmount: 120 })),
    ).toBe(-20);
  });
});

describe('Transferencias entre monedas', () => {
  it('USD 1,000 a 3.745 → S/ 3,740 recibidos: pérdida 676 S/ 5.00', () => {
    const r = computeTransferFx({
      fromCurrency: 'USD',
      fromAmount: 1000,
      fromRate: 3.745,
      toCurrency: 'PEN',
      toAmount: 3740,
      toRate: null,
    });
    expect(r.fromPen).toBe(3745);
    expect(r.toPen).toBe(3740);
    expect(r.fxDifference).toBe(-5);
  });

  it('misma moneda: sin diferencia de cambio', () => {
    const r = computeTransferFx({
      fromCurrency: 'PEN',
      fromAmount: 500,
      fromRate: null,
      toCurrency: 'PEN',
      toAmount: 500,
      toRate: null,
    });
    expect(r.fxDifference).toBe(0);
  });
});

describe('Compras: fecha de registro', () => {
  it('permite registrar hasta 12 periodos después de la emisión', () => {
    expect(purchaseRecordingViolation('2025-12-10', '2026-12-01')).toBeNull();
    expect(purchaseRecordingViolation('2025-11-30', '2026-12-01')).toBe(
      'El comprobante solo puede registrarse hasta 12 periodos después del mes de emisión.',
    );
    expect(purchaseRecordingViolation('2026-12-05', '2026-12-01')).toBe(
      'La fecha de registro no puede ser anterior a la fecha de emisión.',
    );
  });
});

describe('Tesorería', () => {
  it('movimientos manuales no usan cuentas 12, 42 ni 10', () => {
    expect(treasuryOffsetViolation('1212')).toMatch(/cobro/);
    expect(treasuryOffsetViolation('421')).toMatch(/pago/);
    expect(treasuryOffsetViolation('1041')).toMatch(/transferencia/);
    expect(treasuryOffsetViolation('6391')).toBeNull();
  });

  it('conciliación: partidas en tránsito y cierre solo sin diferencia o con justificación', () => {
    const r = computeReconciliation({
      bookBalance: 10000,
      statementBalance: 10300,
      pendingIn: 200,
      pendingOut: 500,
    });
    expect(r.adjustedBookBalance).toBe(10300);
    expect(r.difference).toBe(0);
    expect(reconciliationCloseViolation(0, null)).toBeNull();
    expect(reconciliationCloseViolation(15.5, '')).toMatch(/justificación/);
    expect(
      reconciliationCloseViolation(15.5, 'Comisión bancaria no registrada'),
    ).toBeNull();
  });
});
