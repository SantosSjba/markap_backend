import { toIsoDate } from '../../../../../shared/domain/utils/peru-date.util';
import { CONTABILIDAD_DOCUMENT_TYPE } from '../../../domain/constants/contabilidad-documents.defaults';
import {
  CONTABILIDAD_FEES_PAYABLE_ACCOUNT_CODE,
  CONTABILIDAD_PAYABLE_ACCOUNT_CODE,
} from '../../../domain/constants/contabilidad-purchases.defaults';
import type {
  ContabilidadPurchaseCreditNoteDto,
  ContabilidadPurchaseInvoiceDto,
  ContabilidadPurchasePaymentDto,
  ContabilidadSupplierDto,
} from '../../../domain/repositories/contabilidad-purchases.repository';
import { sunatDocumentCode } from '../../../domain/utils/contabilidad-document-series.util';
import { formatPenAmount } from '../../../domain/utils/contabilidad-journal-amounts';
import {
  formatExchangeRate,
  FUNCTIONAL_CURRENCY,
} from '../../../domain/utils/contabilidad-multicurrency.util';
import {
  foreignOpenBalance,
  invoiceOpenBalance,
} from '../../../domain/utils/contabilidad-settlement.util';
import {
  purchaseInvoiceState,
  purchasePayableToSupplier,
} from '../helpers/contabilidad-invoice-balance.helper';

type Num = { toString(): string } | number;

function fullDocNumber(series: string, number: string): string {
  return `${series}-${number}`;
}

function amount(value: Num | null | undefined): string {
  return formatPenAmount(Number(value ?? 0));
}

function optionalAmount(value: Num | null | undefined): string | null {
  return value != null ? formatPenAmount(Number(value)) : null;
}

function optionalRate(value: Num | null | undefined): string | null {
  return value != null ? formatExchangeRate(Number(value)) : null;
}

/** Cuenta por pagar del comprobante: 424 para recibos por honorarios, 421 en los demás. */
export function purchasePayableAccountCode(documentType: string): string {
  return documentType === CONTABILIDAD_DOCUMENT_TYPE.RECIBO_HONORARIOS
    ? CONTABILIDAD_FEES_PAYABLE_ACCOUNT_CODE
    : CONTABILIDAD_PAYABLE_ACCOUNT_CODE;
}

interface NoteRow {
  id: string;
  supplierId: string;
  invoiceId: string | null;
  periodId: string;
  series: string;
  number: string;
  issueDate: Date;
  taxAffectation?: string;
  currencyCode?: string;
  exchangeRate?: Num | null;
  foreignTotalAmount?: Num | null;
  taxableBase: Num;
  igvAmount: Num;
  ipmAmount?: Num;
  totalAmount: Num;
  reason: string | null;
  status: string;
  journalEntryId: string | null;
  cancelledAt?: Date | null;
  cancelledBy?: string | null;
  cancelReason?: string | null;
  createdAt: Date;
  supplier: { ruc: string; businessName: string };
  invoice?: { series: string; number: string; documentType?: string } | null;
}

function toNote(
  row: NoteRow,
  documentType: string,
): ContabilidadPurchaseCreditNoteDto {
  return {
    id: row.id,
    supplierId: row.supplierId,
    supplierRuc: row.supplier.ruc,
    supplierName: row.supplier.businessName,
    invoiceId: row.invoiceId,
    invoiceFullNumber: row.invoice
      ? fullDocNumber(row.invoice.series, row.invoice.number)
      : null,
    invoiceDocumentType: row.invoice?.documentType ?? null,
    periodId: row.periodId,
    sunatDocumentCode: sunatDocumentCode(documentType),
    series: row.series,
    number: row.number,
    fullNumber: fullDocNumber(row.series, row.number),
    issueDate: toIsoDate(row.issueDate),
    taxAffectation: row.taxAffectation ?? 'TAXABLE',
    currencyCode: row.currencyCode ?? FUNCTIONAL_CURRENCY,
    exchangeRate: optionalRate(row.exchangeRate),
    foreignTotalAmount: optionalAmount(row.foreignTotalAmount),
    taxableBase: amount(row.taxableBase),
    igvAmount: amount(row.igvAmount),
    ipmAmount: amount(row.ipmAmount),
    totalAmount: amount(row.totalAmount),
    reason: row.reason,
    status: row.status,
    journalEntryId: row.journalEntryId,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancelledBy: row.cancelledBy ?? null,
    cancelReason: row.cancelReason ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export const ContabilidadPurchasesPrismaMapper = {
  toSupplier(
    row: {
      id: string;
      identityDocType?: string;
      ruc: string;
      businessName: string;
      countryCode: string;
      isNonDomiciled: boolean;
      tradeName: string | null;
      address: string | null;
      email: string | null;
      phone: string | null;
      isActive: boolean;
      createdAt: Date;
    },
    payableBalance: number,
    invoiceCount: number,
  ): ContabilidadSupplierDto {
    return {
      id: row.id,
      identityDocType: row.identityDocType ?? '6',
      documentNumber: row.ruc,
      ruc: row.ruc,
      businessName: row.businessName,
      countryCode: row.countryCode,
      isNonDomiciled: row.isNonDomiciled,
      tradeName: row.tradeName,
      address: row.address,
      email: row.email,
      phone: row.phone,
      isActive: row.isActive,
      payableBalance: formatPenAmount(payableBalance),
      invoiceCount,
      createdAt: row.createdAt.toISOString(),
    };
  },

  toInvoice(row: {
    id: string;
    supplierId: string;
    periodId: string;
    documentType: string;
    series: string;
    number: string;
    issueDate: Date;
    accountingDate?: Date;
    dueDate: Date | null;
    taxAffectation: string;
    currencyCode?: string;
    exchangeRate?: Num | null;
    foreignTaxableBase?: Num | null;
    foreignIgvAmount?: Num | null;
    foreignTotalAmount?: Num | null;
    expenseAccountId: string;
    taxableBase: Num;
    igvAmount: Num;
    ipmAmount?: Num;
    taxRatePercent?: Num | null;
    hasIgvCredit?: boolean;
    totalAmount: Num;
    detraccionAmount: Num;
    detraccionPaidAmount?: Num;
    paidAmount: Num;
    creditedAmount?: Num;
    debitedAmount?: Num;
    retentionAmount?: Num;
    perceptionAmount?: Num;
    status: string;
    notes: string | null;
    journalEntryId: string | null;
    cancelledAt: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    createdAt: Date;
    supplier: { ruc: string; businessName: string; identityDocType?: string };
    expenseAccount: { code: string; name: string };
  }): ContabilidadPurchaseInvoiceDto {
    const accumulators = {
      totalAmount: row.totalAmount,
      paidAmount: row.paidAmount,
      creditedAmount: row.creditedAmount ?? 0,
      debitedAmount: row.debitedAmount ?? 0,
      retentionAmount: row.retentionAmount ?? 0,
      perceptionAmount: row.perceptionAmount ?? 0,
      detraccionAmount: row.detraccionAmount,
      detraccionPaidAmount: row.detraccionPaidAmount ?? 0,
    };
    const cancelled = row.status === 'CANCELLED';
    const balance = cancelled
      ? 0
      : invoiceOpenBalance(purchaseInvoiceState(accumulators));
    const payable = cancelled ? 0 : purchasePayableToSupplier(accumulators);
    const ipm = Number(row.ipmAmount ?? 0);
    const foreignBalance =
      (row.currencyCode ?? FUNCTIONAL_CURRENCY) !== FUNCTIONAL_CURRENCY
        ? foreignOpenBalance(balance, Number(row.exchangeRate ?? 0))
        : null;
    return {
      id: row.id,
      supplierId: row.supplierId,
      supplierRuc: row.supplier.ruc,
      supplierDocType: row.supplier.identityDocType ?? '6',
      supplierName: row.supplier.businessName,
      periodId: row.periodId,
      documentType: row.documentType,
      sunatDocumentCode: sunatDocumentCode(row.documentType),
      series: row.series,
      number: row.number,
      fullNumber: fullDocNumber(row.series, row.number),
      issueDate: toIsoDate(row.issueDate),
      accountingDate: toIsoDate(row.accountingDate ?? row.issueDate),
      dueDate: row.dueDate ? toIsoDate(row.dueDate) : null,
      taxAffectation: row.taxAffectation,
      currencyCode: row.currencyCode ?? FUNCTIONAL_CURRENCY,
      exchangeRate: optionalRate(row.exchangeRate),
      foreignTaxableBase: optionalAmount(row.foreignTaxableBase),
      foreignIgvAmount: optionalAmount(row.foreignIgvAmount),
      foreignTotalAmount: optionalAmount(row.foreignTotalAmount),
      foreignBalanceAmount:
        foreignBalance != null ? formatPenAmount(foreignBalance) : null,
      expenseAccountId: row.expenseAccountId,
      expenseAccountCode: row.expenseAccount.code,
      expenseAccountName: row.expenseAccount.name,
      taxableBase: amount(row.taxableBase),
      igvAmount: amount(row.igvAmount),
      igvPartAmount: formatPenAmount(Number(row.igvAmount) - ipm),
      ipmAmount: formatPenAmount(ipm),
      taxRatePercent:
        row.taxRatePercent != null
          ? Number(row.taxRatePercent).toFixed(2)
          : null,
      hasIgvCredit: row.hasIgvCredit ?? true,
      totalAmount: amount(row.totalAmount),
      detraccionAmount: amount(row.detraccionAmount),
      detraccionPaidAmount: amount(row.detraccionPaidAmount),
      paidAmount: amount(row.paidAmount),
      creditedAmount: amount(row.creditedAmount),
      debitedAmount: amount(row.debitedAmount),
      retentionAmount: amount(row.retentionAmount),
      perceptionAmount: amount(row.perceptionAmount),
      balanceAmount: formatPenAmount(balance),
      payableToSupplierAmount: formatPenAmount(payable),
      payableAccountCode: purchasePayableAccountCode(row.documentType),
      status: row.status,
      notes: row.notes,
      journalEntryId: row.journalEntryId,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy ?? null,
      cancelReason: row.cancelReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  },

  toCreditNote(row: NoteRow): ContabilidadPurchaseCreditNoteDto {
    return toNote(row, CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO);
  },

  toDebitNote(row: NoteRow): ContabilidadPurchaseCreditNoteDto {
    return toNote(row, CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO);
  },

  toPayment(row: {
    id: string;
    invoiceId: string;
    periodId: string;
    amount: Num;
    currencyCode?: string;
    foreignAmount?: Num | null;
    exchangeRate?: Num | null;
    cashAmount?: Num | null;
    appliedForeignAmount?: Num | null;
    fxDifference?: Num;
    paymentDate: Date;
    description: string;
    sourceType: string;
    cashBoxId: string | null;
    bankAccountId: string | null;
    treasuryMovementId: string | null;
    status?: string;
    cancelledAt?: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    createdAt: Date;
    invoice: {
      series: string;
      number: string;
      supplier: { ruc: string; businessName: string };
    };
    cashBox?: { code: string } | null;
    bankAccount?: { code: string } | null;
    treasuryMovement?: { journalEntryId: string | null } | null;
  }): ContabilidadPurchasePaymentDto {
    return {
      id: row.id,
      invoiceId: row.invoiceId,
      invoiceFullNumber: fullDocNumber(row.invoice.series, row.invoice.number),
      supplierRuc: row.invoice.supplier.ruc,
      supplierName: row.invoice.supplier.businessName,
      periodId: row.periodId,
      amount: amount(row.amount),
      currencyCode: row.currencyCode ?? FUNCTIONAL_CURRENCY,
      foreignAmount: optionalAmount(row.foreignAmount),
      exchangeRate: optionalRate(row.exchangeRate),
      cashAmount: amount(row.cashAmount ?? row.amount),
      appliedForeignAmount: optionalAmount(row.appliedForeignAmount),
      fxDifference: amount(row.fxDifference),
      paymentDate: toIsoDate(row.paymentDate),
      description: row.description,
      sourceType: row.sourceType,
      cashBoxId: row.cashBoxId,
      cashBoxCode: row.cashBox?.code ?? null,
      bankAccountId: row.bankAccountId,
      bankCode: row.bankAccount?.code ?? null,
      treasuryMovementId: row.treasuryMovementId,
      journalEntryId: row.treasuryMovement?.journalEntryId ?? null,
      status: row.status ?? 'ACTIVE',
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy ?? null,
      cancelReason: row.cancelReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  },
};
