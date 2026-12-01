import { CONTABILIDAD_ACCOUNTS } from './contabilidad-pcge-accounts';

export const CONTABILIDAD_SALES_STATUS = {
  PENDING: 'PENDING',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_SALES_CREDIT_NOTE_STATUS = {
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_SALES_DEBIT_NOTE_STATUS = {
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_SALES_TAX_AFFECTATION = {
  TAXABLE: 'TAXABLE',
  EXEMPT: 'EXEMPT',
  NON_TAXABLE: 'NON_TAXABLE',
} as const;

/** Comprobantes de venta (tabla 10: 01 factura, 03 boleta, 12 ticket, 00 otro). */
export const CONTABILIDAD_SALES_DOCUMENT_TYPE = {
  FACTURA: 'FACTURA',
  BOLETA: 'BOLETA',
  TICKET: 'TICKET',
  OTRO: 'OTRO',
} as const;

/** 1212 Facturas por cobrar emitidas en cartera. */
export const CONTABILIDAD_RECEIVABLE_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.RECEIVABLE;
/** 40111 IGV – cuenta propia (la parte IPM va a 40112). */
export const CONTABILIDAD_SALES_IGV_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.IGV;
export const CONTABILIDAD_SALES_IPM_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.IPM;
export const CONTABILIDAD_DEFAULT_INCOME_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.SALES_GOODS;

export const CONTABILIDAD_SALES_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  PARTIAL: 'Parcial',
  PAID: 'Cobrada',
  CANCELLED: 'Anulada',
};

export const CONTABILIDAD_SALES_TAX_AFFECTATION_LABELS: Record<string, string> =
  {
    TAXABLE: 'Gravada',
    EXEMPT: 'Exonerada',
    NON_TAXABLE: 'Inafecta',
  };

export const CONTABILIDAD_SALES_DOCUMENT_TYPE_LABELS: Record<string, string> = {
  FACTURA: 'Factura',
  BOLETA: 'Boleta de venta',
  TICKET: 'Ticket',
  NOTA_CREDITO: 'Nota de crédito',
  NOTA_DEBITO: 'Nota de débito',
  OTRO: 'Otro',
};
