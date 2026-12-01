export const CONTABILIDAD_DOCUMENT_SERIES_KEYS = {
  SALES_INVOICE: 'SALES_INVOICE',
  SALES_RECEIPT: 'SALES_RECEIPT',
  SALES_CREDIT_NOTE: 'SALES_CREDIT_NOTE',
  SALES_DEBIT_NOTE: 'SALES_DEBIT_NOTE',
  /** Notas de crédito/débito que modifican boletas (serie B…). */
  SALES_RECEIPT_CREDIT_NOTE: 'SALES_RECEIPT_CREDIT_NOTE',
  SALES_RECEIPT_DEBIT_NOTE: 'SALES_RECEIPT_DEBIT_NOTE',
  PURCHASE_DEBIT_NOTE: 'PURCHASE_DEBIT_NOTE',
} as const;

/** Nombre visible de cada serie (por tipo de comprobante). */
export const CONTABILIDAD_DOCUMENT_SERIES_LABELS: Record<string, string> = {
  SALES_INVOICE: 'Factura de venta',
  SALES_RECEIPT: 'Boleta de venta',
  SALES_CREDIT_NOTE: 'Nota de crédito de factura',
  SALES_DEBIT_NOTE: 'Nota de débito de factura',
  SALES_RECEIPT_CREDIT_NOTE: 'Nota de crédito de boleta',
  SALES_RECEIPT_DEBIT_NOTE: 'Nota de débito de boleta',
  PURCHASE_DEBIT_NOTE: 'Nota de débito a proveedor',
};

export type ContabilidadDocumentSeriesKey =
  (typeof CONTABILIDAD_DOCUMENT_SERIES_KEYS)[keyof typeof CONTABILIDAD_DOCUMENT_SERIES_KEYS];

/**
 * Regímenes tributarios aplicables a empresas (personas jurídicas). El Nuevo RUS
 * solo aplica a personas naturales; los códigos heredados MYPE/NRUS se
 * reclasifican en la migración (MYPE → RMT, NRUS → RER).
 */
export const CONTABILIDAD_TAX_REGIMES = [
  { code: 'GENERAL', label: 'Régimen general' },
  { code: 'RMT', label: 'Régimen MYPE tributario' },
  { code: 'RER', label: 'Régimen especial de renta' },
] as const;

export const CONTABILIDAD_DEFAULT_COMPANY = {
  ruc: '20601234565',
  legalName: 'MARKAP DEMO S.A.C.',
  tradeName: 'MARKAP',
  fiscalAddress: 'Av. Ejemplo 123, Urb. Demo',
  district: 'Miraflores',
  province: 'Lima',
  department: 'Lima',
  ubigeoCode: '150122',
} as const;

export const CONTABILIDAD_DEFAULT_DOCUMENT_SERIES = [
  {
    seriesKey: CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_INVOICE,
    sunatSeries: 'F001',
  },
  {
    seriesKey: CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT,
    sunatSeries: 'B001',
  },
  {
    seriesKey: CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_CREDIT_NOTE,
    sunatSeries: 'FC01',
  },
  {
    seriesKey: CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_DEBIT_NOTE,
    sunatSeries: 'FD01',
  },
  {
    seriesKey: CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT_CREDIT_NOTE,
    sunatSeries: 'BC01',
  },
  {
    seriesKey: CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT_DEBIT_NOTE,
    sunatSeries: 'BD01',
  },
  {
    seriesKey: CONTABILIDAD_DOCUMENT_SERIES_KEYS.PURCHASE_DEBIT_NOTE,
    sunatSeries: 'FD02',
  },
] as const;
