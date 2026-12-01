import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { parseDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import {
  Atomic,
  PrismaService,
} from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { CONTABILIDAD_DEFAULT_DOCUMENT_SERIES } from '../../../domain/constants/contabilidad-config.defaults';
import {
  CONTABILIDAD_DOCUMENT_STATUS,
  CONTABILIDAD_DOCUMENT_TYPE,
  CONTABILIDAD_GENERIC_CUSTOMER,
} from '../../../domain/constants/contabilidad-documents.defaults';
import { CONTABILIDAD_JOURNAL_SOURCE_TYPE } from '../../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_ACCOUNTS } from '../../../domain/constants/contabilidad-pcge-accounts';
import {
  CONTABILIDAD_RECEIVABLE_ACCOUNT_CODE,
  CONTABILIDAD_SALES_CREDIT_NOTE_STATUS,
  CONTABILIDAD_SALES_DEBIT_NOTE_STATUS,
  CONTABILIDAD_SALES_IGV_ACCOUNT_CODE,
  CONTABILIDAD_SALES_IPM_ACCOUNT_CODE,
  CONTABILIDAD_SALES_STATUS,
  CONTABILIDAD_SALES_TAX_AFFECTATION,
} from '../../../domain/constants/contabilidad-sales.defaults';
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
  CancelSalesDocumentInput,
  ContabilidadCustomerDto,
  ContabilidadSalesCollectionDto,
  ContabilidadSalesCreditNoteDto,
  ContabilidadSalesDebitNoteDto,
  ContabilidadSalesInvoiceDto,
  ContabilidadSalesRepository,
  CreateCustomerInput,
  CreateSalesCollectionInput,
  CreateSalesCreditNoteInput,
  CreateSalesDebitNoteInput,
  CreateSalesInvoiceInput,
  ListCustomersFilters,
  ListSalesCollectionsFilters,
  ListSalesCreditNotesFilters,
  ListSalesDebitNotesFilters,
  ListSalesInvoicesFilters,
  UpdateCustomerInput,
} from '../../../domain/repositories/contabilidad-sales.repository';
import type {
  ContabilidadTreasuryRepository,
  TreasuryOffsetLineInput,
} from '../../../domain/repositories/contabilidad-treasury.repository';
import { CONTABILIDAD_TREASURY_REPOSITORY } from '../../../domain/repositories/contabilidad-treasury.repository';
import {
  allocateCorrelative,
  normalizeDocumentType,
  salesSeriesKeyFor,
  seriesFormatViolation,
} from '../../../domain/utils/contabilidad-document-series.util';
import {
  inferIdentityDocType,
  salesCustomerViolation,
} from '../../../domain/utils/contabilidad-identity-document.util';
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
import {
  applySalesInvoiceDelta,
  lockSalesInvoice,
  salesInvoiceState,
} from '../helpers/contabilidad-invoice-balance.helper';
import {
  resolveDayExchangeRate,
  resolveInvoiceCurrency,
} from '../helpers/contabilidad-invoice-multicurrency.helper';
import { ContabilidadSalesPrismaMapper } from '../mappers/contabilidad-sales-prisma.mapper';
import {
  CONTABILIDAD_CPE_SOURCE_TYPE,
  CONTABILIDAD_CPE_STATUS_LABELS,
} from '../../../domain/constants/contabilidad-cpe.defaults';

/** Campos del envío electrónico de una nota a partir de su último log CPE. */
export function noteElectronicFields(
  log: { id: string; sunatStatus: string } | undefined,
) {
  return {
    electronicStatus: log?.sunatStatus ?? null,
    electronicStatusLabel: log
      ? (CONTABILIDAD_CPE_STATUS_LABELS[log.sunatStatus] ?? log.sunatStatus)
      : null,
    electronicLogId: log?.id ?? null,
  };
}

const customerInclude = {
  invoices: {
    where: { status: { not: CONTABILIDAD_SALES_STATUS.CANCELLED } },
    select: {
      totalAmount: true,
      collectedAmount: true,
      creditedAmount: true,
      debitedAmount: true,
      retentionAmount: true,
      perceptionAmount: true,
      detraccionAmount: true,
    },
  },
  creditNotes: {
    where: {
      status: CONTABILIDAD_SALES_CREDIT_NOTE_STATUS.ACTIVE,
      invoiceId: null,
    },
    select: { totalAmount: true },
  },
  debitNotes: {
    where: {
      status: CONTABILIDAD_SALES_DEBIT_NOTE_STATUS.ACTIVE,
      invoiceId: null,
    },
    select: { totalAmount: true },
  },
} as const;

const customerSummary = {
  select: { ruc: true, businessName: true, identityDocType: true },
} as const;

const noteInclude = {
  customer: customerSummary,
  invoice: { select: { series: true, number: true, documentType: true } },
} as const;

const invoiceInclude = {
  customer: customerSummary,
  incomeAccount: { select: { code: true, name: true } },
} as const;

const collectionInclude = {
  invoice: {
    select: {
      series: true,
      number: true,
      customer: { select: { ruc: true, businessName: true } },
    },
  },
  cashBox: { select: { code: true } },
  bankAccount: { select: { code: true } },
  treasuryMovement: { select: { journalEntryId: true } },
} as const;

type Num = { toString(): string } | number;

/**
 * Saldo del cliente sin recorte: suma de saldos de sus comprobantes vigentes
 * (ya incluyen NC/ND aplicadas, cobros, retenciones y detracciones) menos notas
 * de crédito antiguas sin comprobante, más notas de débito sin comprobante.
 * Negativo = saldo a favor del cliente.
 */
function computeCustomerBalance(
  invoices: {
    totalAmount: Num;
    collectedAmount: Num;
    creditedAmount: Num;
    debitedAmount: Num;
    retentionAmount: Num;
    perceptionAmount: Num;
    detraccionAmount: Num;
  }[],
  unlinkedCreditNotes: { totalAmount: Num }[],
  unlinkedDebitNotes: { totalAmount: Num }[],
): number {
  const invoiceBalance = invoices.reduce(
    (sum, inv) => sum + invoiceOpenBalance(salesInvoiceState(inv)),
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
export class ContabilidadSalesPrismaRepository implements ContabilidadSalesRepository {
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

  // ───────────────────────── Clientes ─────────────────────────

  async listCustomers(
    applicationId: string,
    filters: ListCustomersFilters,
  ): Promise<ContabilidadCustomerDto[]> {
    const q = filters.search?.trim();
    const rows = await this.prisma.contabilidadCustomer.findMany({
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
      include: customerInclude,
      orderBy: [{ businessName: 'asc' }],
    });
    return rows.map((row) =>
      ContabilidadSalesPrismaMapper.toCustomer(
        row,
        computeCustomerBalance(row.invoices, row.creditNotes, row.debitNotes),
        row.invoices.length,
      ),
    );
  }

  async findCustomerById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadCustomerDto | null> {
    const row = await this.prisma.contabilidadCustomer.findFirst({
      where: { applicationId, id },
      include: customerInclude,
    });
    if (!row) return null;
    return ContabilidadSalesPrismaMapper.toCustomer(
      row,
      computeCustomerBalance(row.invoices, row.creditNotes, row.debitNotes),
      row.invoices.length,
    );
  }

  async createCustomer(
    applicationId: string,
    input: CreateCustomerInput,
  ): Promise<ContabilidadCustomerDto> {
    const documentNumber = (input.documentNumber ?? input.ruc ?? '').trim();
    const row = await this.prisma.contabilidadCustomer.create({
      data: {
        applicationId,
        identityDocType:
          input.identityDocType?.trim() || inferIdentityDocType(documentNumber),
        ruc: documentNumber.toUpperCase(),
        businessName: input.businessName.trim(),
        tradeName: input.tradeName?.trim() || null,
        address: input.address?.trim() || null,
        email: input.email?.trim() || null,
        phone: input.phone?.trim() || null,
      },
      include: customerInclude,
    });
    return ContabilidadSalesPrismaMapper.toCustomer(row, 0, 0);
  }

  async updateCustomer(
    applicationId: string,
    id: string,
    input: UpdateCustomerInput,
  ): Promise<ContabilidadCustomerDto> {
    const existing = await this.prisma.contabilidadCustomer.findFirst({
      where: { applicationId, id },
      select: { id: true },
    });
    if (!existing) throw new Error('Cliente no encontrado');
    const row = await this.prisma.contabilidadCustomer.update({
      where: { id },
      data: {
        ...(input.businessName !== undefined
          ? { businessName: input.businessName.trim() }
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
      include: customerInclude,
    });
    return ContabilidadSalesPrismaMapper.toCustomer(
      row,
      computeCustomerBalance(row.invoices, row.creditNotes, row.debitNotes),
      row.invoices.length,
    );
  }

  /** Cliente genérico “Clientes varios” para boletas sin identificar (< S/ 700). */
  private async findOrCreateGenericCustomer(applicationId: string) {
    const existing = await this.prisma.contabilidadCustomer.findFirst({
      where: {
        applicationId,
        identityDocType: CONTABILIDAD_GENERIC_CUSTOMER.identityDocType,
        ruc: CONTABILIDAD_GENERIC_CUSTOMER.documentNumber,
      },
    });
    if (existing) return existing;
    return this.prisma.contabilidadCustomer.create({
      data: {
        applicationId,
        identityDocType: CONTABILIDAD_GENERIC_CUSTOMER.identityDocType,
        ruc: CONTABILIDAD_GENERIC_CUSTOMER.documentNumber,
        businessName: CONTABILIDAD_GENERIC_CUSTOMER.businessName,
      },
    });
  }

  // ───────────────────────── Numeración ─────────────────────────

  /**
   * Serie y número del comprobante. Sin número: siguiente correlativo de la
   * serie configurada, con bloqueo de la fila de la serie (SELECT … FOR UPDATE)
   * para que dos emisiones simultáneas no tomen el mismo número. Con número
   * explícito: se respeta y, si es de la serie configurada, avanza el correlativo.
   */
  private async allocateNumber(
    applicationId: string,
    input: {
      documentType: string;
      referencedDocumentType?: string | null;
      series?: string | null;
      number?: string | null;
      exists: (series: string, number: string) => Promise<boolean>;
    },
  ): Promise<{ series: string; number: string }> {
    const seriesKey = salesSeriesKeyFor(
      input.documentType,
      input.referencedDocumentType,
    );
    const explicitSeries = input.series?.trim().toUpperCase() || null;
    const explicitNumber = input.number?.trim() || null;

    if (!seriesKey) {
      if (!explicitSeries || !explicitNumber)
        throw new Error('Indique la serie y el número del comprobante.');
      return { series: explicitSeries, number: explicitNumber };
    }

    await this.ensureSeriesRow(applicationId, seriesKey);
    const rows =
      await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de la serie para asignar el correlativo.
      this.prisma.$queryRaw<
        {
          id: string;
          sunat_series: string;
          last_number: number;
          pad_length: number;
          is_active: boolean;
        }[]
      >`SELECT id, sunat_series, last_number, pad_length, is_active FROM contabilidad_document_series WHERE application_id = ${applicationId} AND series_key = ${seriesKey} FOR UPDATE`;
    const series = rows[0];
    if (!series) throw new Error('Serie de comprobantes no configurada.');
    const configured = series.sunat_series.trim().toUpperCase();

    if (explicitNumber) {
      const target = explicitSeries ?? configured;
      if (target === configured) {
        const n = Number(explicitNumber);
        if (Number.isInteger(n) && n > series.last_number)
          await this.prisma.contabilidadDocumentSeries.update({
            where: { id: series.id },
            data: { lastNumber: n },
          });
      }
      return { series: target, number: explicitNumber };
    }
    if (explicitSeries && explicitSeries !== configured)
      throw new Error(
        `La numeración automática usa la serie ${configured}. Para otra serie indique también el número.`,
      );
    if (!series.is_active)
      throw new Error(
        `La serie ${configured} está desactivada. Actívela en Configuración.`,
      );
    const formatError = seriesFormatViolation({
      context: 'SALES',
      documentType: input.documentType,
      series: configured,
      referencedDocumentType: input.referencedDocumentType,
    });
    if (formatError)
      throw new Error(`Serie configurada no válida: ${formatError}`);

    const next = await allocateCorrelative(
      series.last_number,
      series.pad_length,
      async (formatted, plain) =>
        (await input.exists(configured, formatted)) ||
        (plain !== formatted && (await input.exists(configured, plain))),
    );
    await this.prisma.contabilidadDocumentSeries.update({
      where: { id: series.id },
      data: { lastNumber: next.value },
    });
    return { series: configured, number: next.formatted };
  }

  private async ensureSeriesRow(applicationId: string, seriesKey: string) {
    const count = await this.prisma.contabilidadDocumentSeries.count({
      where: { applicationId, seriesKey },
    });
    if (count > 0) return;
    const def = CONTABILIDAD_DEFAULT_DOCUMENT_SERIES.find(
      (d) => d.seriesKey === seriesKey,
    );
    if (!def) throw new Error('Serie de comprobantes no configurada.');
    await this.prisma.contabilidadDocumentSeries.create({
      data: {
        applicationId,
        seriesKey,
        sunatSeries: def.sunatSeries,
        lastNumber: 0,
        padLength: 8,
        isActive: true,
      },
    });
  }

  // ───────────────────────── Comprobantes ─────────────────────────

  async listInvoices(
    applicationId: string,
    filters: ListSalesInvoicesFilters,
  ): Promise<ContabilidadSalesInvoiceDto[]> {
    const q = filters.search?.trim();
    const rows = await this.prisma.contabilidadSalesInvoice.findMany({
      where: {
        applicationId,
        ...(filters.periodId ? { periodId: filters.periodId } : {}),
        ...(filters.customerId ? { customerId: filters.customerId } : {}),
        ...(filters.documentType
          ? { documentType: normalizeDocumentType(filters.documentType) }
          : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(q
          ? {
              OR: [
                { series: { contains: q, mode: 'insensitive' } },
                { number: { contains: q, mode: 'insensitive' } },
                {
                  customer: {
                    businessName: { contains: q, mode: 'insensitive' },
                  },
                },
                { customer: { ruc: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: invoiceInclude,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => ContabilidadSalesPrismaMapper.toInvoice(row));
  }

  async findInvoiceById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadSalesInvoiceDto | null> {
    const row = await this.prisma.contabilidadSalesInvoice.findFirst({
      where: { applicationId, id },
      include: invoiceInclude,
    });
    return row ? ContabilidadSalesPrismaMapper.toInvoice(row) : null;
  }

  @Atomic()
  async createInvoiceWithJournal(
    applicationId: string,
    input: CreateSalesInvoiceInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesInvoiceDto> {
    const documentType = normalizeDocumentType(input.documentType);
    const customer = input.customerId
      ? await this.prisma.contabilidadCustomer.findFirst({
          where: { applicationId, id: input.customerId, isActive: true },
        })
      : documentType === CONTABILIDAD_DOCUMENT_TYPE.BOLETA
        ? await this.findOrCreateGenericCustomer(applicationId)
        : null;
    if (!customer) throw new Error('Cliente no encontrado');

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
      CONTABILIDAD_RATE_NATURE.SALE,
    );
    const amounts = computeDocumentAmounts({
      taxableBase: fx.documentTaxableBase,
      taxable:
        input.taxAffectation === CONTABILIDAD_SALES_TAX_AFFECTATION.TAXABLE,
      rate: taxRate,
      igvOverride: optionalNumber(input.igvAmount),
      exchangeRate: fx.exchangeRate,
    });
    const customerError = salesCustomerViolation({
      documentType,
      customerDocType: customer.identityDocType,
      totalPen: amounts.totalAmount,
    });
    if (customerError) throw new Error(customerError);

    const { series, number } = await this.allocateNumber(applicationId, {
      documentType,
      series: input.series,
      number: input.number,
      exists: async (s, n) =>
        (await this.prisma.contabilidadSalesInvoice.count({
          where: { applicationId, documentType, series: s, number: n },
        })) > 0,
    });

    const invoiceId = randomUUID();
    const auxiliaryDoc = `${series}-${number}`;
    const lines = await this.documentLines(applicationId, {
      kind: 'INVOICE',
      amounts,
      currencyCode: fx.currencyCode,
      exchangeRate: fx.exchangeRate,
      incomeAccountId: input.incomeAccountId,
      auxiliaryRuc: customer.ruc,
      auxiliaryDoc,
    });

    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: input.issueDate,
        description: `Venta ${auxiliaryDoc} — ${customer.businessName}`,
        lines,
        sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.SALES_INVOICE,
        sourceId: invoiceId,
      },
      createdBy,
    );

    const row = await this.prisma.contabilidadSalesInvoice.create({
      data: {
        id: invoiceId,
        applicationId,
        customerId: customer.id,
        periodId: input.periodId,
        documentType,
        series,
        number,
        issueDate: parseDateOnly(input.issueDate),
        dueDate: input.dueDate ? parseDateOnly(input.dueDate) : null,
        taxAffectation: input.taxAffectation,
        currencyCode: fx.currencyCode,
        exchangeRate: fx.exchangeRate,
        foreignTaxableBase: amounts.foreignTaxableBase,
        foreignIgvAmount: amounts.foreignIgvAmount,
        foreignTotalAmount: amounts.foreignTotalAmount,
        incomeAccountId: input.incomeAccountId,
        taxableBase: amounts.taxableBase,
        igvAmount: amounts.igvAmount,
        ipmAmount: amounts.ipmPart,
        taxRatePercent: amounts.ratePercent,
        totalAmount: amounts.totalAmount,
        collectedAmount: 0,
        status: CONTABILIDAD_SALES_STATUS.PENDING,
        notes: input.notes?.trim() || null,
        journalEntryId: journal.id,
        createdBy: createdBy ?? null,
      },
      include: invoiceInclude,
    });

    return ContabilidadSalesPrismaMapper.toInvoice(row);
  }

  /**
   * Líneas del asiento de un comprobante o nota. Factura y ND: cargo 1212 por
   * el total (con importe en moneda extranjera para la revaluación), abono a
   * ingresos, 40111 (IGV) y 40112 (IPM). NC: lo inverso.
   */
  private async documentLines(
    applicationId: string,
    input: {
      kind: 'INVOICE' | 'CREDIT' | 'DEBIT';
      amounts: DocumentAmounts;
      currencyCode: string;
      exchangeRate: number | null;
      incomeAccountId: string;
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
    const receivableAccountId = await this.resolveAccountId(
      applicationId,
      CONTABILIDAD_RECEIVABLE_ACCOUNT_CODE,
    );
    const { amounts } = input;
    const isForeign =
      input.currencyCode !== FUNCTIONAL_CURRENCY &&
      input.exchangeRate != null &&
      amounts.foreignTotalAmount != null;
    const lines: ContabilidadJournalLineInput[] = [
      {
        accountId: receivableAccountId,
        ...side(amounts.totalAmount, 'debit'),
        ...(isForeign
          ? {
              foreignCurrency: input.currencyCode,
              foreignAmount: amounts.foreignTotalAmount,
              exchangeRate: input.exchangeRate,
            }
          : {}),
        auxiliaryRuc: input.auxiliaryRuc,
        auxiliaryDoc: input.auxiliaryDoc,
      },
      {
        accountId: input.incomeAccountId,
        ...side(amounts.taxableBase, 'credit'),
        auxiliaryRuc: input.auxiliaryRuc,
        auxiliaryDoc: input.auxiliaryDoc,
      },
    ];
    if (amounts.igvPart > 0) {
      lines.push({
        accountId: await this.resolveAccountId(
          applicationId,
          CONTABILIDAD_SALES_IGV_ACCOUNT_CODE,
        ),
        ...side(amounts.igvPart, 'credit'),
        auxiliaryDoc: input.auxiliaryDoc,
      });
    }
    if (amounts.ipmPart > 0) {
      lines.push({
        accountId: await this.resolveAccountId(
          applicationId,
          CONTABILIDAD_SALES_IPM_ACCOUNT_CODE,
        ),
        ...side(amounts.ipmPart, 'credit'),
        auxiliaryDoc: input.auxiliaryDoc,
      });
    }
    return reverse ? [...lines.slice(1), lines[0]] : lines;
  }

  @Atomic()
  async cancelInvoice(
    applicationId: string,
    id: string,
    input: CancelSalesDocumentInput = {},
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesInvoiceDto> {
    await lockSalesInvoice(this.prisma, id);
    const existing = await this.prisma.contabilidadSalesInvoice.findFirst({
      where: { applicationId, id },
    });
    if (!existing) throw new Error('Comprobante no encontrado');
    if (existing.status === CONTABILIDAD_SALES_STATUS.CANCELLED)
      throw new Error('Comprobante ya anulado');
    if (Number(existing.collectedAmount) > 0)
      throw new Error(
        'No se puede anular un comprobante con cobros: anule primero los cobros.',
      );
    if (
      Number(existing.creditedAmount) > 0 ||
      Number(existing.debitedAmount) > 0
    )
      throw new Error(
        'El comprobante tiene notas de crédito o débito vigentes: anúlelas primero.',
      );
    if (
      Number(existing.retentionAmount) > 0 ||
      Number(existing.detraccionAmount) > 0 ||
      Number(existing.perceptionAmount) > 0
    )
      throw new Error(
        'El comprobante tiene retenciones, detracciones o percepciones vigentes: anúlelas primero en Tributos.',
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

    const row = await this.prisma.contabilidadSalesInvoice.update({
      where: { id },
      data: {
        status: CONTABILIDAD_SALES_STATUS.CANCELLED,
        cancelledAt: new Date(),
        cancelledBy: cancelledBy ?? null,
        cancelReason: input.reason?.trim() || null,
        updatedBy: cancelledBy ?? null,
      },
      include: invoiceInclude,
    });
    return ContabilidadSalesPrismaMapper.toInvoice(row);
  }

  // ───────────────────────── Notas de crédito y débito ─────────────────────────

  async listCreditNotes(
    applicationId: string,
    filters: ListSalesCreditNotesFilters,
  ): Promise<ContabilidadSalesCreditNoteDto[]> {
    const rows = await this.prisma.contabilidadSalesCreditNote.findMany({
      where: { applicationId, ...this.noteFilters(filters) },
      include: noteInclude,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    const electronic = await this.noteElectronicStatus(
      applicationId,
      CONTABILIDAD_CPE_SOURCE_TYPE.SALES_CREDIT_NOTE,
      rows.map((r) => r.id),
    );
    return rows.map((row) => ({
      ...ContabilidadSalesPrismaMapper.toCreditNote(row),
      ...noteElectronicFields(electronic.get(row.id)),
    }));
  }

  async listDebitNotes(
    applicationId: string,
    filters: ListSalesDebitNotesFilters,
  ): Promise<ContabilidadSalesDebitNoteDto[]> {
    const rows = await this.prisma.contabilidadSalesDebitNote.findMany({
      where: { applicationId, ...this.noteFilters(filters) },
      include: noteInclude,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    const electronic = await this.noteElectronicStatus(
      applicationId,
      CONTABILIDAD_CPE_SOURCE_TYPE.SALES_DEBIT_NOTE,
      rows.map((r) => r.id),
    );
    return rows.map((row) => ({
      ...ContabilidadSalesPrismaMapper.toDebitNote(row),
      ...noteElectronicFields(electronic.get(row.id)),
    }));
  }

  /** Último log CPE de cada nota (estado del envío electrónico). */
  private async noteElectronicStatus(
    applicationId: string,
    sourceType: string,
    ids: string[],
  ): Promise<Map<string, { id: string; sunatStatus: string }>> {
    if (!ids.length) return new Map();
    const logs = await this.prisma.contabilidadElectronicDocumentLog.findMany({
      where: { applicationId, sourceType, sourceId: { in: ids } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, sourceId: true, sunatStatus: true },
    });
    const map = new Map<string, { id: string; sunatStatus: string }>();
    for (const log of logs) {
      if (log.sourceId && !map.has(log.sourceId)) map.set(log.sourceId, log);
    }
    return map;
  }

  private noteFilters(filters: ListSalesCreditNotesFilters) {
    const q = filters.search?.trim();
    return {
      ...(filters.periodId ? { periodId: filters.periodId } : {}),
      ...(filters.customerId ? { customerId: filters.customerId } : {}),
      ...(filters.invoiceId ? { invoiceId: filters.invoiceId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(q
        ? {
            OR: [
              { series: { contains: q, mode: 'insensitive' as const } },
              { number: { contains: q, mode: 'insensitive' as const } },
              {
                customer: {
                  businessName: { contains: q, mode: 'insensitive' as const },
                },
              },
            ],
          }
        : {}),
    };
  }

  @Atomic()
  async createCreditNoteWithJournal(
    applicationId: string,
    input: CreateSalesCreditNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesCreditNoteDto> {
    const id = await this.createNote(
      applicationId,
      'CREDIT',
      input,
      taxRate,
      createdBy,
    );
    const row = await this.prisma.contabilidadSalesCreditNote.findUniqueOrThrow(
      { where: { id }, include: noteInclude },
    );
    return ContabilidadSalesPrismaMapper.toCreditNote(row);
  }

  @Atomic()
  async createDebitNoteWithJournal(
    applicationId: string,
    input: CreateSalesDebitNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesDebitNoteDto> {
    const id = await this.createNote(
      applicationId,
      'DEBIT',
      input,
      taxRate,
      createdBy,
    );
    const row = await this.prisma.contabilidadSalesDebitNote.findUniqueOrThrow({
      where: { id },
      include: noteInclude,
    });
    return ContabilidadSalesPrismaMapper.toDebitNote(row);
  }

  /**
   * Nota de crédito/débito aplicada a un único comprobante (bloqueado): hereda
   * moneda, TC y afectación; la NC no puede superar el saldo pendiente; el
   * saldo y el estado del comprobante se actualizan en la misma transacción.
   */
  private async createNote(
    applicationId: string,
    kind: NoteKind,
    input: CreateSalesCreditNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<string> {
    if (!input.invoiceId)
      throw new Error('Indique el comprobante que modifica la nota.');
    await lockSalesInvoice(this.prisma, input.invoiceId);
    const invoice = await this.prisma.contabilidadSalesInvoice.findFirst({
      where: { applicationId, id: input.invoiceId },
      include: { customer: true },
    });
    if (!invoice) throw new Error('Comprobante vinculado no encontrado');
    if (input.customerId && input.customerId !== invoice.customerId)
      throw new Error('El comprobante no pertenece al cliente indicado.');
    if (invoice.status === CONTABILIDAD_SALES_STATUS.CANCELLED)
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
        invoice.taxAffectation === CONTABILIDAD_SALES_TAX_AFFECTATION.TAXABLE,
      rate: taxRate,
      igvOverride: optionalNumber(input.igvAmount),
      exchangeRate,
    });

    if (kind === 'CREDIT') {
      const open = invoiceOpenBalance(salesInvoiceState(invoice));
      const capError = creditNoteCapViolation(amounts.totalAmount, open);
      if (capError) throw new Error(capError);
    }

    const noteType =
      kind === 'CREDIT'
        ? CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO
        : CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO;
    const { series, number } = await this.allocateNumber(applicationId, {
      documentType: noteType,
      referencedDocumentType: invoice.documentType,
      series: input.series,
      number: input.number,
      exists: async (s, n) =>
        kind === 'CREDIT'
          ? (await this.prisma.contabilidadSalesCreditNote.count({
              where: { applicationId, series: s, number: n },
            })) > 0
          : (await this.prisma.contabilidadSalesDebitNote.count({
              where: { applicationId, series: s, number: n },
            })) > 0,
    });

    const noteId = randomUUID();
    const auxiliaryDoc = `${series}-${number}`;
    const lines = await this.documentLines(applicationId, {
      kind,
      amounts,
      currencyCode,
      exchangeRate,
      incomeAccountId: invoice.incomeAccountId,
      auxiliaryRuc: invoice.customer.ruc,
      auxiliaryDoc,
    });
    const journal = await this.journal.createAndPost(
      applicationId,
      {
        periodId: input.periodId,
        entryDate: input.issueDate,
        description: `${kind === 'CREDIT' ? 'NC' : 'ND'} venta ${auxiliaryDoc} (modifica ${invoice.series}-${invoice.number}) — ${invoice.customer.businessName}`,
        lines,
        sourceType:
          kind === 'CREDIT'
            ? CONTABILIDAD_JOURNAL_SOURCE_TYPE.SALES_CREDIT_NOTE
            : CONTABILIDAD_JOURNAL_SOURCE_TYPE.SALES_DEBIT_NOTE,
        sourceId: noteId,
      },
      createdBy,
    );

    const data = {
      id: noteId,
      applicationId,
      customerId: invoice.customerId,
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
      await this.prisma.contabilidadSalesCreditNote.create({ data });
    else await this.prisma.contabilidadSalesDebitNote.create({ data });

    await applySalesInvoiceDelta(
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
    input: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesCreditNoteDto> {
    await this.cancelNote(applicationId, 'CREDIT', id, input, cancelledBy);
    const row = await this.prisma.contabilidadSalesCreditNote.findUniqueOrThrow(
      { where: { id }, include: noteInclude },
    );
    return ContabilidadSalesPrismaMapper.toCreditNote(row);
  }

  @Atomic()
  async cancelDebitNote(
    applicationId: string,
    id: string,
    input: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesDebitNoteDto> {
    await this.cancelNote(applicationId, 'DEBIT', id, input, cancelledBy);
    const row = await this.prisma.contabilidadSalesDebitNote.findUniqueOrThrow({
      where: { id },
      include: noteInclude,
    });
    return ContabilidadSalesPrismaMapper.toDebitNote(row);
  }

  private async cancelNote(
    applicationId: string,
    kind: NoteKind,
    id: string,
    input: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<void> {
    if (kind === 'CREDIT')
      await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
      this.prisma
        .$queryRaw`SELECT id FROM contabilidad_sales_credit_notes WHERE id = ${id} FOR UPDATE`;
    else
      await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
      this.prisma
        .$queryRaw`SELECT id FROM contabilidad_sales_debit_notes WHERE id = ${id} FOR UPDATE`;
    const note =
      kind === 'CREDIT'
        ? await this.prisma.contabilidadSalesCreditNote.findFirst({
            where: { applicationId, id },
          })
        : await this.prisma.contabilidadSalesDebitNote.findFirst({
            where: { applicationId, id },
          });
    if (!note) throw new Error('Nota no encontrada');
    if (note.status === CONTABILIDAD_DOCUMENT_STATUS.CANCELLED)
      throw new Error('La nota ya está anulada');
    if (note.invoiceId) await lockSalesInvoice(this.prisma, note.invoiceId);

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
      await this.prisma.contabilidadSalesCreditNote.update({
        where: { id },
        data,
      });
    else
      await this.prisma.contabilidadSalesDebitNote.update({
        where: { id },
        data,
      });

    if (note.invoiceId) {
      const total = Number(note.totalAmount);
      const result = await applySalesInvoiceDelta(
        this.prisma,
        note.invoiceId,
        kind === 'CREDIT' ? { credited: -total } : { debited: -total },
      );
      if (kind === 'DEBIT' && result.openBalance < -0.005)
        throw new Error(
          'El comprobante ya fue cobrado por el importe de la nota de débito: anule primero el cobro.',
        );
    }
  }

  // ───────────────────────── Cobros ─────────────────────────

  async listCollections(
    applicationId: string,
    filters: ListSalesCollectionsFilters,
  ): Promise<ContabilidadSalesCollectionDto[]> {
    const rows = await this.prisma.contabilidadSalesCollection.findMany({
      where: {
        applicationId,
        ...(filters.periodId ? { periodId: filters.periodId } : {}),
        ...(filters.invoiceId ? { invoiceId: filters.invoiceId } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.customerId
          ? { invoice: { customerId: filters.customerId } }
          : {}),
      },
      include: collectionInclude,
      orderBy: [{ collectionDate: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => ContabilidadSalesPrismaMapper.toCollection(row));
  }

  /**
   * Cobro de un comprobante. El importe está en la moneda de la caja/cuenta;
   * el comprobante se cancela a su TC de registro y la caja/banco al TC compra
   * del día; la diferencia va a 776 (ganancia) o 676 (pérdida).
   */
  @Atomic()
  async createCollectionWithTreasury(
    applicationId: string,
    input: CreateSalesCollectionInput,
    receivableAccountId: string,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesCollectionDto> {
    await lockSalesInvoice(this.prisma, input.invoiceId);
    const invoice = await this.prisma.contabilidadSalesInvoice.findFirst({
      where: { applicationId, id: input.invoiceId },
      include: { customer: true },
    });
    if (!invoice) throw new Error('Comprobante no encontrado');
    if (invoice.status === CONTABILIDAD_SALES_STATUS.CANCELLED)
      throw new Error('Comprobante anulado');
    const open = invoiceOpenBalance(salesInvoiceState(invoice));
    if (open <= 0) throw new Error('Comprobante ya cobrado');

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
          input.collectionDate,
          CONTABILIDAD_RATE_NATURE.COLLECTION,
          input.exchangeRate,
        )
      : null;
    const settlement = computeFxSettlement({
      kind: 'COLLECTION',
      invoiceCurrency,
      invoiceExchangeRate:
        invoice.exchangeRate != null ? Number(invoice.exchangeRate) : null,
      invoiceOpenBalancePen: open,
      paymentCurrency,
      paymentAmount: amount,
      dayExchangeRate: dayRate,
    });

    const auxiliaryDoc = `${invoice.series}-${invoice.number}`;
    const offsetLines = await this.settlementOffsetLines(applicationId, {
      kind: 'COLLECTION',
      partyAccountId: receivableAccountId,
      invoiceCurrency,
      invoiceExchangeRate:
        invoice.exchangeRate != null ? Number(invoice.exchangeRate) : null,
      settlement,
      auxiliaryRuc: invoice.customer.ruc,
      auxiliaryDoc,
    });

    const collectionId = randomUUID();
    const movement = await this.treasury.createMovementWithJournal(
      applicationId,
      {
        periodId: input.periodId,
        movementType: CONTABILIDAD_TREASURY_MOVEMENT_TYPE.IN,
        sourceType: input.sourceType,
        cashBoxId: input.cashBoxId,
        bankAccountId: input.bankAccountId,
        offsetAccountId: receivableAccountId,
        amount,
        exchangeRate: paymentCurrency !== FUNCTIONAL_CURRENCY ? dayRate : null,
        movementDate: input.collectionDate,
        description: input.description.trim(),
        offsetLines,
        originType: CONTABILIDAD_TREASURY_ORIGIN_TYPE.SALES_COLLECTION,
        journalSourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.SALES_COLLECTION,
        journalSourceId: collectionId,
        auxiliaryRuc: invoice.customer.ruc,
        auxiliaryDoc,
      },
      createdBy,
    );

    await applySalesInvoiceDelta(this.prisma, invoice.id, {
      settled: settlement.appliedPen,
    });

    const row = await this.prisma.contabilidadSalesCollection.create({
      data: {
        id: collectionId,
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
        collectionDate: parseDateOnly(input.collectionDate),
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
      include: collectionInclude,
    });

    return ContabilidadSalesPrismaMapper.toCollection(row);
  }

  @Atomic()
  async cancelCollection(
    applicationId: string,
    id: string,
    input: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesCollectionDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_sales_collections WHERE id = ${id} FOR UPDATE`;
    const collection = await this.prisma.contabilidadSalesCollection.findFirst({
      where: { applicationId, id },
    });
    if (!collection) throw new Error('Cobro no encontrado');
    if (collection.status === CONTABILIDAD_DOCUMENT_STATUS.CANCELLED)
      throw new Error('El cobro ya está anulado');
    await lockSalesInvoice(this.prisma, collection.invoiceId);

    if (collection.treasuryMovementId)
      await this.treasury.cancelLinkedMovement(
        applicationId,
        collection.treasuryMovementId,
        { reason: input.reason, reversalDate: input.reversalDate },
        cancelledBy,
      );

    await applySalesInvoiceDelta(this.prisma, collection.invoiceId, {
      settled: -Number(collection.amount),
    });

    const row = await this.prisma.contabilidadSalesCollection.update({
      where: { id },
      data: {
        status: CONTABILIDAD_DOCUMENT_STATUS.CANCELLED,
        cancelledAt: new Date(),
        cancelledBy: cancelledBy ?? null,
        cancelReason: input.reason?.trim() || null,
        updatedBy: cancelledBy ?? null,
      },
      include: collectionInclude,
    });
    return ContabilidadSalesPrismaMapper.toCollection(row);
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

  /**
   * Contrapartidas de un cobro: abono a 1212 al TC del comprobante (con su
   * importe en moneda extranjera), ajuste de redondeo del último cobro y la
   * diferencia de cambio (776 ganancia / 676 pérdida).
   */
  private async settlementOffsetLines(
    applicationId: string,
    input: {
      kind: 'COLLECTION';
      partyAccountId: string;
      invoiceCurrency: string;
      invoiceExchangeRate: number | null;
      settlement: ReturnType<typeof computeFxSettlement>;
      auxiliaryRuc: string;
      auxiliaryDoc: string;
    },
  ): Promise<TreasuryOffsetLineInput[]> {
    const { settlement } = input;
    const lines: TreasuryOffsetLineInput[] = [
      {
        accountId: input.partyAccountId,
        credit: settlement.appliedPenAtBookRate,
        ...(settlement.appliedForeign != null
          ? {
              foreignCurrency: input.invoiceCurrency,
              foreignAmount: settlement.appliedForeign,
              exchangeRate: input.invoiceExchangeRate,
            }
          : {}),
        auxiliaryRuc: input.auxiliaryRuc,
        auxiliaryDoc: input.auxiliaryDoc,
      },
    ];
    const residual = roundPenAmount(
      settlement.appliedPen - settlement.appliedPenAtBookRate,
    );
    if (residual !== 0)
      lines.push({
        accountId: input.partyAccountId,
        ...(residual > 0 ? { credit: residual } : { debit: -residual }),
        auxiliaryRuc: input.auxiliaryRuc,
        auxiliaryDoc: input.auxiliaryDoc,
        description: 'Ajuste de redondeo por tipo de cambio',
      });
    if (settlement.fxDifference !== 0) {
      const gain = settlement.fxDifference > 0;
      lines.push({
        accountId: await this.resolveAccountId(
          applicationId,
          gain ? CONTABILIDAD_ACCOUNTS.FX_GAIN : CONTABILIDAD_ACCOUNTS.FX_LOSS,
        ),
        ...(gain
          ? { credit: settlement.fxDifference }
          : { debit: -settlement.fxDifference }),
        auxiliaryDoc: input.auxiliaryDoc,
        description: 'Diferencia de cambio',
      });
    }
    return lines;
  }
}
