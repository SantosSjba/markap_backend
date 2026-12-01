export const CONTABILIDAD_SALES_REPOSITORY = Symbol(
  'ContabilidadSalesRepository',
);

import type { DocumentTaxRate } from '../utils/contabilidad-settlement.util';

export interface ContabilidadCustomerDto {
  id: string;
  /** Tipo de documento de identidad (tabla 2): 0, 1 DNI, 4 CE, 6 RUC, 7 pasaporte. */
  identityDocType: string;
  /** Número de documento (igual a `ruc`, que se conserva por compatibilidad). */
  documentNumber: string;
  ruc: string;
  businessName: string;
  tradeName: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  /** Saldo por cobrar sin recorte: negativo = saldo a favor del cliente. */
  receivableBalance: string;
  invoiceCount: number;
  createdAt: string;
}

export interface ContabilidadSalesInvoiceDto {
  id: string;
  customerId: string;
  customerRuc: string;
  customerDocType: string;
  customerName: string;
  periodId: string;
  documentType: string;
  /** Código de la tabla 10 (01 factura, 03 boleta…). */
  sunatDocumentCode: string;
  series: string;
  number: string;
  fullNumber: string;
  issueDate: string;
  dueDate: string | null;
  taxAffectation: string;
  currencyCode: string;
  exchangeRate: string | null;
  foreignTaxableBase: string | null;
  foreignIgvAmount: string | null;
  foreignTotalAmount: string | null;
  /** Saldo en la moneda del comprobante (solo moneda extranjera). */
  foreignBalanceAmount: string | null;
  incomeAccountId: string;
  incomeAccountCode: string;
  incomeAccountName: string;
  taxableBase: string;
  /** Tributo 1000 (IGV + IPM). */
  igvAmount: string;
  /** Parte IGV (40111) y parte IPM (40112) del tributo. */
  igvPartAmount: string;
  ipmAmount: string;
  taxRatePercent: string | null;
  totalAmount: string;
  collectedAmount: string;
  creditedAmount: string;
  debitedAmount: string;
  retentionAmount: string;
  detraccionAmount: string;
  perceptionAmount: string;
  /** Saldo pendiente sin recorte (total + ND + percepción − NC − cobros − retención − detracción). */
  balanceAmount: string;
  status: string;
  electronicStatus: string;
  electronicLogId: string | null;
  notes: string | null;
  journalEntryId: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface ContabilidadSalesCreditNoteDto {
  id: string;
  customerId: string;
  customerRuc: string;
  customerName: string;
  invoiceId: string | null;
  invoiceFullNumber: string | null;
  /** Tipo del comprobante modificado (FACTURA / BOLETA). */
  invoiceDocumentType: string | null;
  periodId: string;
  /** 07 nota de crédito / 08 nota de débito. */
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
  /** Estado del envío electrónico (null si aún no se emitió el CPE). */
  electronicStatus: string | null;
  electronicStatusLabel: string | null;
  electronicLogId: string | null;
  createdAt: string;
}

export interface ContabilidadSalesDebitNoteDto {
  id: string;
  customerId: string;
  customerRuc: string;
  customerName: string;
  invoiceId: string | null;
  invoiceFullNumber: string | null;
  /** Tipo del comprobante modificado (FACTURA / BOLETA). */
  invoiceDocumentType: string | null;
  periodId: string;
  /** 07 nota de crédito / 08 nota de débito. */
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
  /** Estado del envío electrónico (null si aún no se emitió el CPE). */
  electronicStatus: string | null;
  electronicStatusLabel: string | null;
  electronicLogId: string | null;
  createdAt: string;
}

export interface ContabilidadSalesCollectionDto {
  id: string;
  invoiceId: string;
  invoiceFullNumber: string;
  customerRuc: string;
  customerName: string;
  periodId: string;
  /** Soles aplicados al comprobante (a su TC). */
  amount: string;
  /** Moneda de la caja/cuenta que recibió el dinero. */
  currencyCode: string;
  /** Importe recibido en esa moneda (si no es PEN). */
  foreignAmount: string | null;
  exchangeRate: string | null;
  /** Soles que ingresaron a caja/banco. */
  cashAmount: string;
  /** Importe aplicado en la moneda del comprobante (si no es PEN). */
  appliedForeignAmount: string | null;
  /** Diferencia de cambio: + ganancia (776), − pérdida (676). */
  fxDifference: string;
  collectionDate: string;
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

export interface ListCustomersFilters {
  search?: string;
  activeOnly?: boolean;
}

export interface ListSalesInvoicesFilters {
  periodId?: string;
  customerId?: string;
  documentType?: string;
  status?: string;
  search?: string;
}

export interface ListSalesCreditNotesFilters {
  periodId?: string;
  customerId?: string;
  /** Notas que modifican esta factura/boleta. */
  invoiceId?: string;
  status?: string;
  search?: string;
}

export type ListSalesDebitNotesFilters = ListSalesCreditNotesFilters;

export interface ListSalesCollectionsFilters {
  periodId?: string;
  customerId?: string;
  invoiceId?: string;
  status?: string;
}

export interface CreateCustomerInput {
  /** Tipo de documento (tabla 2). Si falta se deduce: 11 dígitos → RUC, 8 → DNI. */
  identityDocType?: string | null;
  /** Número de documento de identidad (alias de `ruc`). */
  documentNumber?: string | null;
  /** @deprecated Usar documentNumber. */
  ruc?: string | null;
  businessName: string;
  tradeName?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface UpdateCustomerInput {
  businessName?: string;
  tradeName?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  isActive?: boolean;
}

export interface CreateSalesInvoiceInput {
  /** Opcional solo en boletas menores a S/ 700: se usa “Clientes varios”. */
  customerId?: string | null;
  periodId: string;
  /** FACTURA, BOLETA, TICKET u OTRO (o el código de la tabla 10: 01, 03, 12, 00). */
  documentType: string;
  /** Si se omiten, se asignan de la serie configurada (correlativo automático). */
  series?: string | null;
  number?: string | null;
  issueDate: string;
  dueDate?: string | null;
  taxAffectation: string;
  currencyCode?: string;
  exchangeRate?: number | string | null;
  foreignTaxableBase?: number | string | null;
  incomeAccountId: string;
  taxableBase: number | string;
  igvAmount?: number | string;
  notes?: string | null;
}

export interface CreateSalesCreditNoteInput {
  /** Se toma del comprobante; si se envía debe coincidir. */
  customerId?: string | null;
  /** Comprobante que modifica (obligatorio: una nota modifica un solo comprobante). */
  invoiceId: string;
  periodId: string;
  /** Si se omiten, se asignan de la serie configurada (F… o B… según el comprobante). */
  series?: string | null;
  number?: string | null;
  issueDate: string;
  /** Base en la moneda del comprobante modificado. */
  taxableBase: number | string;
  igvAmount?: number | string;
  reason?: string | null;
}

export interface CreateSalesDebitNoteInput {
  /** Se toma del comprobante; si se envía debe coincidir. */
  customerId?: string | null;
  /** Comprobante que modifica (obligatorio: una nota modifica un solo comprobante). */
  invoiceId: string;
  periodId: string;
  /** Si se omiten, se asignan de la serie configurada (F… o B… según el comprobante). */
  series?: string | null;
  number?: string | null;
  issueDate: string;
  /** Base en la moneda del comprobante modificado. */
  taxableBase: number | string;
  igvAmount?: number | string;
  reason?: string | null;
}

export interface CreateSalesCollectionInput {
  invoiceId: string;
  periodId: string;
  amount: number | string;
  collectionDate: string;
  description: string;
  sourceType: 'CASH' | 'BANK';
  cashBoxId?: string | null;
  bankAccountId?: string | null;
  /** TC manual del día (si falta: el publicado, compra). */
  exchangeRate?: number | string | null;
}

export interface CancelSalesDocumentInput {
  reason?: string | null;
  reversalDate?: string | null;
}

export interface ContabilidadSalesRepository {
  listCustomers(
    applicationId: string,
    filters: ListCustomersFilters,
  ): Promise<ContabilidadCustomerDto[]>;
  findCustomerById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadCustomerDto | null>;
  createCustomer(
    applicationId: string,
    input: CreateCustomerInput,
  ): Promise<ContabilidadCustomerDto>;
  updateCustomer(
    applicationId: string,
    id: string,
    input: UpdateCustomerInput,
  ): Promise<ContabilidadCustomerDto>;

  listInvoices(
    applicationId: string,
    filters: ListSalesInvoicesFilters,
  ): Promise<ContabilidadSalesInvoiceDto[]>;
  findInvoiceById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadSalesInvoiceDto | null>;
  createInvoiceWithJournal(
    applicationId: string,
    input: CreateSalesInvoiceInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesInvoiceDto>;
  cancelInvoice(
    applicationId: string,
    id: string,
    input?: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesInvoiceDto>;

  listCreditNotes(
    applicationId: string,
    filters: ListSalesCreditNotesFilters,
  ): Promise<ContabilidadSalesCreditNoteDto[]>;
  createCreditNoteWithJournal(
    applicationId: string,
    input: CreateSalesCreditNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesCreditNoteDto>;
  cancelCreditNote(
    applicationId: string,
    id: string,
    input: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesCreditNoteDto>;

  listDebitNotes(
    applicationId: string,
    filters: ListSalesDebitNotesFilters,
  ): Promise<ContabilidadSalesDebitNoteDto[]>;
  createDebitNoteWithJournal(
    applicationId: string,
    input: CreateSalesDebitNoteInput,
    taxRate: DocumentTaxRate,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesDebitNoteDto>;
  cancelDebitNote(
    applicationId: string,
    id: string,
    input: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesDebitNoteDto>;

  listCollections(
    applicationId: string,
    filters: ListSalesCollectionsFilters,
  ): Promise<ContabilidadSalesCollectionDto[]>;
  createCollectionWithTreasury(
    applicationId: string,
    input: CreateSalesCollectionInput,
    receivableAccountId: string,
    createdBy?: string | null,
  ): Promise<ContabilidadSalesCollectionDto>;
  /** Anula el cobro: revierte el asiento, anula el movimiento y restituye el saldo. */
  cancelCollection(
    applicationId: string,
    id: string,
    input: CancelSalesDocumentInput,
    cancelledBy?: string | null,
  ): Promise<ContabilidadSalesCollectionDto>;
}
