import { mapOperationError } from '../../../../shared/application/errors/map-operation-error';
import { PersistenceErrorPort } from '../../../../shared/application/ports/persistence-error.port';

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import { parseDateOnly } from '../../../../shared/domain/utils/peru-date.util';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import { CONTABILIDAD_PERIOD_STATUS } from '../../domain/constants/contabilidad-period.defaults';
import {
  CONTABILIDAD_PAYABLE_ACCOUNT_CODE,
  CONTABILIDAD_PURCHASE_DOCUMENT_TYPE_LABELS,
  CONTABILIDAD_PURCHASE_STATUS_LABELS,
  CONTABILIDAD_PURCHASE_TAX_AFFECTATION_LABELS,
} from '../../domain/constants/contabilidad-purchases.defaults';
import { CONTABILIDAD_TREASURY_SOURCE_TYPE } from '../../domain/constants/contabilidad-treasury.defaults';
import type { ContabilidadAccountRepository } from '../../domain/repositories/contabilidad-account.repository';
import { CONTABILIDAD_ACCOUNT_REPOSITORY } from '../../domain/repositories/contabilidad-account.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import type {
  CancelPurchaseDocumentInput,
  ContabilidadPurchasesRepository,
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
} from '../../domain/repositories/contabilidad-purchases.repository';
import { CONTABILIDAD_PURCHASES_REPOSITORY } from '../../domain/repositories/contabilidad-purchases.repository';
import type { ContabilidadTreasuryRepository } from '../../domain/repositories/contabilidad-treasury.repository';
import { CONTABILIDAD_TREASURY_REPOSITORY } from '../../domain/repositories/contabilidad-treasury.repository';
import {
  CONTABILIDAD_DOCUMENT_TYPE,
  CONTABILIDAD_IDENTITY_DOC_TYPE,
  CONTABILIDAD_IDENTITY_DOC_TYPE_LABELS,
  CONTABILIDAD_PURCHASE_INVOICE_DOCUMENT_TYPES,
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
import {
  purchaseRecordingViolation,
  type DocumentTaxRate,
} from '../../domain/utils/contabilidad-settlement.util';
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
export class ContabilidadPurchasesOperationsService {
  constructor(
    private readonly persistenceErrors: PersistenceErrorPort,

    @Inject(CONTABILIDAD_PURCHASES_REPOSITORY)
    private readonly purchases: ContabilidadPurchasesRepository,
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

  /** Tasa IGV + IPM vigente a la fecha de emisión (Ley 32387 / configuración). */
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
    series: string,
    number: string,
    referencedDocumentType?: string | null,
  ) {
    if (!series?.trim() || !number?.trim())
      throw new BadRequestException('Serie y número son obligatorios.');
    const seriesError = seriesFormatViolation({
      context: 'PURCHASE',
      documentType,
      series: series.trim().toUpperCase(),
      referencedDocumentType,
    });
    if (seriesError) throw new BadRequestException(seriesError);
    const numberError = documentNumberViolation(documentType, number);
    if (numberError) throw new BadRequestException(numberError);
  }

  async listSuppliers(
    applicationSlug: string | undefined,
    filters: ListSuppliersFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const suppliers = await this.purchases.listSuppliers(
      applicationId,
      filters,
    );
    return { suppliers };
  }

  async createSupplier(
    applicationSlug: string | undefined,
    body: CreateSupplierInput,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const documentNumber = (body.documentNumber ?? body.ruc ?? '')
      .trim()
      .toUpperCase();
    const identityDocType =
      body.identityDocType?.trim() ||
      (body.isNonDomiciled
        ? CONTABILIDAD_IDENTITY_DOC_TYPE.OTHER
        : inferIdentityDocType(documentNumber));
    const documentError = identityDocumentViolation(
      identityDocType,
      documentNumber,
    );
    if (documentError) throw new BadRequestException(documentError);
    if (!body.businessName?.trim())
      throw new BadRequestException('Razón social o nombre obligatorio.');
    try {
      return await this.purchases.createSupplier(applicationId, {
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

  async updateSupplier(
    applicationSlug: string | undefined,
    id: string,
    body: UpdateSupplierInput,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const existing = await this.purchases.findSupplierById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadSupplier', id);
    try {
      return await this.purchases.updateSupplier(applicationId, id, body);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listInvoices(
    applicationSlug: string | undefined,
    filters: ListPurchaseInvoicesFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const invoices = await this.purchases.listInvoices(applicationId, filters);
    return {
      invoices,
      statusLabels: CONTABILIDAD_PURCHASE_STATUS_LABELS,
      taxAffectationLabels: CONTABILIDAD_PURCHASE_TAX_AFFECTATION_LABELS,
      documentTypeLabels: CONTABILIDAD_PURCHASE_DOCUMENT_TYPE_LABELS,
      identityDocTypeLabels: CONTABILIDAD_IDENTITY_DOC_TYPE_LABELS,
    };
  }

  async getInvoice(applicationSlug: string | undefined, id: string) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const invoice = await this.purchases.findInvoiceById(applicationId, id);
    if (!invoice)
      throw new EntityNotFoundException('ContabilidadPurchaseInvoice', id);
    return invoice;
  }

  async createInvoice(
    applicationSlug: string | undefined,
    body: CreatePurchaseInvoiceInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.accounts.ensurePcgeSeed(applicationId);
    const period = await this.assertOpenPeriod(applicationId, body.periodId);
    // El periodo es el de registro: contiene la fecha de anotación (por defecto la emisión).
    const accountingDate = body.accountingDate?.trim() || body.issueDate;
    this.assertEntryDateInPeriod(accountingDate, period.year, period.month);
    const recordingError = purchaseRecordingViolation(
      body.issueDate,
      accountingDate,
    );
    if (recordingError) throw new BadRequestException(recordingError);
    if (body.dueDate && body.dueDate < body.issueDate)
      throw new BadRequestException(
        'La fecha de vencimiento no puede ser anterior a la de emisión.',
      );

    const documentType = normalizeDocumentType(body.documentType);
    if (
      !(
        CONTABILIDAD_PURCHASE_INVOICE_DOCUMENT_TYPES as readonly string[]
      ).includes(documentType)
    ) {
      throw new BadRequestException(
        'Tipo de comprobante no válido. Use factura (01), recibo por honorarios (02), boleta (03), ticket (12), servicios públicos (14) u otro (00); las notas tienen su propio registro.',
      );
    }
    this.assertSeriesAndNumber(documentType, body.series, body.number);

    const base = parsePenAmount(body.taxableBase);
    if (Number.isNaN(base) || base <= 0) {
      throw new BadRequestException('Base imponible debe ser mayor a cero.');
    }

    const expense = await this.accounts.findById(
      applicationId,
      body.expenseAccountId,
    );
    if (!expense?.isActive || !expense.isMovement) {
      throw new BadRequestException('Cuenta de gasto/compra no válida.');
    }

    const taxRate = await this.taxRateAt(applicationId, body.issueDate);

    try {
      return await this.purchases.createInvoiceWithJournal(
        applicationId,
        { ...body, documentType, accountingDate },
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
    body: CancelPurchaseDocumentInput = {},
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.purchases.cancelInvoice(
        applicationId,
        id,
        body,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  /** Validaciones comunes de NC/ND del proveedor y tasa del comprobante modificado. */
  private async prepareNote(
    applicationId: string,
    noteType: string,
    body: CreatePurchaseCreditNoteInput,
  ): Promise<DocumentTaxRate> {
    await this.accounts.ensurePcgeSeed(applicationId);
    const period = await this.assertOpenPeriod(applicationId, body.periodId);
    this.assertEntryDateInPeriod(body.issueDate, period.year, period.month);
    if (!body.invoiceId?.trim())
      throw new BadRequestException(
        'Indique el comprobante que modifica (una nota modifica un solo comprobante).',
      );
    const invoice = await this.purchases.findInvoiceById(
      applicationId,
      body.invoiceId,
    );
    if (!invoice)
      throw new EntityNotFoundException(
        'ContabilidadPurchaseInvoice',
        body.invoiceId,
      );
    if (body.issueDate < invoice.issueDate)
      throw new BadRequestException(
        'La nota no puede tener fecha anterior al comprobante que modifica.',
      );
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
    return this.taxRateAt(applicationId, invoice.issueDate);
  }

  async listCreditNotes(
    applicationSlug: string | undefined,
    filters: ListPurchaseCreditNotesFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const creditNotes = await this.purchases.listCreditNotes(
      applicationId,
      filters,
    );
    return { creditNotes };
  }

  async createCreditNote(
    applicationSlug: string | undefined,
    body: CreatePurchaseCreditNoteInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const taxRate = await this.prepareNote(
      applicationId,
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO,
      body,
    );
    try {
      return await this.purchases.createCreditNoteWithJournal(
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
    body: CancelPurchaseDocumentInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.purchases.cancelCreditNote(
        applicationId,
        id,
        body,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listDebitNotes(
    applicationSlug: string | undefined,
    filters: ListPurchaseDebitNotesFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const debitNotes = await this.purchases.listDebitNotes(
      applicationId,
      filters,
    );
    return { debitNotes };
  }

  async createDebitNote(
    applicationSlug: string | undefined,
    body: CreatePurchaseDebitNoteInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const taxRate = await this.prepareNote(
      applicationId,
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO,
      body,
    );
    try {
      return await this.purchases.createDebitNoteWithJournal(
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
    body: CancelPurchaseDocumentInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.purchases.cancelDebitNote(
        applicationId,
        id,
        body,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async listPayments(
    applicationSlug: string | undefined,
    filters: ListPurchasePaymentsFilters,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const payments = await this.purchases.listPayments(applicationId, filters);
    return { payments };
  }

  async createPayment(
    applicationSlug: string | undefined,
    body: CreatePurchasePaymentInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    await this.accounts.ensurePcgeSeed(applicationId);
    await this.treasury.ensureDefaults(applicationId);
    const period = await this.assertOpenPeriod(applicationId, body.periodId);
    this.assertEntryDateInPeriod(body.paymentDate, period.year, period.month);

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

    const payable = await this.accounts.findByCode(
      applicationId,
      CONTABILIDAD_PAYABLE_ACCOUNT_CODE,
    );
    if (!payable?.isActive || !payable.isMovement) {
      throw new BadRequestException(
        `Cuenta ${CONTABILIDAD_PAYABLE_ACCOUNT_CODE} no disponible en el plan de cuentas.`,
      );
    }

    try {
      return await this.purchases.createPaymentWithTreasury(
        applicationId,
        body,
        payable.id,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async cancelPayment(
    applicationSlug: string | undefined,
    id: string,
    body: CancelPurchaseDocumentInput,
    userId?: string | null,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    try {
      return await this.purchases.cancelPayment(
        applicationId,
        id,
        body,
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }
}
