import { computeFxSettlement } from '../../../domain/utils/contabilidad-settlement.util';
import { purchasePayableToSupplier } from './contabilidad-invoice-balance.helper';

/**
 * Regla compartida con el modal de pago del front: el máximo a pagar al
 * proveedor es `payableToSupplierAmount` (saldo menos la detracción pendiente
 * de depositar), y el backend rechaza cualquier pago que lo supere.
 */
describe('pago a proveedor: máximo = payableToSupplierAmount', () => {
  const invoice = {
    totalAmount: 1180,
    paidAmount: 200,
    creditedAmount: 0,
    debitedAmount: 0,
    retentionAmount: 0,
    perceptionAmount: 0,
    detraccionAmount: 141.6,
    detraccionPaidAmount: 0,
  };

  it('descuenta la detracción aún no depositada', () => {
    expect(purchasePayableToSupplier(invoice)).toBe(838.4);
    expect(
      purchasePayableToSupplier({ ...invoice, detraccionPaidAmount: 141.6 }),
    ).toBe(838.4);
  });

  it('rechaza un pago que supera lo pendiente al proveedor', () => {
    const payable = purchasePayableToSupplier(invoice);
    const base = {
      kind: 'PAYMENT' as const,
      invoiceCurrency: 'PEN',
      invoiceExchangeRate: null,
      invoiceOpenBalancePen: payable,
      paymentCurrency: 'PEN',
      dayExchangeRate: null,
    };
    expect(
      computeFxSettlement({ ...base, paymentAmount: 838.4 }).appliedPen,
    ).toBe(838.4);
    expect(() =>
      computeFxSettlement({ ...base, paymentAmount: 838.41 }),
    ).toThrow('El pago supera el saldo pendiente del comprobante.');
  });
});
