import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { parseDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import {
  Atomic,
  PrismaService,
} from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_DOCUMENT_STATUS,
  CONTABILIDAD_DOCUMENT_TYPE,
  CONTABILIDAD_IDENTITY_DOC_TYPE,
  CONTABILIDAD_NO_IGV_CREDIT_DOCUMENT_TYPES,
  type ContabilidadIdentityDocType,
} from '../../../domain/constants/contabilidad-documents.defaults';
import { CONTABILIDAD_JOURNAL_SOURCE_TYPE } from '../../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_ACCOUNTS } from '../../../domain/constants/contabilidad-pcge-accounts';
import {
  CONTABILIDAD_IGV_ACCOUNT_CODE,
  CONTABILIDAD_IPM_CREDIT_ACCOUNT_CODE,
  CONTABILIDAD_PURCHASE_CREDIT_NOTE_STATUS,
  CONTABILIDAD_PURCHASE_DEBIT_NOTE_STATUS,
  CONTABILIDAD_PURCHASE_STATUS,
  CONTABILIDAD_PURCHASE_TAX_AFFECTATION,
} from '../../../domain/constants/contabilidad-purchases.defaults';
import {
  CONTABILIDAD_RETENTION_TYPE,
  CONTABILIDAD_TAX_RECORD_STATUS,
  CONTABILIDAD_WITHHOLDING_DIRECTION,
} from '../../../domain/constants/contabilidad-taxes.defaults';
import {
  CONTABILIDAD_TREASURY_MOVEMENT_TYPE,
  CONTABILIDAD_TREASURY_ORIGIN_TYPE,
  CONTABILIDAD_TREASURY_SOURCE_TYPE,
} from '../../../domain/constants/contabilidad-treasury.defaults';
import type { ContabilidadAccountRepository } from '../../../domain/repositories/contabilidad-account.repository';
import { CONTABILIDAD_ACCOUNT_REPOSITORY } from '../../../domain/repositories/contabilidad-account.repository';
import type {
  ContabilidadJournalLineInput,
  ContabilidadJournalRepository,
} from '../../../domain/repositories/contabilidad-journal.repository';
import { CONTABILIDAD_JOURNAL_REPOSITORY } from '../../../domain/repositories/contabilidad-journal.repository';
import type {
  CancelPurchaseDocumentInput,
  ContabilidadPurchaseCreditNoteDto,
  ContabilidadPurchaseDebitNoteDto,
  ContabilidadPurchaseInvoiceDto,
  ContabilidadPurchasePaymentDto,
  ContabilidadPurchasesRepository,
  ContabilidadSupplierDto,
  CreatePurchaseCreditNoteInput,
  CreatePurchaseDebitNoteInput,
  CreatePurchaseInvoiceInput,
  CreatePurchasePaymentInput,
  CreateSupplierInput,
  ListPurchaseCreditNotesFilters,
  ListPurchaseDebitNotesFilters,
  ListPurchaseInvoicesFilters,
  ListPurchasePaymentsFilters,
  ListSuppliersFilters,
  UpdateSupplierInput,
} from '../../../domain/repositories/contabilidad-purchases.repository';
import type {
  ContabilidadTreasuryRepository,
  TreasuryOffsetLineInput,
} from '../../../domain/repositories/contabilidad-treasury.repository';
import { CONTABILIDAD_TREASURY_REPOSITORY } from '../../../domain/repositories/contabilidad-treasury.repository';
import { normalizeDocumentType } from '../../../domain/utils/contabilidad-document-series.util';
import { inferIdentityDocType } from '../../../domain/utils/contabilidad-identity-document.util';
import {
  parsePenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';
import {
  CONTABILIDAD_RATE_NATURE,
  FUNCTIONAL_CURRENCY,
  normalizeCurrencyCode,
} from '../../../domain/utils/contabilidad-multicurrency.util';
import {
  computeDocumentAmounts,
  computeFxSettlement,
  creditNoteCapViolation,
  invoiceOpenBalance,
  type DocumentAmounts,
  type DocumentTaxRate,
} from '../../../domain/utils/contabilidad-settlement.util';
import { computeRenta4taRetention } from '../../../domain/utils/contabilidad-withholding.util';
import {
  applyPurchaseInvoiceDelta,
  lockPurchaseInvoice,
  purchaseInvoiceState,
  purchasePayableToSupplier,
} from '../helpers/contabilidad-invoice-balance.helper';
import {
  resolveDayExchangeRate,
  resolveInvoiceCurrency,
} from '../helpers/contabilidad-invoice-multicurrency.helper';
import {
  ContabilidadPurchasesPrismaMapper,
  purchasePayableAccountCode,
} from '../mappers/contabilidad-purchases-prisma.mapper';

const supplierInclude = {
  invoices: {
    where: { status: { not: CONTABILIDAD_PURCHASE_STATUS.CANCELLED } },
    select: {
      totalAmount: true,
      paidAmount: true,
      creditedAmount: true,
      debitedAmount: true,
      retentionAmount: true,
      perceptionAmount: true,
      detraccionPaidAmount: true,
    },
  },
  creditNotes: {
    where: {
      status: CONTABILIDAD_PURCHASE_CREDIT_NOTE_STATUS.ACTIVE,
      invoiceId: null,
    },
    select: { totalAmount: true },
  },
  debitNotes: {
    where: {
      status: CONTABILIDAD_PURCHASE_DEBIT_NOTE_STATUS.ACTIVE,
      invoiceId: null,
    },
    select: { totalAmount: true },
  },
} as const;

const supplierSummary = {
  select: { ruc: true, businessName: true, identityDocType: true },
} as const;

const noteInclude = {
  supplier: supplierSummary,
  invoice: { select: { series: true, number: true, documentType: true } },
} as const;

const invoiceInclude = {
  supplier: supplierSummary,
  expenseAccount: { select: { code: true, name: true } },
} as const;

const paymentInclude = {
  invoice: {
    select: {
      series: true,
      number: true,
      supplier: { select: { ruc: true, businessName: true } },
    },
  },
  cashBox: { select: { code: true } },
  bankAccount: { select: { code: true } },
  treasuryMovement: { select: { journalEntryId: true } },
} as const;

type Num = { toString(): string } | number;

/**
 * Saldo del proveedor sin recorte (negativo = saldo a favor): saldos de sus
 * comprobantes vigentes menos NC antiguas sin comprobante, más ND sin comprobante.
 */
function computeSupplierBalance(
  invoices: {
    totalAmount: Num;
    paidAmount: Num;
    creditedAmount: Num;
    debitedAmount: Num;
    retentionAmount: Num;
    perceptionAmount: Num;
    detraccionPaidAmount: Num;
  }[],
  unlinkedCreditNotes: { totalAmount: Num }[],
  unlinkedDebitNotes: { totalAmount: Num }[],
): number {
  const invoiceBalance = invoices.reduce(
    (sum, inv) => sum + invoiceOpenBalance(purchaseInvoiceState(inv)),
    0,
  );
  const credit = unlinkedCreditNotes.reduce(
    (sum, nc) => sum + Number(nc.totalAmount),
    0,
  );
  const debit = unlinkedDebitNotes.reduce(
    (sum, nd) => sum + Number(nd.totalAmount),
    0,
  );
  return roundPenAmount(invoiceBalance - credit + debit);
}

function optionalNumber(value: number | string | null | undefined) {
  if (value === undefined || value === null || value === '') return null;
  const n = parsePenAmount(value);
  return Number.isNaN(n) ? null : n;
}

type NoteKind = 'CREDIT' | 'DEBIT';

@Injectable()
export class ContabilidadPurchasesPrismaRepository implements ContabilidadPurchasesRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTABILIDAD_JOURNAL_REPOSITORY)
    private readonly journal: ContabilidadJournalRepository,
    @Inject(CONTABILIDAD_ACCOUNT_REPOSITORY)
    private readonly accounts: ContabilidadAccountRepository,
    @Inject(CONTABILIDAD_TREASURY_REPOSITORY)
    private readonly treasury: ContabilidadTreasuryRepository,
  ) {}

  private async resolveAccountId(
    applicationId: string,
    code: string,
  ): Promise<string> {
    const account = await this.accounts.findByCode(applicationId, code);
    if (!account?.isActive || !account.isMovement) {
      throw new Error(`Cuenta PCGE ${code} no disponible`);
    }
    return account.id;
  }

  // ───────────────────────── Proveedores ─────────────────────────

  async listSuppliers(
    applicationId: string,
    filters: ListSuppliersFilters,
  ): Promise<ContabilidadSupplierDto[]> {
    const q = filters.search?.trim();
    const rows = await this.prisma.contabilidadSupplier.findMany({
      where: {
        applicationId,
        ...(filters.activeOnly ? { isActive: true } : {}),
        ...(q
          ? {
              OR: [
                { ruc: { contains: q, mode: 'insensitive' } },
                { businessName: { contains: q, mode: 'insensitive' } },
                { tradeName: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: supplierInclude,
      orderBy: [{ businessName: 'asc' }],
    });

    return rows.map((row) =>
      ContabilidadPurchasesPrismaMapper.toSupplier(
        row,
        computeSupplierBalance(row.invoices, row.creditNotes, row.debitNotes),
        row.invoices.length,
      ),
    );
  }

  async findSupplierById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadSupplierDto | null> {
    const row = await this.prisma.contabilidadSupplier.findFirst({
      where: { applicationId, id },
      include: supplierInclude,
    });
    if (!row) return null;
    return ContabilidadPurchasesPrismaMapper.toSupplier(
      row,
      computeSupplierBalance(row.invoices, row.creditNotes, row.debitNotes),
      row.invoices.length,
    );
  }

  async createSupplier(
    applicationId: string,
    input: CreateSupplierInput,
  ): Promise<ContabilidadSupplierDto> {
    const documentNumber = (input.documentNumber ?? input.ruc ?? '')
      .trim()
      .toUpperCase();
    const identityDocType: ContabilidadIdentityDocType =
      (input.identityDocType?.trim() as ContabilidadIdentityDocType) ||
      (input.isNonDomiciled
        ? CONTABILIDAD_IDENTITY_DOC_TYPE.OTHER
        : inferIdentityDocType(documentNumber));
    const row = await this.prisma.contabilidadSupplier.create({
      data: {
        applicationId,
        identityDocType,
        ruc: documentNumber,
        businessName: input.businessName.trim(),
        countryCode: input.countryCode?.trim().toUpperCase() || 'PE',
        isNonDomiciled: input.isNonDomiciled ?? false,
        tradeName: input.tradeName?.trim() || null,
        address: input.address?.trim() || null,
        email: input.email?.trim() || null,
        phone: input.phone?.trim() || null,
      },
      include: supplierInclude,
    });
    return ContabilidadPurchasesPrismaMapper.toSupplier(row, 0, 0);
  }

  async updateSupplier(
    applicationId: string,
    id: string,
    input: UpdateSupplierInput,
  ): Promise<ContabilidadSupplierDto> {
    const existing = await this.prisma.contabilidadSupplier.findFirst({
      where: { applicationId, id },
      select: { id: true },
    });
    if (!existing) throw new Error('Proveedor no encontrado.');
    const row = await this.prisma.contabilidadSupplier.update({
      where: { id },
      data: {
        ...(input.businessName !== undefined
          ? { businessName: input.businessName.trim() }
          : {}),
        ...(input.countryCode !== undefined
          ? { countryCode: input.countryCode.trim().toUpperCase() }
          : {}),
        ...(input.isNonDomiciled !== undefined
          ? { isNonDomiciled: input.isNonDomiciled }
          : {}),
        ...(input.tradeName !== undefined
          ? { tradeName: input.tradeName?.trim() || null }
          : {}),
        ...(input.address !== undefined
          ? { address: input.address?.trim() || null }
          : {}),
        ...(input.email !== undefined
          ? { email: input.email?.trim() || null }
          : {}),
        ...(input.phone !== undefined
          ? { phone: input.phone?.trim() || null }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: supplierInclude,
    });
    return ContabilidadPurchasesPrismaMapper.toSupplier(
      row,
      computeSupplierBalance(row.invoices, row.creditNotes, row.debitNotes),
      row.invoices.length,
    );
  }

  // ───────────────────────── Comprobantes ─────────────────────────

  async listInvoices(
    applicationId: string,
    filters: ListPurchaseInvoicesFilters,
  ): Promise<ContabilidadPurchaseInvoiceDto[]> {
    const q = filters.search?.trim();
    const rows = await this.prisma.contabilidadPurchaseInvoice.findMany({
      where: {
        applicationId,
        ...(filters.periodId ? { periodId: filters.periodId } : {}),
        ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.documentType
          ? { documentType: normalizeDocumentType(filters.documentType) }
          : {}),
        ...(q
          ? {
              OR: [
                { series: { contains: q, mode: 'insensitive' } },
                { number: { contains: q, mode: 'insensitive' } },
                {
                  supplier: {
                    businessName: { contains: q, mode: 'insensitive' },
                  },
                },
                { supplier: { ruc: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: invoiceInclude,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => ContabilidadPurchasesPrismaMapper.toInvoice(row));
  }

  async findInvoiceById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadPurchaseInvoiceDto | null> {
    const row = await this.prisma.contabilidadPurchaseInvoice.findFirst({
      where: { applicationId, id },
      include: invoiceInclude,
    });
    return row ? ContabilidadPurchasesPrismaMapper.toInvoice(row) : null;
  }

  /**
   * Registro de compra. Factura: cargo a gasto/compra, 40111 (IGV) y 40112
   * (IPM) como crédito fiscal, abono a 421. Boleta, ticket u otros: sin crédito
   * fiscal, el IGV va al costo. Recibo por honorarios: abono a 424 y, si supera
   * S/ 1,500, retención de renta de 4ta categoría 8% (Dr 424 / Cr 40172).
   */
  @Atomic()
  async createInvoiceWithJournal(
    applicationId: string,
    input: CreatePurchaseInvoiceInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchaseInvoiceDto> {
    const supplier = await this.prisma.contabilidadSupplier.findFirst({
      where: { applicationId, id: input.supplierId, isActive: true },
    });
    if (!supplier) throw new Error('Proveedor no encontrado');

    const documentType = normalizeDocumentType(input.documentType);
    const isFees =
      documentType === CONTABILIDAD_DOCUMENT_TYPE.RECIBO_HONORARIOS;
    const hasIgvCredit = !(
      CONTABILIDAD_NO_IGV_CREDIT_DOCUMENT_TYPES as readonly string[]
    ).includes(documentType);
    const accountingDate = input.accountingDate?.trim() || input.issueDate;

    const fx = await resolveInvoiceCurrency(
      this.prisma,
      applicationId,
      {
        currencyCode: input.currencyCode,
        exchangeRate: input.exchangeRate,
        foreignTaxableBase: input.foreignTaxableBase,
        taxableBase: input.taxableBase,
        issueDate: input.issueDate,
      },
      CONTABILIDAD_RATE_NATURE.PURCHASE,
    );
    const amounts = computeDocumentAmounts({
      taxableBase: fx.documentTaxableBase,
      // Los honorarios (renta de 4ta) no están gravados con IGV.
      taxable:
        !isFees &&
        input.taxAffectation === CONTABILIDAD_PURCHASE_TAX_AFFECTATION.TAXABLE,
      rate: taxRate,
      igvOverride: isFees ? null : optionalNumber(input.igvAmount),
      exchangeRate: fx.exchangeRate,
    });

    const invoiceId = randomUUID();
    const series = input.series.trim().toUpperCase();
    const number = input.number.trim();
    const auxiliaryDoc = `${series}-${number}`;
    const payableAccountId = await this.resolveAccountId(
      applicationId,
      purchasePayableAccountCode(documentType),
    );
    const lines = await this.documentLines(applicationId, {
      kind: 'INVOICE',
      amounts,
      hasIgvCredit,
      currencyCode: fx.currencyCode,
      exchangeRate: fx.exchangeRate,
      expenseAccountId: input.expenseAccountId,
      payableAccountId,
      auxiliaryRuc: supplier.ruc,
      auxiliaryDoc,
    });

    const renta4ta = isFees
      ? computeRenta4taRetention({
          grossFee: amounts.totalAmount,
          supplierHasSuspension: input.renta4taSuspended ?? false,
        })
      : null;
    if (renta4ta?.applies) {
      lines.push(
        {
          accountId: payableAccountId,
          debit: renta4ta.amount,
          auxiliaryRuc: supplier.ruc,
          auxiliaryDoc,
          description: 'Retención de renta de 4ta categoría (8%)',
        },
        {
          accountId: await this.resolveAccountId(
            applicationId,
            CONTABILIDAD_ACCOUNTS.INCOME_TAX_FOURTH_CATEGORY,
          ),
          credit: renta4ta.amount,
          auxiliaryRuc: supplier.ruc,
          auxiliaryDoc,
        },
      );
    }

    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: accountingDate,
        description: `Compra ${auxiliaryDoc} — ${supplier.businessName}`,
        lines,
        sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PURCHASE_INVOICE,
        sourceId: invoiceId,
      },
      createdBy,
    );

    await this.prisma.contabilidadPurchaseInvoice.create({
      data: {
        id: invoiceId,
        applicationId,
        supplierId: input.supplierId,
        periodId: input.periodId,
        documentType,
        series,
        number,
        issueDate: parseDateOnly(input.issueDate),
        accountingDate: parseDateOnly(accountingDate),
        dueDate: input.dueDate ? parseDateOnly(input.dueDate) : null,
        taxAffectation: isFees
          ? CONTABILIDAD_PURCHASE_TAX_AFFECTATION.NON_TAXABLE
          : input.taxAffectation,
        currencyCode: fx.currencyCode,
        exchangeRate: fx.exchangeRate,
        foreignTaxableBase: amounts.foreignTaxableBase,
        foreignIgvAmount: amounts.foreignIgvAmount,
        foreignTotalAmount: amounts.foreignTotalAmount,
        expenseAccountId: input.expenseAccountId,
        taxableBase: amounts.taxableBase,
        igvAmount: amounts.igvAmount,
        ipmAmount: amounts.ipmPart,
        taxRatePercent: amounts.ratePercent,
        hasIgvCredit,
        totalAmount: amounts.totalAmount,
        detraccionAmount: 0,
        paidAmount: 0,
        retentionAmount: renta4ta?.applies ? renta4ta.amount : 0,
        status: renta4ta?.applies
          ? CONTABILIDAD_PURCHASE_STATUS.PARTIAL
          : CONTABILIDAD_PURCHASE_STATUS.PENDING,
        notes: input.notes?.trim() || null,
        journalEntryId: journal.id,
        createdBy: createdBy ?? null,
      },
    });

    if (renta4ta?.applies) {
      // Registro de la retención practicada (PLAME / PDT 621 casilla de 4ta).
      await this.prisma.contabilidadRetention.create({
        data: {
          applicationId,
          periodId: input.periodId,
          retentionType: CONTABILIDAD_RETENTION_TYPE.RENTA,
          direction: CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED,
          counterpartyRuc: supplier.ruc,
          counterpartyName: supplier.businessName,
          documentType,
          documentSeries: series,
          documentNumber: number,
          issueDate: parseDateOnly(input.issueDate),
          taxableBase: renta4ta.base,
          ratePercent: renta4ta.ratePercent,
          amount: renta4ta.amount,
          purchaseInvoiceId: invoiceId,
          journalEntryId: journal.id,
          status: CONTABILIDAD_TAX_RECORD_STATUS.ACTIVE,
          createdBy: createdBy ?? null,
        },
      });
    }

    const row = await this.prisma.contabilidadPurchaseInvoice.findUniqueOrThrow(
      { where: { id: invoiceId }, include: invoiceInclude },
    );
    return ContabilidadPurchasesPrismaMapper.toInvoice(row);
  }

  /**
   * Líneas del asiento de compra o nota. Factura/ND: cargo a gasto, crédito
   * fiscal 40111/40112 (si corresponde) y abono a 421/424 por el total (con su
   * importe en moneda extranjera). NC: lo inverso.
   */
  private async documentLines(
    applicationId: string,
    input: {
      kind: 'INVOICE' | 'CREDIT' | 'DEBIT';
      amounts: DocumentAmounts;
      hasIgvCredit: boolean;
      currencyCode: string;
      exchangeRate: number | null;
      expenseAccountId: string;
      payableAccountId: string;
      auxiliaryRuc: string;
      auxiliaryDoc: string;
    },
  ): Promise<ContabilidadJournalLineInput[]> {
    const reverse = input.kind === 'CREDIT';
    const side = (value: number, normal: 'debit' | 'credit') => {
      const actual = reverse
        ? normal === 'debit'
          ? 'credit'
          : 'debit'
        : normal;
      return actual === 'debit' ? { debit: value } : { credit: value };
    };
    const { amounts } = input;
    const isForeign =
      input.currencyCode !== FUNCTIONAL_CURRENCY &&
      input.exchangeRate != null &&
      amounts.foreignTotalAmount != null;
    const expense = input.hasIgvCredit
      ? amounts.taxableBase
      : amounts.totalAmount;
    const lines: ContabilidadJournalLineInput[] = [
      {
        accountId: input.expenseAccountId,
        ...side(expense, 'debit'),
        auxiliaryRuc: input.auxiliaryRuc,
        auxiliaryDoc: input.auxiliaryDoc,
      },
    ];
    if (input.hasIgvCredit && amounts.igvPart > 0)
      lines.push({
        accountId: await this.resolveAccountId(
          applicationId,
          CONTABILIDAD_IGV_ACCOUNT_CODE,
        ),
        ...side(amounts.igvPart, 'debit'),
        auxiliaryDoc: input.auxiliaryDoc,
      });
    if (input.hasIgvCredit && amounts.ipmPart > 0)
      lines.push({
        accountId: await this.resolveAccountId(
          applicationId,
          CONTABILIDAD_IPM_CREDIT_ACCOUNT_CODE,
        ),
        ...side(amounts.ipmPart, 'debit'),
        auxiliaryDoc: input.auxiliaryDoc,
      });
    const payable: ContabilidadJournalLineInput = {
      accountId: input.payableAccountId,
      ...side(amounts.totalAmount, 'credit'),
      ...(isForeign
        ? {
            foreignCurrency: input.currencyCode,
            foreignAmount: amounts.foreignTotalAmount,
            exchangeRate: input.exchangeRate,
          }
        : {}),
      auxiliaryRuc: input.auxiliaryRuc,
      auxiliaryDoc: input.auxiliaryDoc,
    };
    return reverse ? [payable, ...lines] : [...lines, payable];
  }

  @Atomic()
  async cancelInvoice(
    applicationId: string,
    id: string,
    input: CancelPurchaseDocumentInput = {},
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchaseInvoiceDto> {
    await lockPurchaseInvoice(this.prisma, id);
    const existing = await this.prisma.contabilidadPurchaseInvoice.findFirst({
      where: { applicationId, id },
    });
    if (!existing) throw new Error('Factura no encontrada');
    if (existing.status === CONTABILIDAD_PURCHASE_STATUS.CANCELLED)
      throw new Error('Factura ya anulada');
    if (Number(existing.paidAmount) > 0)
      throw new Error(
        'No se puede anular una factura con pagos: anule primero los pagos.',
      );
    if (
      Number(existing.creditedAmount) > 0 ||
      Number(existing.debitedAmount) > 0
    )
      throw new Error(
        'La factura tiene notas de crédito o débito vigentes: anúlelas primero.',
      );
    // La retención de 4ta generada con el propio asiento se anula junto con él.
    const ownRetentions = existing.journalEntryId
      ? await this.prisma.contabilidadRetention.findMany({
          where: {
            applicationId,
            purchaseInvoiceId: id,
            journalEntryId: existing.journalEntryId,
            status: CONTABILIDAD_TAX_RECORD_STATUS.ACTIVE,
          },
        })
      : [];
    const ownRetentionTotal = ownRetentions.reduce(
      (sum, r) => sum + Number(r.amount),
      0,
    );
    if (
      Number(existing.retentionAmount) - ownRetentionTotal > 0.001 ||
      Number(existing.detraccionAmount) > 0 ||
      Number(existing.perceptionAmount) > 0
    )
      throw new Error(
        'La factura tiene retenciones, detracciones o percepciones vigentes: anúlelas primero en Tributos.',
      );
    // La anulación revierte el asiento para que no siga en los estados financieros.
    if (existing.journalEntryId)
      await this.journal.reverse(
        applicationId,
        existing.journalEntryId,
        cancelledBy ?? null,
        {
          origin: 'DOCUMENT',
          reason: input.reason ?? null,
          reversalDate: input.reversalDate ?? null,
        },
      );
    if (ownRetentions.length)
      await this.prisma.contabilidadRetention.updateMany({
        where: { id: { in: ownRetentions.map((r) => r.id) } },
        data: {
          status: CONTABILIDAD_TAX_RECORD_STATUS.CANCELLED,
          updatedBy: cancelledBy ?? null,
        },
      });

    const row = await this.prisma.contabilidadPurchaseInvoice.update({
      where: { id },
      data: {
        status: CONTABILIDAD_PURCHASE_STATUS.CANCELLED,
        cancelledAt: new Date(),
        cancelledBy: cancelledBy ?? null,
        cancelReason: input.reason?.trim() || null,
        updatedBy: cancelledBy ?? null,
      },
      include: invoiceInclude,
    });
    return ContabilidadPurchasesPrismaMapper.toInvoice(row);
  }

  // ───────────────────────── Notas de crédito y débito ─────────────────────────

  private noteFilters(filters: ListPurchaseCreditNotesFilters) {
    const q = filters.search?.trim();
    return {
      ...(filters.periodId ? { periodId: filters.periodId } : {}),
      ...(filters.supplierId ? { supplierId: filters.supplierId } : {}),
      ...(filters.invoiceId ? { invoiceId: filters.invoiceId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(q
        ? {
            OR: [
              { series: { contains: q, mode: 'insensitive' as const } },
              { number: { contains: q, mode: 'insensitive' as const } },
              {
                supplier: {
                  businessName: { contains: q, mode: 'insensitive' as const },
                },
              },
            ],
          }
        : {}),
    };
  }

  async listCreditNotes(
    applicationId: string,
    filters: ListPurchaseCreditNotesFilters,
  ): Promise<ContabilidadPurchaseCreditNoteDto[]> {
    const rows = await this.prisma.contabilidadPurchaseCreditNote.findMany({
      where: { applicationId, ...this.noteFilters(filters) },
      include: noteInclude,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) =>
      ContabilidadPurchasesPrismaMapper.toCreditNote(row),
    );
  }

  async listDebitNotes(
    applicationId: string,
    filters: ListPurchaseDebitNotesFilters,
  ): Promise<ContabilidadPurchaseDebitNoteDto[]> {
    const rows = await this.prisma.contabilidadPurchaseDebitNote.findMany({
      where: { applicationId, ...this.noteFilters(filters) },
      include: noteInclude,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) =>
      ContabilidadPurchasesPrismaMapper.toDebitNote(row),
    );
  }

  @Atomic()
  async createCreditNoteWithJournal(
    applicationId: string,
    input: CreatePurchaseCreditNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchaseCreditNoteDto> {
    const id = await this.createNote(
      applicationId,
      'CREDIT',
      input,
      taxRate,
      createdBy,
    );
    const row =
      await this.prisma.contabilidadPurchaseCreditNote.findUniqueOrThrow({
        where: { id },
        include: noteInclude,
      });
    return ContabilidadPurchasesPrismaMapper.toCreditNote(row);
  }

  @Atomic()
  async createDebitNoteWithJournal(
    applicationId: string,
    input: CreatePurchaseDebitNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchaseDebitNoteDto> {
    const id = await this.createNote(
      applicationId,
      'DEBIT',
      input,
      taxRate,
      createdBy,
    );
    const row =
      await this.prisma.contabilidadPurchaseDebitNote.findUniqueOrThrow({
        where: { id },
        include: noteInclude,
      });
    return ContabilidadPurchasesPrismaMapper.toDebitNote(row);
  }

  /**
   * NC/ND del proveedor aplicada a un único comprobante (bloqueado): hereda
   * moneda, TC, afectación y crédito fiscal; la NC no supera el saldo.
   */
  private async createNote(
    applicationId: string,
    kind: NoteKind,
    input: CreatePurchaseCreditNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<string> {
    if (!input.invoiceId)
      throw new Error('Indique el comprobante que modifica la nota.');
    await lockPurchaseInvoice(this.prisma, input.invoiceId);
    const invoice = await this.prisma.contabilidadPurchaseInvoice.findFirst({
      where: { applicationId, id: input.invoiceId },
      include: { supplier: true },
    });
    if (!invoice) throw new Error('Factura vinculada no encontrada');
    if (input.supplierId && input.supplierId !== invoice.supplierId)
      throw new Error('El comprobante no pertenece al proveedor indicado.');
    if (invoice.status === CONTABILIDAD_PURCHASE_STATUS.CANCELLED)
      throw new Error('El comprobante está anulado.');

    const currencyCode = normalizeCurrencyCode(invoice.currencyCode);
    const exchangeRate =
      currencyCode !== FUNCTIONAL_CURRENCY && invoice.exchangeRate != null
        ? Number(invoice.exchangeRate)
        : null;
    const base = parsePenAmount(input.taxableBase);
    if (Number.isNaN(base) || base <= 0)
      throw new Error('Base imponible debe ser mayor a cero.');
    const amounts = computeDocumentAmounts({
      taxableBase: base,
      taxable:
        invoice.taxAffectation ===
        CONTABILIDAD_PURCHASE_TAX_AFFECTATION.TAXABLE,
      rate: taxRate,
      igvOverride: optionalNumber(input.igvAmount),
      exchangeRate,
    });
    if (kind === 'CREDIT') {
      const capError = creditNoteCapViolation(
        amounts.totalAmount,
        invoiceOpenBalance(purchaseInvoiceState(invoice)),
      );
      if (capError) throw new Error(capError);
    }

    const noteId = randomUUID();
    const series = input.series.trim().toUpperCase();
    const number = input.number.trim();
    const auxiliaryDoc = `${series}-${number}`;
    const lines = await this.documentLines(applicationId, {
      kind,
      amounts,
      hasIgvCredit: invoice.hasIgvCredit,
      currencyCode,
      exchangeRate,
      expenseAccountId: invoice.expenseAccountId,
      payableAccountId: await this.resolveAccountId(
        applicationId,
        purchasePayableAccountCode(invoice.documentType),
      ),
      auxiliaryRuc: invoice.supplier.ruc,
      auxiliaryDoc,
    });
    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: input.issueDate,
        description: `${kind === 'CREDIT' ? 'NC' : 'ND'} compra ${auxiliaryDoc} (modifica ${invoice.series}-${invoice.number}) — ${invoice.supplier.businessName}`,
        lines,
        sourceType:
          kind === 'CREDIT'
            ? CONTABILIDAD_JOURNAL_SOURCE_TYPE.PURCHASE_CREDIT_NOTE
            : CONTABILIDAD_JOURNAL_SOURCE_TYPE.PURCHASE_DEBIT_NOTE,
        sourceId: noteId,
      },
      createdBy,
    );

    const data = {
      id: noteId,
      applicationId,
      supplierId: invoice.supplierId,
      invoiceId: invoice.id,
      periodId: input.periodId,
      series,
      number,
      issueDate: parseDateOnly(input.issueDate),
      taxAffectation: invoice.taxAffectation,
      currencyCode,
      exchangeRate,
      foreignTotalAmount: amounts.foreignTotalAmount,
      taxableBase: amounts.taxableBase,
      igvAmount: amounts.igvAmount,
      ipmAmount: amounts.ipmPart,
      totalAmount: amounts.totalAmount,
      reason: input.reason?.trim() || null,
      status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
      journalEntryId: journal.id,
      createdBy: createdBy ?? null,
    };
    if (kind === 'CREDIT')
      await this.prisma.contabilidadPurchaseCreditNote.create({ data });
    else await this.prisma.contabilidadPurchaseDebitNote.create({ data });

    await applyPurchaseInvoiceDelta(
      this.prisma,
      invoice.id,
      kind === 'CREDIT'
        ? { credited: amounts.totalAmount }
        : { debited: amounts.totalAmount },
    );
    return noteId;
  }

  @Atomic()
  async cancelCreditNote(
    applicationId: string,
    id: string,
    input: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchaseCreditNoteDto> {
    await this.cancelNote(applicationId, 'CREDIT', id, input, cancelledBy);
    const row =
      await this.prisma.contabilidadPurchaseCreditNote.findUniqueOrThrow({
        where: { id },
        include: noteInclude,
      });
    return ContabilidadPurchasesPrismaMapper.toCreditNote(row);
  }

  @Atomic()
  async cancelDebitNote(
    applicationId: string,
    id: string,
    input: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchaseDebitNoteDto> {
    await this.cancelNote(applicationId, 'DEBIT', id, input, cancelledBy);
    const row =
      await this.prisma.contabilidadPurchaseDebitNote.findUniqueOrThrow({
        where: { id },
        include: noteInclude,
      });
    return ContabilidadPurchasesPrismaMapper.toDebitNote(row);
  }

  private async cancelNote(
    applicationId: string,
    kind: NoteKind,
    id: string,
    input: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<void> {
    if (kind === 'CREDIT')
      await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
      this.prisma
        .$queryRaw`SELECT id FROM contabilidad_purchase_credit_notes WHERE id = ${id} FOR UPDATE`;
    else
      await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
      this.prisma
        .$queryRaw`SELECT id FROM contabilidad_purchase_debit_notes WHERE id = ${id} FOR UPDATE`;
    const note =
      kind === 'CREDIT'
        ? await this.prisma.contabilidadPurchaseCreditNote.findFirst({
            where: { applicationId, id },
          })
        : await this.prisma.contabilidadPurchaseDebitNote.findFirst({
            where: { applicationId, id },
          });
    if (!note) throw new Error('Nota no encontrada');
    if (note.status === CONTABILIDAD_DOCUMENT_STATUS.CANCELLED)
      throw new Error('La nota ya está anulada');
    if (note.invoiceId) await lockPurchaseInvoice(this.prisma, note.invoiceId);

    if (note.journalEntryId)
      await this.journal.reverse(
        applicationId,
        note.journalEntryId,
        cancelledBy ?? null,
        {
          origin: 'DOCUMENT',
          reason: input.reason ?? null,
          reversalDate: input.reversalDate ?? null,
        },
      );
    const data = {
      status: CONTABILIDAD_DOCUMENT_STATUS.CANCELLED,
      cancelledAt: new Date(),
      cancelledBy: cancelledBy ?? null,
      cancelReason: input.reason?.trim() || null,
      updatedBy: cancelledBy ?? null,
    };
    if (kind === 'CREDIT')
      await this.prisma.contabilidadPurchaseCreditNote.update({
        where: { id },
        data,
      });
    else
      await this.prisma.contabilidadPurchaseDebitNote.update({
        where: { id },
        data,
      });

    if (note.invoiceId) {
      const total = Number(note.totalAmount);
      const result = await applyPurchaseInvoiceDelta(
        this.prisma,
        note.invoiceId,
        kind === 'CREDIT' ? { credited: -total } : { debited: -total },
      );
      if (kind === 'DEBIT' && result.openBalance < -0.005)
        throw new Error(
          'El comprobante ya fue pagado por el importe de la nota de débito: anule primero el pago.',
        );
    }
  }

  // ───────────────────────── Pagos ─────────────────────────

  async listPayments(
    applicationId: string,
    filters: ListPurchasePaymentsFilters,
  ): Promise<ContabilidadPurchasePaymentDto[]> {
    const rows = await this.prisma.contabilidadPurchasePayment.findMany({
      where: {
        applicationId,
        ...(filters.periodId ? { periodId: filters.periodId } : {}),
        ...(filters.invoiceId ? { invoiceId: filters.invoiceId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.supplierId
          ? { invoice: { supplierId: filters.supplierId } }
          : {}),
      },
      include: paymentInclude,
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => ContabilidadPurchasesPrismaMapper.toPayment(row));
  }

  /**
   * Pago a proveedor. El importe está en la moneda de la caja/cuenta; la deuda
   * se cancela a su TC de registro y la caja/banco al TC venta del día; la
   * diferencia va a 776 (ganancia) o 676 (pérdida). No se puede pagar la parte
   * de la detracción (se deposita en el Banco de la Nación).
   */
  @Atomic()
  async createPaymentWithTreasury(
    applicationId: string,
    input: CreatePurchasePaymentInput,
    _payableAccountId: string,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchasePaymentDto> {
    await lockPurchaseInvoice(this.prisma, input.invoiceId);
    const invoice = await this.prisma.contabilidadPurchaseInvoice.findFirst({
      where: { applicationId, id: input.invoiceId },
      include: { supplier: true },
    });
    if (!invoice) throw new Error('Factura no encontrada');
    if (invoice.status === CONTABILIDAD_PURCHASE_STATUS.CANCELLED)
      throw new Error('Factura anulada');
    const payable = purchasePayableToSupplier(invoice);
    if (payable <= 0)
      throw new Error(
        invoiceOpenBalance(purchaseInvoiceState(invoice)) > 0
          ? 'Solo queda pendiente la detracción: deposítela desde Tributos.'
          : 'Factura ya pagada',
      );

    const amount = roundPenAmount(parsePenAmount(input.amount));
    if (!(amount > 0)) throw new Error('Importe inválido');

    const paymentCurrency = await this.accountCurrency(applicationId, input);
    const invoiceCurrency = normalizeCurrencyCode(invoice.currencyCode);
    const foreignCurrency =
      invoiceCurrency !== FUNCTIONAL_CURRENCY
        ? invoiceCurrency
        : paymentCurrency !== FUNCTIONAL_CURRENCY
          ? paymentCurrency
          : null;
    const dayRate = foreignCurrency
      ? await resolveDayExchangeRate(
          this.prisma,
          applicationId,
          foreignCurrency,
          input.paymentDate,
          CONTABILIDAD_RATE_NATURE.PAYMENT,
          input.exchangeRate,
        )
      : null;
    const bookRate =
      invoice.exchangeRate != null ? Number(invoice.exchangeRate) : null;
    const settlement = computeFxSettlement({
      kind: 'PAYMENT',
      invoiceCurrency,
      invoiceExchangeRate: bookRate,
      invoiceOpenBalancePen: payable,
      paymentCurrency,
      paymentAmount: amount,
      dayExchangeRate: dayRate,
    });

    const payableAccountId = await this.resolveAccountId(
      applicationId,
      purchasePayableAccountCode(invoice.documentType),
    );
    const auxiliaryDoc = `${invoice.series}-${invoice.number}`;
    const offsetLines: TreasuryOffsetLineInput[] = [
      {
        accountId: payableAccountId,
        debit: settlement.appliedPenAtBookRate,
        ...(settlement.appliedForeign != null
          ? {
              foreignCurrency: invoiceCurrency,
              foreignAmount: settlement.appliedForeign,
              exchangeRate: bookRate,
            }
          : {}),
        auxiliaryRuc: invoice.supplier.ruc,
        auxiliaryDoc,
      },
    ];
    const residual = roundPenAmount(
      settlement.appliedPen - settlement.appliedPenAtBookRate,
    );
    if (residual !== 0)
      offsetLines.push({
        accountId: payableAccountId,
        ...(residual > 0 ? { debit: residual } : { credit: -residual }),
        auxiliaryRuc: invoice.supplier.ruc,
        auxiliaryDoc,
        description: 'Ajuste de redondeo por tipo de cambio',
      });
    if (settlement.fxDifference !== 0) {
      const gain = settlement.fxDifference > 0;
      offsetLines.push({
        accountId: await this.resolveAccountId(
          applicationId,
          gain ? CONTABILIDAD_ACCOUNTS.FX_GAIN : CONTABILIDAD_ACCOUNTS.FX_LOSS,
        ),
        ...(gain
          ? { credit: settlement.fxDifference }
          : { debit: -settlement.fxDifference }),
        auxiliaryDoc,
        description: 'Diferencia de cambio',
      });
    }

    const paymentId = randomUUID();
    const movement = await this.treasury.createMovementWithJournal(
      applicationId,
      {
        periodId: input.periodId,
        movementType: CONTABILIDAD_TREASURY_MOVEMENT_TYPE.OUT,
        sourceType: input.sourceType,
        cashBoxId: input.cashBoxId,
        bankAccountId: input.bankAccountId,
        offsetAccountId: payableAccountId,
        amount,
        exchangeRate: paymentCurrency !== FUNCTIONAL_CURRENCY ? dayRate : null,
        movementDate: input.paymentDate,
        description: input.description.trim(),
        offsetLines,
        originType: CONTABILIDAD_TREASURY_ORIGIN_TYPE.PURCHASE_PAYMENT,
        journalSourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PURCHASE_PAYMENT,
        journalSourceId: paymentId,
        auxiliaryRuc: invoice.supplier.ruc,
        auxiliaryDoc,
      },
      createdBy,
    );

    await applyPurchaseInvoiceDelta(this.prisma, invoice.id, {
      settled: settlement.appliedPen,
    });

    const row = await this.prisma.contabilidadPurchasePayment.create({
      data: {
        id: paymentId,
        applicationId,
        invoiceId: invoice.id,
        periodId: input.periodId,
        amount: settlement.appliedPen,
        currencyCode: paymentCurrency,
        foreignAmount: settlement.cashForeign,
        exchangeRate: dayRate,
        cashAmount: settlement.cashPen,
        appliedForeignAmount: settlement.appliedForeign,
        fxDifference: settlement.fxDifference,
        paymentDate: parseDateOnly(input.paymentDate),
        description: input.description.trim(),
        sourceType: input.sourceType,
        cashBoxId:
          input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH
            ? input.cashBoxId
            : null,
        bankAccountId:
          input.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK
            ? input.bankAccountId
            : null,
        treasuryMovementId: movement.id,
        createdBy: createdBy ?? null,
      },
      include: paymentInclude,
    });

    return ContabilidadPurchasesPrismaMapper.toPayment(row);
  }

  @Atomic()
  async cancelPayment(
    applicationId: string,
    id: string,
    input: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchasePaymentDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_purchase_payments WHERE id = ${id} FOR UPDATE`;
    const payment = await this.prisma.contabilidadPurchasePayment.findFirst({
      where: { applicationId, id },
    });
    if (!payment) throw new Error('Pago no encontrado');
    if (payment.status === CONTABILIDAD_DOCUMENT_STATUS.CANCELLED)
      throw new Error('El pago ya está anulado');
    await lockPurchaseInvoice(this.prisma, payment.invoiceId);

    if (payment.treasuryMovementId)
      await this.treasury.cancelLinkedMovement(
        applicationId,
        payment.treasuryMovementId,
        { reason: input.reason, reversalDate: input.reversalDate },
        cancelledBy,
      );

    await applyPurchaseInvoiceDelta(this.prisma, payment.invoiceId, {
      settled: -Number(payment.amount),
    });

    const row = await this.prisma.contabilidadPurchasePayment.update({
      where: { id },
      data: {
        status: CONTABILIDAD_DOCUMENT_STATUS.CANCELLED,
        cancelledAt: new Date(),
        cancelledBy: cancelledBy ?? null,
        cancelReason: input.reason?.trim() || null,
        updatedBy: cancelledBy ?? null,
      },
      include: paymentInclude,
    });
    return ContabilidadPurchasesPrismaMapper.toPayment(row);
  }

  /** Moneda de la caja (siempre PEN) o de la cuenta bancaria. */
  private async accountCurrency(
    applicationId: string,
    input: { sourceType: 'CASH' | 'BANK'; bankAccountId?: string | null },
  ): Promise<string> {
    if (input.sourceType !== CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK)
      return FUNCTIONAL_CURRENCY;
    const bank = await this.prisma.contabilidadBankAccount.findFirst({
      where: { applicationId, id: input.bankAccountId ?? '', isActive: true },
      select: { currency: true },
    });
    if (!bank) throw new Error('Cuenta bancaria no encontrada.');
    return normalizeCurrencyCode(bank.currency);
  }
}
