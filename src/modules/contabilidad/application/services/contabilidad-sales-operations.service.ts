import { mapOperationError } from '../../../../shared/application/errors/map-operation-error';
import { PersistenceErrorPort } from '../../../../shared/application/ports/persistence-error.port';

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import { parseDateOnly } from '../../../../shared/domain/utils/peru-date.util';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import { CONTABILIDAD_PERIOD_STATUS } from '../../domain/constants/contabilidad-period.defaults';
import {
  CONTABILIDAD_RECEIVABLE_ACCOUNT_CODE,
  CONTABILIDAD_SALES_DOCUMENT_TYPE_LABELS,
  CONTABILIDAD_SALES_STATUS_LABELS,
  CONTABILIDAD_SALES_TAX_AFFECTATION_LABELS,
} from '../../domain/constants/contabilidad-sales.defaults';
import { CONTABILIDAD_TREASURY_SOURCE_TYPE } from '../../domain/constants/contabilidad-treasury.defaults';
import type { ContabilidadAccountRepository } from '../../domain/repositories/contabilidad-account.repository';
import { CONTABILIDAD_ACCOUNT_REPOSITORY } from '../../domain/repositories/contabilidad-account.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import type {
  CancelSalesDocumentInput,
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
} from '../../domain/repositories/contabilidad-sales.repository';
import { CONTABILIDAD_SALES_REPOSITORY } from '../../domain/repositories/contabilidad-sales.repository';
import type { ContabilidadTreasuryRepository } from '../../domain/repositories/contabilidad-treasury.repository';
import { CONTABILIDAD_TREASURY_REPOSITORY } from '../../domain/repositories/contabilidad-treasury.repository';
import {
  CONTABILIDAD_DOCUMENT_TYPE,
  CONTABILIDAD_IDENTITY_DOC_TYPE_LABELS,
  CONTABILIDAD_SALES_INVOICE_DOCUMENT_TYPES,
} from '../../domain/constants/contabilidad-documents.defaults';
import {
  documentNumberViolation,
  normalizeDocumentType,
  seriesFormatViolation,
} from '../../domain/utils/contabilidad-document-series.util';
import {
  identityDocumentViolation,
  inferIdentityDocType,
} from '../../domain/utils/contabilidad-identity-document.util';
import { parsePenAmount } from '../../domain/utils/contabilidad-journal-amounts';
import type { DocumentTaxRate } from '../../domain/utils/contabilidad-settlement.util';
import { ContabilidadTaxParamsService } from './contabilidad-tax-params.service';

const CONTABILIDAD_SLUG = 'contabilidad';

function assertContabilidadSlug(slug: string | undefined | null) {
  if (slug?.trim() !== CONTABILIDAD_SLUG) {
    throw new BadRequestException(
      'Esta operación solo aplica a Contabilidad (applicationSlug=contabilidad).',
    );
  }
}

@Injectable()
export class ContabilidadSalesOperationsService {
  constructor(
    private readonly persistenceErrors: PersistenceErrorPort,

    @Inject(CONTABILIDAD_SALES_REPOSITORY)
    private readonly sales: ContabilidadSalesRepository,
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    @Inject(CONTABILIDAD_ACCOUNT_REPOSITORY)
    private readonly accounts: ContabilidadAccountRepository,
    @Inject(CONTABILIDAD_TREASURY_REPOSITORY)
    private readonly treasury: ContabilidadTreasuryRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
    private readonly taxParams: ContabilidadTaxParamsService,
  ) {}

  private async resolveApplicationId(
    applicationSlug?: string,
  ): Promise<string> {
    assertContabilidadSlug(applicationSlug ?? CONTABILIDAD_SLUG);
    const app = await this.applications.findBySlug(CONTABILIDAD_SLUG);
    if (!app)
      throw new EntityNotFoundException('Application', CONTABILIDAD_SLUG);
    return app.id;
  }

  private async assertOpenPeriod(applicationId: string, periodId: string) {
    const period = await this.periods.findPeriodById(applicationId, periodId);
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new BadRequestException('El periodo contable está cerrado.');
    }
    return period;
  }

  private assertEntryDateInPeriod(
    entryDate: string,
    year: number,
    month: number,
  ) {
    const date = parseDateOnly(entryDate);
    if (Number.isNaN(date.getTime()))
      throw new BadRequestException('Fecha no válida.');
    if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month) {
      throw new BadRequestException(
        'La fecha debe pertenecer al periodo seleccionado.',
      );
    }
  }

  /** Tasa IGV + IPM vigente a la fecha del comprobante (Ley 32387 / configuración). */
  private async taxRateAt(
    applicationId: string,
    date: string,
  ): Promise<DocumentTaxRate> {
    const params = await this.taxParams.taxParamsAt(applicationId, date);
    return {
      igvPercent: params.igv.igvPercent,
      ipmPercent: params.igv.ipmPercent,
    };
  }

  private assertSeriesAndNumber(
    documentType: string,
    series: string | null | undefined,
    number: string | null | undefined,
    referencedDocumentType?: string | null,
  ) {
    if (series?.trim()) {
      const seriesError = seriesFormatViolation({
        context: 'SALES',
        documentType,
        series: series.trim().toUpperCase(),
        referencedDocumentType,
      });
      if (seriesError) throw new BadRequestException(seriesError);
    }
    if (number?.trim()) {
      const numberError = documentNumberViolation(documentType, number);
      if (numberError) throw new BadRequestException(numberError);
    }
  }

  async listCustomers(
    applicationSlug: string | undefined,
    filters: ListCustomersFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const customers = await this.sales.listCustomers(applicationId, filters);
    return { customers };
  }

  async createCustomer(
    applicationSlug: string | undefined,
    body: CreateCustomerInput,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const documentNumber = (body.documentNumber ?? body.ruc ?? '')
      .trim()
      .toUpperCase();
    const identityDocType =
      body.identityDocType?.trim() || inferIdentityDocType(documentNumber);
    const documentError = identityDocumentViolation(
      identityDocType,
      documentNumber,
    );
    if (documentError) throw new BadRequestException(documentError);
    if (!body.businessName?.trim())
      throw new BadRequestException('Razón social o nombre obligatorio.');
    try {
      return await this.sales.createCustomer(applicationId, {
        ...body,
        identityDocType,
        documentNumber,
        ruc: documentNumber,
        businessName: body.businessName.trim(),
      });
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async updateCustomer(
    applicationSlug: string | undefined,
    id: string,
    body: UpdateCustomerInput,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const existing = await this.sales.findCustomerById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadCustomer', id);
    try {
      return await this.sales.updateCustomer(applicationId, id, body);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listInvoices(
    applicationSlug: string | undefined,
    filters: ListSalesInvoicesFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const invoices = await this.sales.listInvoices(applicationId, filters);
    return {
      invoices,
      statusLabels: CONTABILIDAD_SALES_STATUS_LABELS,
      taxAffectationLabels: CONTABILIDAD_SALES_TAX_AFFECTATION_LABELS,
      documentTypeLabels: CONTABILIDAD_SALES_DOCUMENT_TYPE_LABELS,
      identityDocTypeLabels: CONTABILIDAD_IDENTITY_DOC_TYPE_LABELS,
    };
  }

  async getInvoice(applicationSlug: string | undefined, id: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const invoice = await this.sales.findInvoiceById(applicationId, id);
    if (!invoice)
      throw new EntityNotFoundException('ContabilidadSalesInvoice', id);
    return invoice;
  }

  async createInvoice(
    applicationSlug: string | undefined,
    body: CreateSalesInvoiceInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.accounts.ensurePcgeSeed(applicationId);
    const period = await this.assertOpenPeriod(applicationId, body.periodId);
    this.assertEntryDateInPeriod(body.issueDate, period.year, period.month);

    const documentType = normalizeDocumentType(body.documentType);
    if (
      !(
        CONTABILIDAD_SALES_INVOICE_DOCUMENT_TYPES as readonly string[]
      ).includes(documentType)
    ) {
      throw new BadRequestException(
        'Tipo de comprobante no válido. Use factura (01), boleta (03), ticket (12) u otro (00); las notas tienen su propio registro.',
      );
    }
    if (!body.customerId && documentType !== CONTABILIDAD_DOCUMENT_TYPE.BOLETA)
      throw new BadRequestException('Seleccione el cliente.');
    if (body.number?.trim() && !body.series?.trim())
      throw new BadRequestException('Indique la serie del número.');
    this.assertSeriesAndNumber(documentType, body.series, body.number);
    if (body.dueDate && body.dueDate < body.issueDate)
      throw new BadRequestException(
        'La fecha de vencimiento no puede ser anterior a la de emisión.',
      );

    const base = parsePenAmount(body.taxableBase);
    if (Number.isNaN(base) || base <= 0) {
      throw new BadRequestException('Base imponible debe ser mayor a cero.');
    }

    const income = await this.accounts.findById(
      applicationId,
      body.incomeAccountId,
    );
    if (!income?.isActive || !income.isMovement) {
      throw new BadRequestException('Cuenta de ingreso no válida.');
    }

    const taxRate = await this.taxRateAt(applicationId, body.issueDate);

    try {
      return await this.sales.createInvoiceWithJournal(
        applicationId,
        { ...body, documentType },
        taxRate,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async cancelInvoice(
    applicationSlug: string | undefined,
    id: string,
    body: CancelSalesDocumentInput = {},
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.sales.cancelInvoice(applicationId, id, body, userId);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listCreditNotes(
    applicationSlug: string | undefined,
    filters: ListSalesCreditNotesFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const creditNotes = await this.sales.listCreditNotes(
      applicationId,
      filters,
    );
    return { creditNotes };
  }

  /** Validaciones comunes de NC/ND y tasa del comprobante modificado. */
  private async prepareNote(
    applicationId: string,
    noteType: string,
    body: CreateSalesCreditNoteInput,
  ): Promise<DocumentTaxRate> {
    await this.accounts.ensurePcgeSeed(applicationId);
    const period = await this.assertOpenPeriod(applicationId, body.periodId);
    this.assertEntryDateInPeriod(body.issueDate, period.year, period.month);
    if (!body.invoiceId?.trim())
      throw new BadRequestException(
        'Indique el comprobante que modifica (una nota modifica un solo comprobante).',
      );
    const invoice = await this.sales.findInvoiceById(
      applicationId,
      body.invoiceId,
    );
    if (!invoice)
      throw new EntityNotFoundException(
        'ContabilidadSalesInvoice',
        body.invoiceId,
      );
    if (body.issueDate < invoice.issueDate)
      throw new BadRequestException(
        'La nota no puede tener fecha anterior al comprobante que modifica.',
      );
    if (body.number?.trim() && !body.series?.trim())
      throw new BadRequestException('Indique la serie del número.');
    this.assertSeriesAndNumber(
      noteType,
      body.series,
      body.number,
      invoice.documentType,
    );
    const base = parsePenAmount(body.taxableBase);
    if (Number.isNaN(base) || base <= 0) {
      throw new BadRequestException('Base imponible debe ser mayor a cero.');
    }
    // La nota sigue la tasa del comprobante que modifica.
    return this.taxRateAt(applicationId, invoice.issueDate);
  }

  async createCreditNote(
    applicationSlug: string | undefined,
    body: CreateSalesCreditNoteInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const taxRate = await this.prepareNote(
      applicationId,
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO,
      body,
    );
    try {
      return await this.sales.createCreditNoteWithJournal(
        applicationId,
        body,
        taxRate,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async cancelCreditNote(
    applicationSlug: string | undefined,
    id: string,
    body: CancelSalesDocumentInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.sales.cancelCreditNote(applicationId, id, body, userId);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listDebitNotes(
    applicationSlug: string | undefined,
    filters: ListSalesDebitNotesFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const debitNotes = await this.sales.listDebitNotes(applicationId, filters);
    return { debitNotes };
  }

  async createDebitNote(
    applicationSlug: string | undefined,
    body: CreateSalesDebitNoteInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const taxRate = await this.prepareNote(
      applicationId,
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO,
      body,
    );
    try {
      return await this.sales.createDebitNoteWithJournal(
        applicationId,
        body,
        taxRate,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async cancelDebitNote(
    applicationSlug: string | undefined,
    id: string,
    body: CancelSalesDocumentInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.sales.cancelDebitNote(applicationId, id, body, userId);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listCollections(
    applicationSlug: string | undefined,
    filters: ListSalesCollectionsFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const collections = await this.sales.listCollections(
      applicationId,
      filters,
    );
    return { collections };
  }

  async createCollection(
    applicationSlug: string | undefined,
    body: CreateSalesCollectionInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.accounts.ensurePcgeSeed(applicationId);
    await this.treasury.ensureDefaults(applicationId);
    const period = await this.assertOpenPeriod(applicationId, body.periodId);
    this.assertEntryDateInPeriod(
      body.collectionDate,
      period.year,
      period.month,
    );

    const amount = parsePenAmount(body.amount);
    if (Number.isNaN(amount) || amount <= 0) {
      throw new BadRequestException('Importe debe ser mayor a cero.');
    }
    if (!body.description?.trim())
      throw new BadRequestException('La glosa es obligatoria.');

    if (
      body.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH &&
      !body.cashBoxId
    ) {
      throw new BadRequestException('Seleccione una caja.');
    }
    if (
      body.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.BANK &&
      !body.bankAccountId
    ) {
      throw new BadRequestException('Seleccione una cuenta bancaria.');
    }

    const receivable = await this.accounts.findByCode(
      applicationId,
      CONTABILIDAD_RECEIVABLE_ACCOUNT_CODE,
    );
    if (!receivable?.isActive || !receivable.isMovement) {
      throw new BadRequestException(
        `Cuenta ${CONTABILIDAD_RECEIVABLE_ACCOUNT_CODE} no disponible en el plan de cuentas.`,
      );
    }

    try {
      return await this.sales.createCollectionWithTreasury(
        applicationId,
        body,
        receivable.id,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async cancelCollection(
    applicationSlug: string | undefined,
    id: string,
    body: CancelSalesDocumentInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.sales.cancelCollection(applicationId, id, body, userId);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }
}
