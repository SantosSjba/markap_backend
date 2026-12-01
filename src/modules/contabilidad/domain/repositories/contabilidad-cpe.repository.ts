export const CONTABILIDAD_CPE_REPOSITORY = Symbol('ContabilidadCpeRepository');

export interface ContabilidadCpeProviderConfigDto {
  id: string;
  legalEntityId: string;
  legalEntityCode: string;
  legalEntityRuc: string;
  providerCode: string;
  apiBaseUrl: string | null;
  apiTokenHint: string | null;
  hasApiToken: boolean;
  /** El token anterior (base64) se borró en la migración: pedir que se vuelva a ingresar. */
  secretReentryRequired: boolean;
  certificateHint: string | null;
  useSandbox: boolean;
  isActive: boolean;
  /** Enviar el comprobante de venta al proveedor apenas se registra. */
  autoEmitOnCreate: boolean;
  /** Cuenta de detracciones del emisor en el Banco de la Nación. */
  detractionAccount: string | null;
  /** Último «Probar conexión». */
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  updatedAt: string;
}

export interface UpsertCpeProviderConfigInput {
  providerCode: string;
  apiBaseUrl?: string | null;
  apiToken?: string | null;
  certificateHint?: string | null;
  useSandbox?: boolean;
  isActive?: boolean;
  autoEmitOnCreate?: boolean;
  detractionAccount?: string | null;
}

/** Enlaces y datos que devuelve un OSE/PSE real. */
export interface CpeProviderArtifacts {
  providerCode?: string | null;
  pdfUrl?: string | null;
  xmlUrl?: string | null;
  cdrUrl?: string | null;
  qrContent?: string | null;
  hashCode?: string | null;
}

export interface ContabilidadCpeEmitResultDto {
  logId: string;
  sourceType: string;
  sourceId: string;
  documentRef: string;
  sunatStatus: string;
  sunatResponseCode: string | null;
  sunatResponseMessage: string | null;
  xmlHash: string | null;
  cdrReference: string | null;
  electronicStatus: string;
  /** Etiqueta legible del estado (p. ej. «Simulado (sin validez ante SUNAT)»). */
  statusLabel: string;
  isSimulated: boolean;
  sendDeadline: string | null;
  providerCode: string | null;
  pdfUrl: string | null;
  xmlUrl: string | null;
  cdrUrl: string | null;
  ticket: string | null;
}

/** Registro de envío para «Consultar estado». */
export interface CpeLogForStatusQuery {
  id: string;
  legalEntityId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  documentKind: string;
  documentRef: string;
  sunatStatus: string;
  ticket: string | null;
  xmlContent: string | null;
  providerCode: string | null;
  isSimulated: boolean;
  sendDeadline: string | null;
}

export interface ContabilidadCpeDocumentArtifactDto {
  logId: string;
  documentRef: string;
  contentType: string;
  filename: string;
  content: string;
}

export interface CpeSalesInvoiceEmitContext {
  applicationId: string;
  legalEntityId: string;
  invoiceId: string;
  periodId: string;
  documentType: string;
  series: string;
  number: string;
  fullNumber: string;
  issueDate: string;
  taxAffectation: string;
  currencyCode: string;
  taxableBase: string;
  igvAmount: string;
  totalAmount: string;
  /** Base en la moneda del comprobante cuando no es PEN. */
  foreignTaxableBase: string | null;
  /** Tipo de cambio del comprobante (null en PEN). */
  exchangeRate: string | null;
  customerEmail: string | null;
  /** Detracción vigente vinculada al comprobante (catálogo 54, tasa e importe en soles). */
  detraccion: { sunatCode: string; ratePercent: string; amount: string } | null;
  customerRuc: string;
  customerName: string;
  customerAddress: string | null;
  issuerRuc: string;
  issuerLegalName: string;
  issuerTradeName: string | null;
  issuerAddress: string;
  existingLogId: string | null;
  currentElectronicStatus: string;
  /** AAAA-MM-DD; si es posterior a la emisión la forma de pago es Crédito. */
  dueDate: string | null;
  /** Catálogo 06 desde el registro del cliente; nulo → se infiere del número. */
  customerDocType: string | null;
  issuerUbigeo: string | null;
  notes: string | null;
}

export interface CpeSalesNoteEmitContext {
  applicationId: string;
  legalEntityId: string;
  noteId: string;
  kind: 'CREDIT' | 'DEBIT';
  periodId: string;
  series: string;
  number: string;
  fullNumber: string;
  issueDate: string;
  currencyCode: string;
  taxableBase: string;
  igvAmount: string;
  totalAmount: string;
  reason: string | null;
  exchangeRate: string | null;
  /** Total en la moneda del comprobante cuando no es PEN. */
  foreignTotalAmount: string | null;
  customerEmail: string | null;
  customerRuc: string;
  customerName: string;
  customerAddress: string | null;
  customerDocType: string | null;
  issuerRuc: string;
  issuerLegalName: string;
  issuerTradeName: string | null;
  issuerAddress: string;
  issuerUbigeo: string | null;
  /** Comprobante modificado (uno solo; obligatorio desde 2027). */
  reference: {
    invoiceId: string;
    documentType: string;
    series: string;
    number: string;
    issueDate: string;
    totalAmount: string;
    taxAffectation: string;
  } | null;
  existingLogId: string | null;
}

export interface CpeBoletaSummaryRow {
  invoiceId: string;
  series: string;
  number: string;
  currencyCode: string;
  taxAffectation: string;
  taxableBase: string;
  igvAmount: string;
  totalAmount: string;
  customerRuc: string;
  customerDocType: string | null;
  status: string;
}

export interface CpeVoidCandidate {
  invoiceId: string;
  legalEntityId: string;
  documentType: string;
  series: string;
  number: string;
  issueDate: string;
  electronicStatus: string;
  status: string;
}

export interface CpeIssuerInfo {
  legalEntityId: string;
  ruc: string;
  legalName: string;
  tradeName: string | null;
  address: string;
  ubigeo: string | null;
}

export interface ContabilidadCpeRepository {
  getProviderConfig(
    applicationId: string,
    legalEntityId: string,
  ): Promise<ContabilidadCpeProviderConfigDto | null>;
  upsertProviderConfig(
    applicationId: string,
    legalEntityId: string,
    input: UpsertCpeProviderConfigInput,
  ): Promise<ContabilidadCpeProviderConfigDto>;
  getSalesInvoiceEmitContext(
    applicationId: string,
    invoiceId: string,
  ): Promise<CpeSalesInvoiceEmitContext | null>;
  saveEmitResult(input: {
    applicationId: string;
    legalEntityId: string;
    periodId: string | null;
    sourceType: string;
    sourceId: string;
    documentKind: string;
    documentRef: string;
    sunatStatus: string;
    sunatResponseCode: string | null;
    sunatResponseMessage: string | null;
    xmlHash: string;
    xmlContent: string;
    cdrReference: string | null;
    cdrContent: string | null;
    existingLogId: string | null;
    sentAt: Date | null;
    acceptedAt: Date | null;
    isSimulated?: boolean;
    ticket?: string | null;
    sendDeadline?: string | null;
    artifacts?: CpeProviderArtifacts;
    /** Facturas cuyo estado electrónico se actualiza (p. ej. baja → VOIDED). */
    affectedInvoiceIds?: string[];
    affectedInvoiceStatus?: string;
  }): Promise<ContabilidadCpeEmitResultDto>;
  getSalesNoteEmitContext(
    applicationId: string,
    noteId: string,
    kind: 'CREDIT' | 'DEBIT',
  ): Promise<CpeSalesNoteEmitContext | null>;
  findLogBySource(
    applicationId: string,
    sourceType: string,
    sourceId: string,
  ): Promise<{ id: string; sunatStatus: string } | null>;
  getIssuer(
    applicationId: string,
    legalEntityId: string,
  ): Promise<CpeIssuerInfo | null>;
  listBoletasForSummary(
    applicationId: string,
    legalEntityId: string,
    issueDate: string,
  ): Promise<CpeBoletaSummaryRow[]>;
  listVoidCandidates(
    applicationId: string,
    invoiceIds: string[],
  ): Promise<CpeVoidCandidate[]>;
  countBatchesOn(
    applicationId: string,
    documentKind: string,
    generationDate: string,
  ): Promise<number>;
  /** Token descifrado para un proveedor real (nunca exponer por HTTP). */
  readApiToken(
    applicationId: string,
    legalEntityId: string,
  ): Promise<string | null>;
  getLogForStatusQuery(
    applicationId: string,
    logId: string,
  ): Promise<CpeLogForStatusQuery | null>;
  /** Actualiza el estado tras «Consultar estado» (y el del comprobante de origen). */
  updateLogStatus(input: {
    applicationId: string;
    logId: string;
    sourceType: string | null;
    sourceId: string | null;
    sunatStatus: string;
    sunatResponseCode: string | null;
    sunatResponseMessage: string | null;
    cdrReference: string | null;
    acceptedAt: Date | null;
    ticket: string | null;
    artifacts?: CpeProviderArtifacts;
    affectedInvoiceIds?: string[];
    affectedInvoiceStatus?: string;
  }): Promise<ContabilidadCpeEmitResultDto>;
  findInvoiceIdsByRefs(
    applicationId: string,
    legalEntityId: string,
    refs: { series: string; number: string }[],
  ): Promise<string[]>;
  saveTestResult(
    applicationId: string,
    legalEntityId: string,
    result: { ok: boolean; message: string },
  ): Promise<void>;
  getDocumentArtifact(
    applicationId: string,
    logId: string,
    kind: 'xml' | 'cdr',
  ): Promise<ContabilidadCpeDocumentArtifactDto | null>;
}
