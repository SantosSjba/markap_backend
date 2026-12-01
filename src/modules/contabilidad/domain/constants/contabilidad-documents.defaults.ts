/**
 * Catálogos SUNAT de documentos usados por ventas y compras.
 * - Tabla 2: tipo de documento de identidad.
 * - Tabla 10: tipo de comprobante de pago o documento.
 */

/** Tabla 2 SUNAT: tipo de documento de identidad (código de un carácter). */
export const CONTABILIDAD_IDENTITY_DOC_TYPE = {
  /** Otros / sin documento (p. ej. “clientes varios” en boletas o no domiciliados). */
  OTHER: '0',
  DNI: '1',
  CE: '4',
  RUC: '6',
  PASSPORT: '7',
} as const;

export type ContabilidadIdentityDocType =
  (typeof CONTABILIDAD_IDENTITY_DOC_TYPE)[keyof typeof CONTABILIDAD_IDENTITY_DOC_TYPE];

export const CONTABILIDAD_IDENTITY_DOC_TYPE_VALUES = Object.values(
  CONTABILIDAD_IDENTITY_DOC_TYPE,
) as ContabilidadIdentityDocType[];

export const CONTABILIDAD_IDENTITY_DOC_TYPE_LABELS: Record<string, string> = {
  '0': 'Otros / sin documento',
  '1': 'DNI',
  '4': 'Carné de extranjería',
  '6': 'RUC',
  '7': 'Pasaporte',
};

/** Cliente genérico de boletas sin identificar (importe menor a S/ 700). */
export const CONTABILIDAD_GENERIC_CUSTOMER = {
  identityDocType: CONTABILIDAD_IDENTITY_DOC_TYPE.OTHER,
  documentNumber: '00000000',
  businessName: 'CLIENTES VARIOS',
} as const;

/**
 * Boletas: desde este importe total (S/) el adquirente debe identificarse con
 * su documento (RS 007-99/SUNAT, art. 8 del Reglamento de Comprobantes).
 */
export const CONTABILIDAD_BOLETA_IDENTIFICATION_THRESHOLD_PEN = 700;

/**
 * Tipos de comprobante (se guardan por nombre; el código de la tabla 10 se
 * obtiene con CONTABILIDAD_SUNAT_DOCUMENT_CODE).
 */
export const CONTABILIDAD_DOCUMENT_TYPE = {
  FACTURA: 'FACTURA',
  RECIBO_HONORARIOS: 'RECIBO_HONORARIOS',
  BOLETA: 'BOLETA',
  NOTA_CREDITO: 'NOTA_CREDITO',
  NOTA_DEBITO: 'NOTA_DEBITO',
  TICKET: 'TICKET',
  SERVICIOS_PUBLICOS: 'SERVICIOS_PUBLICOS',
  OTRO: 'OTRO',
} as const;

export type ContabilidadDocumentType =
  (typeof CONTABILIDAD_DOCUMENT_TYPE)[keyof typeof CONTABILIDAD_DOCUMENT_TYPE];

/** Tabla 10 SUNAT. */
export const CONTABILIDAD_SUNAT_DOCUMENT_CODE: Record<string, string> = {
  FACTURA: '01',
  RECIBO_HONORARIOS: '02',
  BOLETA: '03',
  NOTA_CREDITO: '07',
  NOTA_DEBITO: '08',
  TICKET: '12',
  SERVICIOS_PUBLICOS: '14',
  OTRO: '00',
};

export const CONTABILIDAD_DOCUMENT_TYPE_LABELS: Record<string, string> = {
  FACTURA: 'Factura',
  RECIBO_HONORARIOS: 'Recibo por honorarios',
  BOLETA: 'Boleta de venta',
  NOTA_CREDITO: 'Nota de crédito',
  NOTA_DEBITO: 'Nota de débito',
  TICKET: 'Ticket o cinta de máquina registradora',
  SERVICIOS_PUBLICOS: 'Recibo de servicios públicos',
  OTRO: 'Otro',
};

/** Comprobantes que se registran como venta (las notas van por su propio flujo). */
export const CONTABILIDAD_SALES_INVOICE_DOCUMENT_TYPES = [
  CONTABILIDAD_DOCUMENT_TYPE.FACTURA,
  CONTABILIDAD_DOCUMENT_TYPE.BOLETA,
  CONTABILIDAD_DOCUMENT_TYPE.TICKET,
  CONTABILIDAD_DOCUMENT_TYPE.OTRO,
] as const;

/** Comprobantes que se registran como compra (las notas van por su propio flujo). */
export const CONTABILIDAD_PURCHASE_INVOICE_DOCUMENT_TYPES = [
  CONTABILIDAD_DOCUMENT_TYPE.FACTURA,
  CONTABILIDAD_DOCUMENT_TYPE.RECIBO_HONORARIOS,
  CONTABILIDAD_DOCUMENT_TYPE.BOLETA,
  CONTABILIDAD_DOCUMENT_TYPE.TICKET,
  CONTABILIDAD_DOCUMENT_TYPE.SERVICIOS_PUBLICOS,
  CONTABILIDAD_DOCUMENT_TYPE.OTRO,
] as const;

/** Comprobantes de compra que no otorgan crédito fiscal (el IGV va al costo). */
export const CONTABILIDAD_NO_IGV_CREDIT_DOCUMENT_TYPES = [
  CONTABILIDAD_DOCUMENT_TYPE.BOLETA,
  CONTABILIDAD_DOCUMENT_TYPE.RECIBO_HONORARIOS,
  CONTABILIDAD_DOCUMENT_TYPE.TICKET,
  CONTABILIDAD_DOCUMENT_TYPE.OTRO,
] as const;

/**
 * Compras: el comprobante puede anotarse en el registro hasta 12 periodos
 * después del periodo de emisión (art. 2 Ley 29215 / RCE).
 */
export const CONTABILIDAD_PURCHASE_MAX_RECORDING_PERIODS = 12;

/** Estado de documentos anulables (notas, cobros, pagos, movimientos). */
export const CONTABILIDAD_DOCUMENT_STATUS = {
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_DOCUMENT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Vigente',
  CANCELLED: 'Anulado',
};
