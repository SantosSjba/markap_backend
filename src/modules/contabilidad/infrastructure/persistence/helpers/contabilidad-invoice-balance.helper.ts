import type { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { roundPenAmount } from '../../../domain/utils/contabilidad-journal-amounts';
import {
  invoiceOpenBalance,
  invoiceStatusFor,
  type InvoiceSettlementState,
} from '../../../domain/utils/contabilidad-settlement.util';

/** Cambios a aplicar sobre los acumulados de un comprobante (en soles; negativos para revertir). */
export interface InvoiceBalanceDelta {
  settled?: number;
  credited?: number;
  debited?: number;
  retention?: number;
  perception?: number;
  /** Ventas: detracción depositada por el cliente. Compras: detracción vinculada (reservada). */
  detraccion?: number;
  /** Solo compras: detracción ya depositada al proveedor. */
  detraccionPaid?: number;
}

type Num = { toString(): string } | number;

export function salesInvoiceState(row: {
  totalAmount: Num;
  collectedAmount: Num;
  creditedAmount: Num;
  debitedAmount: Num;
  retentionAmount: Num;
  perceptionAmount: Num;
  detraccionAmount: Num;
}): InvoiceSettlementState {
  return {
    totalAmount: Number(row.totalAmount),
    settledAmount: Number(row.collectedAmount),
    creditedAmount: Number(row.creditedAmount),
    debitedAmount: Number(row.debitedAmount),
    retentionAmount: Number(row.retentionAmount),
    perceptionAmount: Number(row.perceptionAmount),
    detraccionAmount: Number(row.detraccionAmount),
  };
}

/** En compras la detracción solo cancela la deuda cuando se deposita. */
export function purchaseInvoiceState(row: {
  totalAmount: Num;
  paidAmount: Num;
  creditedAmount: Num;
  debitedAmount: Num;
  retentionAmount: Num;
  perceptionAmount: Num;
  detraccionPaidAmount: Num;
}): InvoiceSettlementState {
  return {
    totalAmount: Number(row.totalAmount),
    settledAmount: Number(row.paidAmount),
    creditedAmount: Number(row.creditedAmount),
    debitedAmount: Number(row.debitedAmount),
    retentionAmount: Number(row.retentionAmount),
    perceptionAmount: Number(row.perceptionAmount),
    detraccionAmount: Number(row.detraccionPaidAmount),
  };
}

/**
 * Importe que aún puede pagarse al proveedor: saldo menos la detracción
 * pendiente de depositar (que va a su cuenta del Banco de la Nación).
 */
export function purchasePayableToSupplier(row: {
  totalAmount: Num;
  paidAmount: Num;
  creditedAmount: Num;
  debitedAmount: Num;
  retentionAmount: Num;
  perceptionAmount: Num;
  detraccionAmount: Num;
  detraccionPaidAmount: Num;
}): number {
  return roundPenAmount(
    invoiceOpenBalance(purchaseInvoiceState(row)) -
      (Number(row.detraccionAmount) - Number(row.detraccionPaidAmount)),
  );
}

type LockPrisma = Pick<PrismaService, '$queryRaw'>;

/** Bloquea la fila del comprobante de venta hasta el fin de la transacción. */
export async function lockSalesInvoice(
  prisma: LockPrisma,
  id: string,
): Promise<void> {
  await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
  prisma.$queryRaw`SELECT id FROM contabilidad_sales_invoices WHERE id = ${id} FOR UPDATE`;
}

/** Bloquea la fila del comprobante de compra hasta el fin de la transacción. */
export async function lockPurchaseInvoice(
  prisma: LockPrisma,
  id: string,
): Promise<void> {
  await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
  prisma.$queryRaw`SELECT id FROM contabilidad_purchase_invoices WHERE id = ${id} FOR UPDATE`;
}

function add(current: Num, delta: number | undefined): number {
  return roundPenAmount(Number(current) + (delta ?? 0));
}

/**
 * Aplica cambios a los acumulados del comprobante de venta (bloqueado por el
 * llamador) y recalcula su estado. No modifica comprobantes anulados.
 */
export async function applySalesInvoiceDelta(
  prisma: Pick<PrismaService, 'contabilidadSalesInvoice'>,
  invoiceId: string,
  delta: InvoiceBalanceDelta,
): Promise<{ openBalance: number; status: string }> {
  const row = await prisma.contabilidadSalesInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
  });
  const next = {
    totalAmount: row.totalAmount,
    collectedAmount: add(row.collectedAmount, delta.settled),
    creditedAmount: add(row.creditedAmount, delta.credited),
    debitedAmount: add(row.debitedAmount, delta.debited),
    retentionAmount: add(row.retentionAmount, delta.retention),
    perceptionAmount: add(row.perceptionAmount, delta.perception),
    detraccionAmount: add(row.detraccionAmount, delta.detraccion),
  };
  for (const [key, value] of Object.entries(next))
    if (key !== 'totalAmount' && Number(value) < -0.001)
      throw new Error('El acumulado del comprobante no puede quedar negativo.');
  const state = salesInvoiceState(next);
  const status =
    row.status === 'CANCELLED' ? row.status : invoiceStatusFor(state);
  await prisma.contabilidadSalesInvoice.update({
    where: { id: invoiceId },
    data: {
      collectedAmount: next.collectedAmount,
      creditedAmount: next.creditedAmount,
      debitedAmount: next.debitedAmount,
      retentionAmount: next.retentionAmount,
      perceptionAmount: next.perceptionAmount,
      detraccionAmount: next.detraccionAmount,
      status,
    },
  });
  return { openBalance: invoiceOpenBalance(state), status };
}

/** Igual que applySalesInvoiceDelta para comprobantes de compra. */
export async function applyPurchaseInvoiceDelta(
  prisma: Pick<PrismaService, 'contabilidadPurchaseInvoice'>,
  invoiceId: string,
  delta: InvoiceBalanceDelta,
): Promise<{ openBalance: number; status: string }> {
  const row = await prisma.contabilidadPurchaseInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
  });
  const next = {
    totalAmount: row.totalAmount,
    paidAmount: add(row.paidAmount, delta.settled),
    creditedAmount: add(row.creditedAmount, delta.credited),
    debitedAmount: add(row.debitedAmount, delta.debited),
    retentionAmount: add(row.retentionAmount, delta.retention),
    perceptionAmount: add(row.perceptionAmount, delta.perception),
    detraccionAmount: add(row.detraccionAmount, delta.detraccion),
    detraccionPaidAmount: add(row.detraccionPaidAmount, delta.detraccionPaid),
  };
  for (const [key, value] of Object.entries(next))
    if (key !== 'totalAmount' && Number(value) < -0.001)
      throw new Error('El acumulado del comprobante no puede quedar negativo.');
  const state = purchaseInvoiceState(next);
  const status =
    row.status === 'CANCELLED' ? row.status : invoiceStatusFor(state);
  await prisma.contabilidadPurchaseInvoice.update({
    where: { id: invoiceId },
    data: {
      paidAmount: next.paidAmount,
      creditedAmount: next.creditedAmount,
      debitedAmount: next.debitedAmount,
      retentionAmount: next.retentionAmount,
      perceptionAmount: next.perceptionAmount,
      detraccionAmount: next.detraccionAmount,
      detraccionPaidAmount: next.detraccionPaidAmount,
      status,
    },
  });
  return { openBalance: invoiceOpenBalance(state), status };
}
