import { CONTABILIDAD_ACCOUNTS } from './contabilidad-pcge-accounts';

export const CONTABILIDAD_PURCHASE_STATUS = {
  PENDING: 'PENDING',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_PURCHASE_CREDIT_NOTE_STATUS = {
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_PURCHASE_DEBIT_NOTE_STATUS = {
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_PURCHASE_TAX_AFFECTATION = {
  TAXABLE: 'TAXABLE',
  EXEMPT: 'EXEMPT',
  NON_TAXABLE: 'NON_TAXABLE',
} as const;

/** Comprobantes de compra (tabla 10: 01, 02 RH, 03, 12, 14, 00). */
export const CONTABILIDAD_PURCHASE_DOCUMENT_TYPE = {
  FACTURA: 'FACTURA',
  BOLETA: 'BOLETA',
  RECIBO_HONORARIOS: 'RECIBO_HONORARIOS',
  TICKET: 'TICKET',
  SERVICIOS_PUBLICOS: 'SERVICIOS_PUBLICOS',
  OTRO: 'OTRO',
} as const;

/** 421 Facturas por pagar. */
export const CONTABILIDAD_PAYABLE_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.PAYABLE;
/** 424 Honorarios por pagar (recibos por honorarios). */
export const CONTABILIDAD_FEES_PAYABLE_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.FEES_PAYABLE;
/** 40111 IGV – crédito fiscal (la parte IPM va a 40112). */
export const CONTABILIDAD_IGV_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.IGV;
export const CONTABILIDAD_IPM_CREDIT_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.IPM;
export const CONTABILIDAD_DEFAULT_EXPENSE_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.PURCHASES_GOODS;

export const CONTABILIDAD_PURCHASE_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  PARTIAL: 'Parcial',
  PAID: 'Pagada',
  CANCELLED: 'Anulada',
};

export const CONTABILIDAD_PURCHASE_TAX_AFFECTATION_LABELS: Record<
  string,
  string
> = {
  TAXABLE: 'Gravada',
  EXEMPT: 'Exonerada',
  NON_TAXABLE: 'Inafecta',
};

export const CONTABILIDAD_PURCHASE_DOCUMENT_TYPE_LABELS: Record<
  string,
  string
> = {
  FACTURA: 'Factura',
  BOLETA: 'Boleta de venta',
  RECIBO_HONORARIOS: 'Recibo por honorarios',
  TICKET: 'Ticket',
  SERVICIOS_PUBLICOS: 'Recibo de servicios públicos',
  NOTA_CREDITO: 'Nota de crédito',
  NOTA_DEBITO: 'Nota de débito',
  OTRO: 'Otro',
};
