export const CONTABILIDAD_EXTENSIONS_REPOSITORY = Symbol(
  'ContabilidadExtensionsRepository',
);

export interface ContabilidadExchangeRateDto {
  id: string;
  rateDate: string;
  currencyCode: string;
  buyRate: string;
  sellRate: string;
  source: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContabilidadJournalTemplateLineDto {
  id: string;
  lineNumber: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  defaultDebit: string;
  defaultCredit: string;
  costCenterId: string | null;
  costCenterCode: string | null;
  description: string | null;
}

export interface ContabilidadJournalTemplateDto {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  lines: ContabilidadJournalTemplateLineDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ContabilidadInventorySnapshotDto {
  id: string;
  periodId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  balance: string;
  createdAt: string;
}

export interface ContabilidadElectronicDocumentLogDto {
  id: string;
  periodId: string | null;
  legalEntityId: string | null;
  /** Documento de origen (SALES_INVOICE, SALES_CREDIT_NOTE…) cuando lo hay. */
  sourceType: string | null;
  sourceId: string | null;
  documentKind: string;
  documentRef: string;
  sunatStatus: string;
  /** Etiqueta del estado (Simulado, Aceptado…). */
  statusLabel: string;
  sunatResponseCode: string | null;
  sunatResponseMessage: string | null;
  /** true si la respuesta es del proveedor simulado (sin validez tributaria). */
  isSimulated: boolean;
  ticket: string | null;
  /** Fecha de emisión del comprobante de origen (AAAA-MM-DD). */
  issueDate: string | null;
  /** Fecha límite de envío a SUNAT (AAAA-MM-DD). */
  sendDeadline: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  xmlHash: string | null;
  cdrReference: string | null;
  /** Proveedor que procesó el envío (MOCK, NUBEFACT…). */
  providerCode: string | null;
  /** Enlaces del OSE/PSE: representación impresa, XML firmado y CDR. */
  pdfUrl: string | null;
  xmlUrl: string | null;
  cdrUrl: string | null;
  /** Hay XML / CDR guardados en MARKAP para descargar. */
  hasXml: boolean;
  hasCdr: boolean;
  lastCheckedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IncomeTaxSummaryDto {
  periodId: string;
  year: number;
  month: number;
  totalIncome: string;
  totalExpenses: string;
  netIncomeBeforeTax: string;
  rentaAccountBalance: string;
  estimatedTaxProvision: string;
}

export interface IncomeTaxAdjustmentsDto {
  deductibleAdjustments: string;
  nonDeductibleAdjustments: string;
  otherIncomeAdjustments: string;
  otherExpenseAdjustments: string;
  advancePaymentAmount: string;
  notes: string | null;
}

export interface IncomeTaxRetentionLineDto {
  id: string;
  issueDate: string;
  counterpartyRuc: string;
  counterpartyName: string;
  documentRef: string | null;
  taxableBase: string;
  ratePercent: string;
  amount: string;
}

export interface IncomeTaxMonthlyTrendDto {
  periodId: string;
  year: number;
  month: number;
  label: string;
  netIncome: string;
  estimatedTax: string;
  accumulatedNetIncome: string;
  /** Ingresos netos del mes (base del pago a cuenta / cuota RER). */
  netRevenue: string;
  /** Pago a cuenta (o cuota RER) calculado automáticamente. */
  advancePayment: string;
  advanceRatePercent: string;
  advanceMethod: string;
  /** Pago a cuenta que se resta del impuesto anual: pagado registrado o, si no, calculado. */
  appliedAdvancePayment: string;
  /** REGISTERED (pagado registrado) o COMPUTED (calculado). */
  appliedAdvanceSource: string;
}

export interface IncomeTaxBracketLineDto {
  label: string;
  base: string;
  ratePercent: string;
  tax: string;
}

export interface IncomeTaxAdvancePaymentDto {
  method: string;
  methodLabel: string;
  ratePercent: string;
  base: string;
  amount: string;
  /** Coeficiente usado (ratio) o null si se aplicó el mínimo / 1% / RER. */
  coefficient: string | null;
}

export interface IncomeTaxDetailDto {
  periodId: string;
  year: number;
  month: number;
  ruc: string;
  legalName: string;
  incomeTaxRatePercent: string;
  totalIncome: string;
  totalExpenses: string;
  netIncomeBeforeTax: string;
  taxableBase: string;
  estimatedTaxProvision: string;
  ytdNetIncome: string;
  ytdTaxableBase: string;
  /** Ajustes tributarios netos del año (adiciones − deducciones): ytdTaxableBase − ytdNetIncome. */
  ytdAdjustmentsNet: string;
  ytdEstimatedTax: string;
  rentaAccountBalance: string;
  adjustments: IncomeTaxAdjustmentsDto;
  /** Retenciones de renta PRACTICADAS (4ta categoría a terceros): no son crédito propio. */
  retentionsPeriod: IncomeTaxRetentionLineDto[];
  retentionsPeriodTotal: string;
  retentionsYtdTotal: string;
  /** Retenciones de renta SUFRIDAS (crédito contra el impuesto anual). */
  sufferedRetentionsYtdTotal: string;
  /**
   * Pagos a cuenta aplicados del año (regla única, mes a mes): el pagado
   * registrado si existe; si no, el calculado. Es lo que resta netTaxBalanceYtd.
   */
  advancePaymentsYtd: string;
  /** Meses del año con pago a cuenta registrado manualmente. */
  registeredAdvanceMonths: number;
  /** Impuesto estimado − pagos a cuenta aplicados − retenciones sufridas (con signo). */
  netTaxBalanceYtd: string;
  monthlyTrend: IncomeTaxMonthlyTrendDto[];
  taxRegime: string;
  taxRegimeLabel: string;
  uit: string;
  uitYear: number;
  uitIsProvisional: boolean;
  /** RER: false (sin declaración anual, la cuota mensual es definitiva). */
  hasAnnualReturn: boolean;
  ytdTaxBrackets: IncomeTaxBracketLineDto[];
  /** Pago a cuenta del periodo calculado automáticamente (PDT 621, casilla 301 base). */
  advancePayment: IncomeTaxAdvancePaymentDto;
  /** Pagos a cuenta calculados del ejercicio hasta el periodo. */
  computedAdvancePaymentsYtd: string;
  ytdNetRevenue: string;
}

export interface UpsertIncomeTaxPeriodInput {
  deductibleAdjustments?: number | string;
  nonDeductibleAdjustments?: number | string;
  otherIncomeAdjustments?: number | string;
  otherExpenseAdjustments?: number | string;
  advancePaymentAmount?: number | string;
  notes?: string | null;
}

export interface IncomeTaxExportDto {
  periodId: string;
  year: number;
  month: number;
  ruc: string;
  legalName: string;
  generatedAt: string;
  detail: IncomeTaxDetailDto;
}

export interface ApplyJournalTemplateResultDto {
  templateId: string;
  templateName: string;
  description: string;
  lines: {
    lineNumber: number;
    accountId: string;
    accountCode: string;
    accountName: string;
    debit: string;
    credit: string;
    costCenterId: string | null;
    description: string | null;
  }[];
}

export interface ResolvedExchangeRateDto {
  currencyCode: string;
  requestedDate: string;
  /** Fecha de la publicación usada (la última igual o anterior a la pedida). */
  rateDate: string;
  isFallback: boolean;
  buyRate: string;
  sellRate: string;
  /** Naturaleza de la operación (ASSET, SALE, COLLECTION, LIABILITY, PURCHASE, PAYMENT, TAX). */
  nature: string;
  /** BUY = compra, SELL = venta. */
  side: 'BUY' | 'SELL';
  sideLabel: string;
  rate: string;
}

export interface ListExchangeRatesFilters {
  dateFrom?: string;
  dateTo?: string;
  currencyCode?: string;
}

export interface UpsertExchangeRateInput {
  rateDate: string;
  currencyCode: string;
  buyRate: number | string;
  sellRate: number | string;
  source?: string | null;
}

export interface JournalTemplateLineInput {
  lineNumber: number;
  accountId: string;
  defaultDebit?: number | string;
  defaultCredit?: number | string;
  costCenterId?: string | null;
  description?: string | null;
}

export interface CreateJournalTemplateInput {
  name: string;
  description?: string | null;
  isActive?: boolean;
  lines: JournalTemplateLineInput[];
}

export interface UpdateJournalTemplateInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
  lines?: JournalTemplateLineInput[];
}

export interface ListElectronicDocumentLogsFilters {
  periodId?: string;
  documentKind?: string;
  search?: string;
  sourceType?: string;
  sourceId?: string;
}

export interface CreateElectronicDocumentLogInput {
  periodId?: string | null;
  documentKind: string;
  documentRef: string;
  sunatStatus?: string;
  xmlHash?: string | null;
  cdrReference?: string | null;
  notes?: string | null;
}

export interface ContabilidadExtensionsRepository {
  listExchangeRates(
    applicationId: string,
    filters: ListExchangeRatesFilters,
  ): Promise<ContabilidadExchangeRateDto[]>;
  upsertExchangeRate(
    applicationId: string,
    input: UpsertExchangeRateInput,
  ): Promise<ContabilidadExchangeRateDto>;
  /**
   * Elimina un tipo de cambio. Los documentos ya registrados conservan el tipo
   * de cambio que guardaron; devuelve el registro eliminado o null si no existe.
   */
  deleteExchangeRate(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadExchangeRateDto | null>;
  /** Tipo de cambio para una fecha (o el último publicado antes) según la naturaleza. */
  resolveExchangeRate(
    applicationId: string,
    currencyCode: string,
    date: string,
    nature?: string,
  ): Promise<ResolvedExchangeRateDto>;

  listJournalTemplates(
    applicationId: string,
  ): Promise<ContabilidadJournalTemplateDto[]>;
  findJournalTemplateById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadJournalTemplateDto | null>;
  createJournalTemplate(
    applicationId: string,
    input: CreateJournalTemplateInput,
  ): Promise<ContabilidadJournalTemplateDto>;
  updateJournalTemplate(
    applicationId: string,
    id: string,
    input: UpdateJournalTemplateInput,
  ): Promise<ContabilidadJournalTemplateDto>;
  deleteJournalTemplate(applicationId: string, id: string): Promise<void>;
  applyJournalTemplate(
    applicationId: string,
    templateId: string,
  ): Promise<ApplyJournalTemplateResultDto>;

  generateInventorySnapshot(
    applicationId: string,
    periodId: string,
  ): Promise<ContabilidadInventorySnapshotDto[]>;
  listInventorySnapshots(
    applicationId: string,
    periodId: string,
  ): Promise<ContabilidadInventorySnapshotDto[]>;

  listElectronicDocumentLogs(
    applicationId: string,
    filters: ListElectronicDocumentLogsFilters,
  ): Promise<ContabilidadElectronicDocumentLogDto[]>;
  createElectronicDocumentLog(
    applicationId: string,
    input: CreateElectronicDocumentLogInput,
  ): Promise<ContabilidadElectronicDocumentLogDto>;

  getIncomeTaxSummary(
    applicationId: string,
    periodId: string,
  ): Promise<IncomeTaxSummaryDto>;
  getIncomeTaxDetail(
    applicationId: string,
    periodId: string,
  ): Promise<IncomeTaxDetailDto>;
  upsertIncomeTaxPeriodSummary(
    applicationId: string,
    periodId: string,
    input: UpsertIncomeTaxPeriodInput,
  ): Promise<IncomeTaxDetailDto>;
  exportIncomeTaxDraft(
    applicationId: string,
    periodId: string,
  ): Promise<IncomeTaxExportDto>;
}
