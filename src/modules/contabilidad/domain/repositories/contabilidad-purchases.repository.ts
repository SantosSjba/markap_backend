import type { DocumentTaxRate } from '../utils/contabilidad-settlement.util';

export const CONTABILIDAD_PURCHASES_REPOSITORY = Symbol(
  'ContabilidadPurchasesRepository',
);

export interface ContabilidadSupplierDto {
  id: string;
  /** Tipo de documento de identidad (tabla 2): 0, 1 DNI, 4 CE, 6 RUC, 7 pasaporte. */
  identityDocType: string;
  /** Número de documento (igual a `ruc`, que se conserva por compatibilidad). */
  documentNumber: string;
  ruc: string;
  businessName: string;
  countryCode: string;
  isNonDomiciled: boolean;
  tradeName: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  /** Saldo por pagar sin recorte: negativo = saldo a favor (pagos en exceso / NC). */
  payableBalance: string;
  invoiceCount: number;
  createdAt: string;
}

export interface ContabilidadPurchaseInvoiceDto {
  id: string;
  supplierId: string;
  supplierRuc: string;
  supplierDocType: string;
  supplierName: string;
  periodId: string;
  documentType: string;
  /** Código de la tabla 10 (01, 02 RH, 03…). */
  sunatDocumentCode: string;
  series: string;
  number: string;
  fullNumber: string;
  issueDate: string;
  /** Fecha de anotación en el registro de compras (periodo contable). */
  accountingDate: string;
  dueDate: string | null;
  taxAffectation: string;
  currencyCode: string;
  exchangeRate: string | null;
  foreignTaxableBase: string | null;
  foreignIgvAmount: string | null;
  foreignTotalAmount: string | null;
  foreignBalanceAmount: string | null;
  expenseAccountId: string;
  expenseAccountCode: string;
  expenseAccountName: string;
  taxableBase: string;
  /** Tributo 1000 (IGV + IPM). */
  igvAmount: string;
  igvPartAmount: string;
  ipmAmount: string;
  taxRatePercent: string | null;
  /** false en boletas, recibos por honorarios y tickets (el IGV va al costo). */
  hasIgvCredit: boolean;
  totalAmount: string;
  /** Detracción vinculada (a depositar en la cuenta del Banco de la Nación del proveedor). */
  detraccionAmount: string;
  detraccionPaidAmount: string;
  paidAmount: string;
  creditedAmount: string;
  debitedAmount: string;
  /** Retenciones practicadas (IGV 3% o renta de 4ta categoría 8%). */
  retentionAmount: string;
  /** Percepciones sufridas (aumentan lo que se paga al proveedor). */
  perceptionAmount: string;
  /** Saldo pendiente sin recorte. */
  balanceAmount: string;
  /** Lo que aún puede pagarse al proveedor (saldo − detracción pendiente de depositar). */
  payableToSupplierAmount: string;
  /** 421 facturas por pagar o 424 honorarios por pagar. */
  payableAccountCode: string;
  status: string;
  notes: string | null;
  journalEntryId: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ContabilidadPurchaseCreditNoteDto {
  id: string;
  supplierId: string;
  supplierRuc: string;
  supplierName: string;
  invoiceId: string | null;
  invoiceFullNumber: string | null;
  invoiceDocumentType: string | null;
  periodId: string;
  sunatDocumentCode: string;
  series: string;
  number: string;
  fullNumber: string;
  issueDate: string;
  taxAffectation: string;
  currencyCode: string;
  exchangeRate: string | null;
  foreignTotalAmount: string | null;
  taxableBase: string;
  igvAmount: string;
  ipmAmount: string;
  totalAmount: string;
  reason: string | null;
  status: string;
  journalEntryId: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export type ContabilidadPurchaseDebitNoteDto =
  ContabilidadPurchaseCreditNoteDto;

export interface ContabilidadPurchasePaymentDto {
  id: string;
  invoiceId: string;
  invoiceFullNumber: string;
  supplierRuc: string;
  supplierName: string;
  periodId: string;
  /** Soles aplicados al comprobante (a su TC). */
  amount: string;
  /** Moneda de la caja/cuenta desde la que se pagó. */
  currencyCode: string;
  foreignAmount: string | null;
  exchangeRate: string | null;
  /** Soles que salieron de caja/banco. */
  cashAmount: string;
  appliedForeignAmount: string | null;
  /** Diferencia de cambio: + ganancia (776), − pérdida (676). */
  fxDifference: string;
  paymentDate: string;
  description: string;
  sourceType: string;
  cashBoxId: string | null;
  cashBoxCode: string | null;
  bankAccountId: string | null;
  bankCode: string | null;
  treasuryMovementId: string | null;
  journalEntryId: string | null;
  status: string;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ListSuppliersFilters {
  search?: string;
  activeOnly?: boolean;
}

export interface ListPurchaseInvoicesFilters {
  periodId?: string;
  supplierId?: string;
  status?: string;
  documentType?: string;
  search?: string;
}

export interface ListPurchaseCreditNotesFilters {
  periodId?: string;
  supplierId?: string;
  /** Notas que modifican esta factura de compra. */
  invoiceId?: string;
  status?: string;
  search?: string;
}

export type ListPurchaseDebitNotesFilters = ListPurchaseCreditNotesFilters;

export interface ListPurchasePaymentsFilters {
  periodId?: string;
  supplierId?: string;
  invoiceId?: string;
  status?: string;
}

export interface CreateSupplierInput {
  /** Tabla 2. Si falta se deduce: 11 dígitos → RUC, 8 → DNI; no domiciliado → 0. */
  identityDocType?: string | null;
  documentNumber?: string | null;
  /** @deprecated Usar documentNumber. */
  ruc?: string | null;
  businessName: string;
  countryCode?: string;
  isNonDomiciled?: boolean;
  tradeName?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface UpdateSupplierInput {
  businessName?: string;
  countryCode?: string;
  isNonDomiciled?: boolean;
  tradeName?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  isActive?: boolean;
}

export interface CreatePurchaseInvoiceInput {
  supplierId: string;
  /** Periodo de registro (contiene accountingDate). */
  periodId: string;
  /** FACTURA, RECIBO_HONORARIOS, BOLETA, TICKET, SERVICIOS_PUBLICOS, OTRO o su código (01, 02, 03, 12, 14, 00). */
  documentType: string;
  /** Serie y número del proveedor. */
  series: string;
  number: string;
  issueDate: string;
  /** Fecha de anotación en el registro (por defecto la emisión; hasta 12 periodos después). */
  accountingDate?: string | null;
  dueDate?: string | null;
  taxAffectation: string;
  currencyCode?: string;
  exchangeRate?: number | string | null;
  foreignTaxableBase?: number | string | null;
  expenseAccountId: string;
  taxableBase: number | string;
  igvAmount?: number | string;
  /** Recibo por honorarios: el emisor tiene suspensión de retenciones de 4ta (formulario 1609). */
  renta4taSuspended?: boolean;
  notes?: string | null;
}

export interface CreatePurchaseCreditNoteInput {
  /** Se toma del comprobante; si se envía debe coincidir. */
  supplierId?: string | null;
  /** Comprobante que modifica (obligatorio). */
  invoiceId: string;
  periodId: string;
  /** Serie y número del proveedor. */
  series: string;
  number: string;
  issueDate: string;
  /** Base en la moneda del comprobante modificado. */
  taxableBase: number | string;
  igvAmount?: number | string;
  reason?: string | null;
}

export type CreatePurchaseDebitNoteInput = CreatePurchaseCreditNoteInput;

export interface CreatePurchasePaymentInput {
  invoiceId: string;
  periodId: string;
  /** Importe en la moneda de la caja/cuenta bancaria que paga. */
  amount: number | string;
  paymentDate: string;
  description: string;
  sourceType: 'CASH' | 'BANK';
  cashBoxId?: string | null;
  bankAccountId?: string | null;
  /** TC manual del día (si falta: el publicado, venta). */
  exchangeRate?: number | string | null;
}

export interface CancelPurchaseDocumentInput {
  reason?: string | null;
  reversalDate?: string | null;
}

export interface ContabilidadPurchasesRepository {
  listSuppliers(
    applicationId: string,
    filters: ListSuppliersFilters,
  ): Promise<ContabilidadSupplierDto[]>;
  findSupplierById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadSupplierDto | null>;
  createSupplier(
    applicationId: string,
    input: CreateSupplierInput,
  ): Promise<ContabilidadSupplierDto>;
  updateSupplier(
    applicationId: string,
    id: string,
    input: UpdateSupplierInput,
  ): Promise<ContabilidadSupplierDto>;

  listInvoices(
    applicationId: string,
    filters: ListPurchaseInvoicesFilters,
  ): Promise<ContabilidadPurchaseInvoiceDto[]>;
  findInvoiceById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadPurchaseInvoiceDto | null>;
  createInvoiceWithJournal(
    applicationId: string,
    input: CreatePurchaseInvoiceInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchaseInvoiceDto>;
  cancelInvoice(
    applicationId: string,
    id: string,
    input?: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchaseInvoiceDto>;

  listCreditNotes(
    applicationId: string,
    filters: ListPurchaseCreditNotesFilters,
  ): Promise<ContabilidadPurchaseCreditNoteDto[]>;
  createCreditNoteWithJournal(
    applicationId: string,
    input: CreatePurchaseCreditNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchaseCreditNoteDto>;
  cancelCreditNote(
    applicationId: string,
    id: string,
    input: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchaseCreditNoteDto>;

  listDebitNotes(
    applicationId: string,
    filters: ListPurchaseDebitNotesFilters,
  ): Promise<ContabilidadPurchaseDebitNoteDto[]>;
  createDebitNoteWithJournal(
    applicationId: string,
    input: CreatePurchaseDebitNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchaseDebitNoteDto>;
  cancelDebitNote(
    applicationId: string,
    id: string,
    input: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchaseDebitNoteDto>;

  listPayments(
    applicationId: string,
    filters: ListPurchasePaymentsFilters,
  ): Promise<ContabilidadPurchasePaymentDto[]>;
  createPaymentWithTreasury(
    applicationId: string,
    input: CreatePurchasePaymentInput,
    payableAccountId: string,
    createdBy?: string | null,
  ): Promise<ContabilidadPurchasePaymentDto>;
  /** Anula el pago: revierte el asiento, anula el movimiento y restituye el saldo. */
  cancelPayment(
    applicationId: string,
    id: string,
    input: CancelPurchaseDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadPurchasePaymentDto>;
}
