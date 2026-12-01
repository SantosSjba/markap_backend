import { CONTABILIDAD_ACCOUNTS } from './contabilidad-pcge-accounts';

export const CONTABILIDAD_TREASURY_SOURCE_TYPE = {
  CASH: 'CASH',
  BANK: 'BANK',
} as const;

export const CONTABILIDAD_TREASURY_MOVEMENT_TYPE = {
  IN: 'IN',
  OUT: 'OUT',
  TRANSFER_OUT: 'TRANSFER_OUT',
  TRANSFER_IN: 'TRANSFER_IN',
} as const;

export const CONTABILIDAD_TREASURY_MOVEMENT_TYPE_LABELS: Record<
  string,
  string
> = {
  IN: 'Ingreso',
  OUT: 'Egreso',
  TRANSFER_OUT: 'Transferencia (salida)',
  TRANSFER_IN: 'Transferencia (ingreso)',
};

/** Origen del movimiento: solo los MANUAL se anulan desde tesorería. */
export const CONTABILIDAD_TREASURY_ORIGIN_TYPE = {
  MANUAL: 'MANUAL',
  TRANSFER: 'TRANSFER',
  SALES_COLLECTION: 'SALES_COLLECTION',
  PURCHASE_PAYMENT: 'PURCHASE_PAYMENT',
  DETRACCION: 'DETRACCION',
  PERCEPTION: 'PERCEPTION',
} as const;

export const CONTABILIDAD_TREASURY_ORIGIN_TYPE_LABELS: Record<string, string> =
  {
    MANUAL: 'Movimiento manual',
    TRANSFER: 'Transferencia',
    SALES_COLLECTION: 'Cobro de cliente',
    PURCHASE_PAYMENT: 'Pago a proveedor',
    DETRACCION: 'Depósito de detracción',
    PERCEPTION: 'Percepción',
  };

export const CONTABILIDAD_RECONCILIATION_STATUS = {
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
} as const;

export const CONTABILIDAD_RECONCILIATION_STATUS_LABELS: Record<string, string> =
  {
    OPEN: 'Abierta',
    CLOSED: 'Cerrada',
  };

export const CONTABILIDAD_TREASURY_DEFAULTS = {
  CASH_CODE: 'CAJA-01',
  CASH_NAME: 'Caja principal',
  CASH_ACCOUNT_CODE: CONTABILIDAD_ACCOUNTS.CASH,
  BANK_CODE: 'BCP-01',
  BANK_NAME: 'Banco BCP — Cuenta soles',
  BANK_INSTITUTION: 'BCP',
  BANK_ACCOUNT_NUMBER: '000-0000000-0-00',
  BANK_ACCOUNT_CODE: CONTABILIDAD_ACCOUNTS.BANK,
} as const;
