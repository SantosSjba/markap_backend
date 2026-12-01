export const CONTABILIDAD_TAXES_REPOSITORY = Symbol(
  'ContabilidadTaxesRepository',
);

/**
 * Liquidación de IGV del periodo (ver computeIgvLiquidation). Los importes son
 * textos con 2 decimales. Los campos heredados se conservan por compatibilidad:
 * retentionsIgv / perceptionsIgv = SUFRIDAS del periodo; balanceToPay = IGV a
 * pagar luego de aplicarlas; balanceInFavor = saldo a favor para el siguiente.
 */
export interface ContabilidadIgvSummaryDto {
  periodId: string;
  year: number;
  month: number;
  /** Tasa total (IGV + IPM) vigente al cierre del periodo. */
  igvPercent: number;
  igvOnlyPercent: number;
  ipmPercent: number;
  salesTaxableBase: string;
  purchaseTaxableBase: string;
  purchaseCreditIgv: string;
  purchaseCreditNoteIgv: string;
  salesDebitIgv: string;
  salesCreditNoteIgv: string;
  retentionsIgv: string;
  perceptionsIgv: string;
  netDebitIgv: string;
  netCreditIgv: string;
  previousCreditBalance: string;
  taxResult: string;
  ownTaxPayable: string;
  previousPerceptionsBalance: string;
  perceptionsApplied: string;
  perceptionsCarryForward: string;
  previousRetentionsBalance: string;
  retentionsApplied: string;
  retentionsCarryForward: string;
  balanceToPay: string;
  balanceInFavor: string;
  /** Retenciones/percepciones practicadas como agente: se declaran aparte. */
  practiced: {
    retentionsPdt626: string;
    perceptionsPdt697: string;
  };
  /** Separación IGV (40111) / IPM (40112) para reportes y asientos. */
  split: {
    debit: { igv: string; ipm: string };
    credit: { igv: string; ipm: string };
    payable: { igv: string; ipm: string };
  };
}

export interface ContabilidadPdt621ExportDto {
  periodId: string;
  year: number;
  month: number;
  ruc: string;
  legalName: string;
  igvSummary: ContabilidadIgvSummaryDto;
  detraccionesTotal: string;
  /** Retenciones de IGV practicadas (PDT 626). */
  retencionesTotal: string;
  /** Percepciones practicadas (PDT 697). */
  percepcionesTotal: string;
  /** Retenciones de renta de 4ta categoría practicadas en el periodo. */
  retencionesRenta4taTotal: string;
  generatedAt: string;
}

export interface ContabilidadDetraccionRateDto {
  id: string;
  sunatCode: string;
  description: string;
  ratePercent: string;
  minAmount: string;
  isActive: boolean;
  validFrom: string | null;
  validTo: string | null;
  annex: string | null;
}

export interface ContabilidadDetraccionDto {
  id: string;
  periodId: string;
  /** PRACTICED (compra: la empresa deposita) o SUFFERED (venta: el cliente depositó). */
  direction: string;
  purchaseInvoiceId: string | null;
  salesInvoiceId: string | null;
  invoiceFullNumber: string | null;
  rateId: string | null;
  rateDescription: string | null;
  supplierRuc: string;
  supplierName: string;
  certificateNumber: string;
  operationDate: string;
  baseAmount: string;
  ratePercent: string;
  amount: string;
  status: string;
  paidAt: string | null;
  treasuryMovementId: string | null;
  journalEntryId: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

/** Filtros comunes de detracciones, retenciones y percepciones. */
export interface ContabilidadWithholdingListFilters {
  periodId?: string;
  /** Estado exacto; undefined = todos. */
  status?: string;
  salesInvoiceId?: string;
  purchaseInvoiceId?: string;
}

export interface ContabilidadRetentionDto {
  id: string;
  periodId: string;
  retentionType: string;
  /** PRACTICED (la empresa es agente) o SUFFERED (le retuvieron). */
  direction: string;
  counterpartyRuc: string;
  counterpartyName: string;
  documentType: string | null;
  documentSeries: string | null;
  documentNumber: string | null;
  fullDocument: string | null;
  issueDate: string;
  taxableBase: string;
  ratePercent: string;
  amount: string;
  purchaseInvoiceId: string | null;
  salesInvoiceId: string | null;
  invoiceFullNumber: string | null;
  journalEntryId: string | null;
  status: string;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ContabilidadPerceptionDto {
  id: string;
  periodId: string;
  perceptionType: string;
  /** PRACTICED (la empresa es agente) o SUFFERED (le percibieron). */
  direction: string;
  customerRuc: string;
  customerName: string;
  salesInvoiceId: string | null;
  purchaseInvoiceId: string | null;
  invoiceFullNumber: string | null;
  issueDate: string;
  taxableBase: string;
  ratePercent: string;
  amount: string;
  treasuryMovementId: string | null;
  journalEntryId: string | null;
  status: string;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface CreateDetraccionInput {
  periodId: string;
  /** PRACTICED (por defecto): compra; SUFFERED: venta. */
  direction?: string | null;
  /** Obligatorio si es practicada. */
  purchaseInvoiceId?: string | null;
  /** Obligatorio si es sufrida. */
  salesInvoiceId?: string | null;
  rateId?: string | null;
  /** Se toman del comprobante vinculado. */
  supplierRuc?: string | null;
  supplierName?: string | null;
  certificateNumber: string;
  operationDate: string;
  baseAmount: number | string;
  ratePercent?: number | string;
  amount?: number | string;
}

export interface PayDetraccionInput {
  paymentDate: string;
  description: string;
  sourceType: 'CASH' | 'BANK';
  cashBoxId?: string | null;
  bankAccountId?: string | null;
}

export interface CreateRetentionInput {
  periodId: string;
  retentionType: string;
  /** PRACTICED (por defecto): compra; SUFFERED: venta (el cliente es agente). */
  direction?: string | null;
  /** Obligatorio si es sufrida. */
  salesInvoiceId?: string | null;
  /** Se toman del comprobante vinculado. */
  counterpartyRuc?: string | null;
  counterpartyName?: string | null;
  documentType?: string | null;
  documentSeries?: string | null;
  documentNumber?: string | null;
  issueDate: string;
  taxableBase: number | string;
  ratePercent?: number | string;
  amount?: number | string;
  purchaseInvoiceId?: string | null;
}

export interface CreatePerceptionInput {
  periodId: string;
  perceptionType: string;
  /** PRACTICED (por defecto): venta (la empresa es agente); SUFFERED: compra. */
  direction?: string | null;
  /** Se toman del comprobante vinculado. */
  customerRuc?: string | null;
  customerName?: string | null;
  /** Obligatorio si es practicada. */
  salesInvoiceId?: string | null;
  /** Obligatorio si es sufrida. */
  purchaseInvoiceId?: string | null;
  issueDate: string;
  taxableBase: number | string;
  ratePercent?: number | string;
  amount?: number | string;
  /** @deprecated La percepción se cobra con el comprobante; no genera movimiento de caja. */
  sourceType?: 'CASH' | 'BANK' | null;
  cashBoxId?: string | null;
  bankAccountId?: string | null;
  description?: string | null;
}

/** Anulación de detracción / retención / percepción. */
export interface CancelWithholdingInput {
  reason: string;
  /** Fecha del asiento de reversión (AAAA-MM-DD); su periodo debe estar abierto. */
  reversalDate?: string | null;
}

export interface ContabilidadTaxesRepository {
  ensureDefaults(applicationId: string): Promise<void>;

  getIgvSummary(
    applicationId: string,
    periodId: string,
    igvPercent: number,
  ): Promise<ContabilidadIgvSummaryDto>;
  getPdt621Export(
    applicationId: string,
    periodId: string,
    company: { ruc: string; legalName: string },
    igvPercent: number,
  ): Promise<ContabilidadPdt621ExportDto>;

  listDetraccionRates(
    applicationId: string,
    onDate?: string,
  ): Promise<ContabilidadDetraccionRateDto[]>;
  listDetracciones(
    applicationId: string,
    filters: ContabilidadWithholdingListFilters,
  ): Promise<ContabilidadDetraccionDto[]>;
  createDetraccion(
    applicationId: string,
    input: CreateDetraccionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadDetraccionDto>;
  payDetraccion(
    applicationId: string,
    id: string,
    input: PayDetraccionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadDetraccionDto>;

  /**
   * Anula la detracción: revierte su asiento o el depósito (movimiento de
   * tesorería) y restituye el saldo del comprobante vinculado.
   */
  cancelDetraccion(
    applicationId: string,
    id: string,
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadDetraccionDto>;

  listRetentions(
    applicationId: string,
    filters: ContabilidadWithholdingListFilters & { retentionType?: string },
  ): Promise<ContabilidadRetentionDto[]>;
  createRetention(
    applicationId: string,
    input: CreateRetentionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadRetentionDto>;

  listPerceptions(
    applicationId: string,
    filters: ContabilidadWithholdingListFilters,
  ): Promise<ContabilidadPerceptionDto[]>;
  createPerception(
    applicationId: string,
    input: CreatePerceptionInput,
    createdBy?: string | null,
  ): Promise<ContabilidadPerceptionDto>;
  cancelRetention(
    applicationId: string,
    id: string,
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadRetentionDto>;
  cancelPerception(
    applicationId: string,
    id: string,
    input: CancelWithholdingInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPerceptionDto>;
}
