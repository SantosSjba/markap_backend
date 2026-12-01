import { formatDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import type {
  ContabilidadDetraccionDto,
  ContabilidadDetraccionRateDto,
  ContabilidadPerceptionDto,
  ContabilidadRetentionDto,
} from '../../../domain/repositories/contabilidad-taxes.repository';
import { formatPenAmount } from '../../../domain/utils/contabilidad-journal-amounts';

type InvoiceRef = { series: string; number: string } | null | undefined;

function invoiceRef(...refs: InvoiceRef[]): string | null {
  const ref = refs.find((r) => r != null);
  return ref ? `${ref.series}-${ref.number}` : null;
}

export const ContabilidadTaxesPrismaMapper = {
  toDetraccionRate(row: {
    id: string;
    sunatCode: string;
    description: string;
    ratePercent: { toString(): string } | number;
    minAmount: { toString(): string } | number;
    isActive: boolean;
    validFrom?: Date | null;
    validTo?: Date | null;
    annex?: string | null;
  }): ContabilidadDetraccionRateDto {
    return {
      id: row.id,
      sunatCode: row.sunatCode,
      description: row.description,
      ratePercent: formatPenAmount(Number(row.ratePercent)),
      minAmount: formatPenAmount(Number(row.minAmount)),
      isActive: row.isActive,
      validFrom: row.validFrom ? formatDateOnly(row.validFrom) : null,
      validTo: row.validTo ? formatDateOnly(row.validTo) : null,
      annex: row.annex ?? null,
    };
  },

  toDetraccion(row: {
    id: string;
    periodId: string;
    direction?: string;
    purchaseInvoiceId: string | null;
    salesInvoiceId?: string | null;
    rateId: string | null;
    supplierRuc: string;
    supplierName: string;
    certificateNumber: string;
    operationDate: Date;
    baseAmount: { toString(): string } | number;
    ratePercent: { toString(): string } | number;
    amount: { toString(): string } | number;
    status: string;
    paidAt: Date | null;
    treasuryMovementId: string | null;
    journalEntryId: string | null;
    createdAt: Date;
    cancelledAt?: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    purchaseInvoice?: { series: string; number: string } | null;
    salesInvoice?: { series: string; number: string } | null;
    rate?: { description: string } | null;
  }): ContabilidadDetraccionDto {
    return {
      id: row.id,
      periodId: row.periodId,
      direction: row.direction ?? 'PRACTICED',
      purchaseInvoiceId: row.purchaseInvoiceId,
      salesInvoiceId: row.salesInvoiceId ?? null,
      invoiceFullNumber: invoiceRef(row.purchaseInvoice, row.salesInvoice),
      rateId: row.rateId,
      rateDescription: row.rate?.description ?? null,
      supplierRuc: row.supplierRuc,
      supplierName: row.supplierName,
      certificateNumber: row.certificateNumber,
      operationDate: formatDateOnly(row.operationDate),
      baseAmount: formatPenAmount(Number(row.baseAmount)),
      ratePercent: formatPenAmount(Number(row.ratePercent)),
      amount: formatPenAmount(Number(row.amount)),
      status: row.status,
      paidAt: row.paidAt?.toISOString() ?? null,
      treasuryMovementId: row.treasuryMovementId,
      journalEntryId: row.journalEntryId,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy ?? null,
      cancelReason: row.cancelReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  },

  toRetention(row: {
    id: string;
    periodId: string;
    retentionType: string;
    direction?: string;
    counterpartyRuc: string;
    counterpartyName: string;
    documentType: string | null;
    documentSeries: string | null;
    documentNumber: string | null;
    issueDate: Date;
    taxableBase: { toString(): string } | number;
    ratePercent: { toString(): string } | number;
    amount: { toString(): string } | number;
    purchaseInvoiceId: string | null;
    salesInvoiceId?: string | null;
    journalEntryId: string | null;
    status: string;
    createdAt: Date;
    cancelledAt?: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    purchaseInvoice?: { series: string; number: string } | null;
    salesInvoice?: { series: string; number: string } | null;
  }): ContabilidadRetentionDto {
    const fullDocument =
      row.documentSeries && row.documentNumber
        ? `${row.documentSeries}-${row.documentNumber}`
        : row.documentNumber;
    return {
      id: row.id,
      periodId: row.periodId,
      retentionType: row.retentionType,
      direction: row.direction ?? 'PRACTICED',
      counterpartyRuc: row.counterpartyRuc,
      counterpartyName: row.counterpartyName,
      documentType: row.documentType,
      documentSeries: row.documentSeries,
      documentNumber: row.documentNumber,
      fullDocument: fullDocument ?? null,
      issueDate: formatDateOnly(row.issueDate),
      taxableBase: formatPenAmount(Number(row.taxableBase)),
      ratePercent: formatPenAmount(Number(row.ratePercent)),
      amount: formatPenAmount(Number(row.amount)),
      purchaseInvoiceId: row.purchaseInvoiceId,
      salesInvoiceId: row.salesInvoiceId ?? null,
      invoiceFullNumber: invoiceRef(row.purchaseInvoice, row.salesInvoice),
      journalEntryId: row.journalEntryId,
      status: row.status,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy ?? null,
      cancelReason: row.cancelReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  },

  toPerception(row: {
    id: string;
    periodId: string;
    perceptionType: string;
    direction?: string;
    customerRuc: string;
    customerName: string;
    salesInvoiceId: string | null;
    purchaseInvoiceId?: string | null;
    issueDate: Date;
    taxableBase: { toString(): string } | number;
    ratePercent: { toString(): string } | number;
    amount: { toString(): string } | number;
    treasuryMovementId: string | null;
    journalEntryId: string | null;
    status: string;
    createdAt: Date;
    cancelledAt?: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    salesInvoice?: { series: string; number: string } | null;
    purchaseInvoice?: { series: string; number: string } | null;
  }): ContabilidadPerceptionDto {
    return {
      id: row.id,
      periodId: row.periodId,
      perceptionType: row.perceptionType,
      direction: row.direction ?? 'PRACTICED',
      customerRuc: row.customerRuc,
      customerName: row.customerName,
      salesInvoiceId: row.salesInvoiceId,
      purchaseInvoiceId: row.purchaseInvoiceId ?? null,
      invoiceFullNumber: invoiceRef(row.salesInvoice, row.purchaseInvoice),
      issueDate: formatDateOnly(row.issueDate),
      taxableBase: formatPenAmount(Number(row.taxableBase)),
      ratePercent: formatPenAmount(Number(row.ratePercent)),
      amount: formatPenAmount(Number(row.amount)),
      treasuryMovementId: row.treasuryMovementId,
      journalEntryId: row.journalEntryId,
      status: row.status,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy ?? null,
      cancelReason: row.cancelReason ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  },
};
