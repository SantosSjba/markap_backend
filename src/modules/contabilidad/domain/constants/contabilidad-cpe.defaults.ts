export const CONTABILIDAD_CPE_PROVIDER = {
  MOCK: 'MOCK',
  NUBEFACT: 'NUBEFACT',
  BIZLINKS: 'BIZLINKS',
  SUNAT: 'SUNAT',
} as const;

/**
 * Estado electrónico del comprobante. SIMULATED = respuesta del proveedor de
 * pruebas: nunca equivale a "aceptado por SUNAT".
 */
export const CONTABILIDAD_CPE_ELECTRONIC_STATUS = {
  NONE: 'NONE',
  DRAFT: 'DRAFT',
  SENT: 'SENT',
  SIMULATED: 'SIMULATED',
  ACCEPTED: 'ACCEPTED',
  OBSERVED: 'OBSERVED',
  REJECTED: 'REJECTED',
  VOIDED: 'VOIDED',
} as const;

export const CONTABILIDAD_CPE_SOURCE_TYPE = {
  SALES_INVOICE: 'SALES_INVOICE',
  SALES_CREDIT_NOTE: 'SALES_CREDIT_NOTE',
  SALES_DEBIT_NOTE: 'SALES_DEBIT_NOTE',
  DAILY_SUMMARY: 'DAILY_SUMMARY',
  VOIDED_DOCUMENTS: 'VOIDED_DOCUMENTS',
} as const;

export const CONTABILIDAD_CPE_DOCUMENT_KIND = {
  FACTURA: 'FACTURA',
  BOLETA: 'BOLETA',
  NOTA_CREDITO: 'NOTA_CREDITO',
  NOTA_DEBITO: 'NOTA_DEBITO',
  RESUMEN_DIARIO: 'RESUMEN_DIARIO',
  COMUNICACION_BAJA: 'COMUNICACION_BAJA',
} as const;

/** Catálogo 01 SUNAT: tipo de documento. */
export const CONTABILIDAD_CPE_DOCUMENT_TYPE_CODE = {
  FACTURA: '01',
  BOLETA: '03',
  NOTA_CREDITO: '07',
  NOTA_DEBITO: '08',
} as const;

export const CONTABILIDAD_CPE_PROVIDER_LABELS: Record<string, string> = {
  MOCK: 'Simulador de pruebas (sin envío a SUNAT)',
  NUBEFACT: 'Nubefact',
  BIZLINKS: 'Bizlinks',
  SUNAT: 'SUNAT directo',
};

export const CONTABILIDAD_CPE_STATUS_LABELS: Record<string, string> = {
  NONE: 'Sin emitir',
  DRAFT: 'Borrador',
  SENT: 'Enviado (pendiente de respuesta)',
  SIMULATED: 'Simulado (sin validez ante SUNAT)',
  ACCEPTED: 'Aceptado por SUNAT',
  OBSERVED: 'Aceptado con observaciones',
  REJECTED: 'Rechazado',
  VOIDED: 'Dado de baja',
  REGISTERED: 'Registrado local',
};

export const CONTABILIDAD_CPE_MOCK_RESPONSE_CODE = '0';
export const CONTABILIDAD_CPE_MOCK_RESPONSE_MESSAGE =
  'Simulado: el comprobante NO fue enviado a SUNAT (proveedor de pruebas MARKAP).';

/** Catálogo 51: tipo de operación (ProfileID / listID del tipo de documento). */
export const CONTABILIDAD_CPE_OPERATION_TYPE = {
  VENTA_INTERNA: '0101',
  EXPORTACION_BIENES: '0200',
  OPERACION_SUJETA_DETRACCION: '1001',
} as const;

/** Catálogo 07: tipo de afectación del IGV por línea. */
export const CONTABILIDAD_CPE_AFFECTATION_CODE: Record<string, string> = {
  TAXABLE: '10',
  EXEMPT: '20',
  NON_TAXABLE: '30',
  EXPORT: '40',
};

/** Catálogo 05: tributo de la línea según la afectación. */
export const CONTABILIDAD_CPE_TAX_SCHEME: Record<
  string,
  { id: string; name: string; typeCode: string }
> = {
  TAXABLE: { id: '1000', name: 'IGV', typeCode: 'VAT' },
  EXEMPT: { id: '9997', name: 'EXO', typeCode: 'VAT' },
  NON_TAXABLE: { id: '9998', name: 'INA', typeCode: 'FRE' },
  EXPORT: { id: '9995', name: 'EXP', typeCode: 'FRE' },
};

/** Catálogo 09 (NC) y 10 (ND): motivos más usados. */
export const CONTABILIDAD_CPE_CREDIT_NOTE_REASON = {
  ANULACION_OPERACION: '01',
  DESCUENTO_GLOBAL: '04',
  DEVOLUCION_TOTAL: '06',
  DISMINUCION_VALOR: '09',
  AJUSTE_MONTOS_FECHAS_PAGO: '13',
} as const;

export const CONTABILIDAD_CPE_DEBIT_NOTE_REASON = {
  INTERESES_MORA: '01',
  AUMENTO_VALOR: '02',
  PENALIDADES: '03',
} as const;

/**
 * Desde el 01/01/2027 cada nota de crédito/débito modifica un solo comprobante
 * (RS 048-2026/SUNAT y RS 143-2026/SUNAT).
 */
export const CONTABILIDAD_CPE_SINGLE_REFERENCE_FROM = '2027-01-01';

/** Plazos de envío (días calendario contados desde el día siguiente a la emisión). */
export const CONTABILIDAD_CPE_DEADLINE_DAYS = {
  FACTURA: 3,
  NOTA: 3,
  BOLETA: 7,
  RESUMEN_DIARIO: 7,
  COMUNICACION_BAJA: 7,
} as const;

/** Código de leyenda (catálogo 52). */
export const CONTABILIDAD_CPE_LEGEND_CODE = {
  MONTO_EN_LETRAS: '1000',
  DETRACCION: '2006',
} as const;

/** Cuenta del Banco de la Nación para detracciones: se informa en el CPE (PaymentMeans). */
export const CONTABILIDAD_CPE_DETRACTION_PAYMENT_MEANS_CODE = '001';
