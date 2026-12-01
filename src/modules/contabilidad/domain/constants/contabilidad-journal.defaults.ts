export const CONTABILIDAD_JOURNAL_STATUS = {
  DRAFT: 'DRAFT',
  POSTED: 'POSTED',
  REVERSED: 'REVERSED',
} as const;

export type ContabilidadJournalStatus =
  (typeof CONTABILIDAD_JOURNAL_STATUS)[keyof typeof CONTABILIDAD_JOURNAL_STATUS];

export const CONTABILIDAD_JOURNAL_STATUS_LABELS: Record<
  ContabilidadJournalStatus,
  string
> = {
  DRAFT: 'Borrador',
  POSTED: 'Publicado',
  REVERSED: 'Reversado',
};

/**
 * Estados que cuentan en saldos y reportes: el original reversado y su espejo
 * se anulan entre sí, por eso ambos deben sumarse (nunca solo POSTED).
 */
export const CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES: readonly string[] = [
  CONTABILIDAD_JOURNAL_STATUS.POSTED,
  CONTABILIDAD_JOURNAL_STATUS.REVERSED,
];

/** Clase de asiento. */
export const CONTABILIDAD_JOURNAL_ENTRY_KIND = {
  NORMAL: 'NORMAL',
  APERTURA: 'APERTURA',
  AJUSTE: 'AJUSTE',
  DESTINO: 'DESTINO',
  CIERRE: 'CIERRE',
  DIFERENCIA_CAMBIO: 'DIFERENCIA_CAMBIO',
  REVERSION: 'REVERSION',
} as const;

export type ContabilidadJournalEntryKind =
  (typeof CONTABILIDAD_JOURNAL_ENTRY_KIND)[keyof typeof CONTABILIDAD_JOURNAL_ENTRY_KIND];

export const CONTABILIDAD_JOURNAL_ENTRY_KIND_LABELS: Record<
  ContabilidadJournalEntryKind,
  string
> = {
  NORMAL: 'Normal',
  APERTURA: 'Apertura',
  AJUSTE: 'Ajuste',
  DESTINO: 'Destino',
  CIERRE: 'Cierre',
  DIFERENCIA_CAMBIO: 'Diferencia de cambio',
  REVERSION: 'Reversión',
};

/** Clases que el usuario puede elegir al crear un asiento manual. */
export const CONTABILIDAD_MANUAL_ENTRY_KINDS: readonly ContabilidadJournalEntryKind[] =
  [
    CONTABILIDAD_JOURNAL_ENTRY_KIND.NORMAL,
    CONTABILIDAD_JOURNAL_ENTRY_KIND.AJUSTE,
  ];

/** Clases que solo genera el cierre y que se deshacen reabriendo el periodo. */
export const CONTABILIDAD_CLOSING_ENTRY_KINDS: readonly ContabilidadJournalEntryKind[] =
  [
    CONTABILIDAD_JOURNAL_ENTRY_KIND.APERTURA,
    CONTABILIDAD_JOURNAL_ENTRY_KIND.DESTINO,
    CONTABILIDAD_JOURNAL_ENTRY_KIND.CIERRE,
  ];

/** Origen del asiento cuando lo genera un documento. */
export const CONTABILIDAD_JOURNAL_SOURCE_TYPE = {
  SALES_INVOICE: 'SALES_INVOICE',
  SALES_CREDIT_NOTE: 'SALES_CREDIT_NOTE',
  SALES_DEBIT_NOTE: 'SALES_DEBIT_NOTE',
  SALES_COLLECTION: 'SALES_COLLECTION',
  PURCHASE_INVOICE: 'PURCHASE_INVOICE',
  PURCHASE_CREDIT_NOTE: 'PURCHASE_CREDIT_NOTE',
  PURCHASE_DEBIT_NOTE: 'PURCHASE_DEBIT_NOTE',
  PURCHASE_PAYMENT: 'PURCHASE_PAYMENT',
  TREASURY_MOVEMENT: 'TREASURY_MOVEMENT',
  DETRACCION: 'DETRACCION',
  RETENTION: 'RETENTION',
  PERCEPTION: 'PERCEPTION',
  INVENTORY_MOVEMENT: 'INVENTORY_MOVEMENT',
  PERIOD_CLOSING: 'PERIOD_CLOSING',
  FX_REVALUATION: 'FX_REVALUATION',
} as const;

export const CONTABILIDAD_JOURNAL_SOURCE_TYPE_LABELS: Record<string, string> = {
  SALES_INVOICE: 'Comprobante de venta',
  SALES_CREDIT_NOTE: 'Nota de crédito de venta',
  SALES_DEBIT_NOTE: 'Nota de débito de venta',
  SALES_COLLECTION: 'Cobranza',
  PURCHASE_INVOICE: 'Comprobante de compra',
  PURCHASE_CREDIT_NOTE: 'Nota de crédito de compra',
  PURCHASE_DEBIT_NOTE: 'Nota de débito de compra',
  PURCHASE_PAYMENT: 'Pago a proveedor',
  TREASURY_MOVEMENT: 'Movimiento de tesorería',
  DETRACCION: 'Detracción',
  RETENTION: 'Retención',
  PERCEPTION: 'Percepción',
  INVENTORY_MOVEMENT: 'Movimiento de inventario',
  PERIOD_CLOSING: 'Cierre de periodo',
  FX_REVALUATION: 'Diferencia de cambio',
};
