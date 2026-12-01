import { toIsoDate } from '../../../../../shared/domain/utils/peru-date.util';
import { CONTABILIDAD_DOCUMENT_TYPE } from '../../../domain/constants/contabilidad-documents.defaults';
import type {
  ContabilidadCustomerDto,
  ContabilidadSalesCollectionDto,
  ContabilidadSalesCreditNoteDto,
  ContabilidadSalesDebitNoteDto,
  ContabilidadSalesInvoiceDto,
} from '../../../domain/repositories/contabilidad-sales.repository';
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
import { salesInvoiceState } from '../helpers/contabilidad-invoice-balance.helper';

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

interface NoteRow {
  id: string;
  customerId: string;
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
  customer: { ruc: string; businessName: string };
  invoice?: { series: string; number: string; documentType?: string } | null;
}

function toNote(
  row: NoteRow,
  documentType: string,
): ContabilidadSalesCreditNoteDto {
  return {
    id: row.id,
    customerId: row.customerId,
    customerRuc: row.customer.ruc,
    customerName: row.customer.businessName,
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
    // El estado electrónico lo completa el listado a partir del log CPE.
    electronicStatus: null,
    electronicStatusLabel: null,
    electronicLogId: null,
    createdAt: row.createdAt.toISOString(),
  };
}

export const ContabilidadSalesPrismaMapper = {
  toCustomer(
    row: {
      id: string;
      identityDocType?: string;
      ruc: string;
      businessName: string;
      tradeName: string | null;
      address: string | null;
      email: string | null;
      phone: string | null;
      isActive: boolean;
      createdAt: Date;
    },
    receivableBalance: number,
    invoiceCount: number,
  ): ContabilidadCustomerDto {
    return {
      id: row.id,
      identityDocType: row.identityDocType ?? '6',
      documentNumber: row.ruc,
      ruc: row.ruc,
      businessName: row.businessName,
      tradeName: row.tradeName,
      address: row.address,
      email: row.email,
      phone: row.phone,
      isActive: row.isActive,
      receivableBalance: formatPenAmount(receivableBalance),
      invoiceCount,
      createdAt: row.createdAt.toISOString(),
    };
  },

  toInvoice(row: {
    id: string;
    customerId: string;
    periodId: string;
    documentType: string;
    series: string;
    number: string;
    issueDate: Date;
    dueDate: Date | null;
    taxAffectation: string;
    currencyCode?: string;
    exchangeRate?: Num | null;
    foreignTaxableBase?: Num | null;
    foreignIgvAmount?: Num | null;
    foreignTotalAmount?: Num | null;
    incomeAccountId: string;
    taxableBase: Num;
    igvAmount: Num;
    ipmAmount?: Num;
    taxRatePercent?: Num | null;
    totalAmount: Num;
    collectedAmount: Num;
    creditedAmount?: Num;
    debitedAmount?: Num;
    retentionAmount?: Num;
    detraccionAmount?: Num;
    perceptionAmount?: Num;
    status: string;
    electronicStatus?: string;
    electronicLogId?: string | null;
    notes: string | null;
    journalEntryId: string | null;
    cancelledAt: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    createdAt: Date;
    customer: { ruc: string; businessName: string; identityDocType?: string };
    incomeAccount: { code: string; name: string };
  }): ContabilidadSalesInvoiceDto {
    const balance = invoiceOpenBalance(
      salesInvoiceState({
        totalAmount: row.totalAmount,
        collectedAmount: row.collectedAmount,
        creditedAmount: row.creditedAmount ?? 0,
        debitedAmount: row.debitedAmount ?? 0,
        retentionAmount: row.retentionAmount ?? 0,
        perceptionAmount: row.perceptionAmount ?? 0,
        detraccionAmount: row.detraccionAmount ?? 0,
      }),
    );
    const cancelled = row.status === 'CANCELLED';
    const openBalance = cancelled ? 0 : balance;
    const ipm = Number(row.ipmAmount ?? 0);
    const foreignBalance =
      (row.currencyCode ?? FUNCTIONAL_CURRENCY) !== FUNCTIONAL_CURRENCY
        ? foreignOpenBalance(openBalance, Number(row.exchangeRate ?? 0))
        : null;
    return {
      id: row.id,
      customerId: row.customerId,
      customerRuc: row.customer.ruc,
      customerDocType: row.customer.identityDocType ?? '6',
      customerName: row.customer.businessName,
      periodId: row.periodId,
      documentType: row.documentType,
      sunatDocumentCode: sunatDocumentCode(row.documentType),
      series: row.series,
      number: row.number,
      fullNumber: fullDocNumber(row.series, row.number),
      issueDate: toIsoDate(row.issueDate),
      dueDate: row.dueDate ? toIsoDate(row.dueDate) : null,
      taxAffectation: row.taxAffectation,
      currencyCode: row.currencyCode ?? FUNCTIONAL_CURRENCY,
      exchangeRate: optionalRate(row.exchangeRate),
      foreignTaxableBase: optionalAmount(row.foreignTaxableBase),
      foreignIgvAmount: optionalAmount(row.foreignIgvAmount),
      foreignTotalAmount: optionalAmount(row.foreignTotalAmount),
      foreignBalanceAmount:
        foreignBalance != null ? formatPenAmount(foreignBalance) : null,
      incomeAccountId: row.incomeAccountId,
      incomeAccountCode: row.incomeAccount.code,
      incomeAccountName: row.incomeAccount.name,
      taxableBase: amount(row.taxableBase),
      igvAmount: amount(row.igvAmount),
      igvPartAmount: formatPenAmount(Number(row.igvAmount) - ipm),
      ipmAmount: formatPenAmount(ipm),
      taxRatePercent:
        row.taxRatePercent != null
          ? Number(row.taxRatePercent).toFixed(2)
          : null,
      totalAmount: amount(row.totalAmount),
      collectedAmount: amount(row.collectedAmount),
      creditedAmount: amount(row.creditedAmount),
      debitedAmount: amount(row.debitedAmount),
      retentionAmount: amount(row.retentionAmount),
      detraccionAmount: amount(row.detraccionAmount),
      perceptionAmount: amount(row.perceptionAmount),
      balanceAmount: formatPenAmount(openBalance),
      status: row.status,
      electronicStatus: row.electronicStatus ?? 'NONE',
      electronicLogId: row.electronicLogId ?? null,
      notes: row.notes,
      journalEntryId: row.journalEntryId,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy ?? null,
      cancelReason: row.cancelReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  },

  toCreditNote(row: NoteRow): ContabilidadSalesCreditNoteDto {
    return toNote(row, CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO);
  },

  toDebitNote(row: NoteRow): ContabilidadSalesDebitNoteDto {
    return toNote(row, CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO);
  },

  toCollection(row: {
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
    collectionDate: Date;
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
      customer: { ruc: string; businessName: string };
    };
    cashBox?: { code: string } | null;
    bankAccount?: { code: string } | null;
    treasuryMovement?: { journalEntryId: string | null } | null;
  }): ContabilidadSalesCollectionDto {
    return {
      id: row.id,
      invoiceId: row.invoiceId,
      invoiceFullNumber: fullDocNumber(row.invoice.series, row.invoice.number),
      customerRuc: row.invoice.customer.ruc,
      customerName: row.invoice.customer.businessName,
      periodId: row.periodId,
      amount: amount(row.amount),
      currencyCode: row.currencyCode ?? FUNCTIONAL_CURRENCY,
      foreignAmount: optionalAmount(row.foreignAmount),
      exchangeRate: optionalRate(row.exchangeRate),
      cashAmount: amount(row.cashAmount ?? row.amount),
      appliedForeignAmount: optionalAmount(row.appliedForeignAmount),
      fxDifference: amount(row.fxDifference),
      collectionDate: toIsoDate(row.collectionDate),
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
