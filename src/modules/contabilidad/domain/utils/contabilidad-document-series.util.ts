import { CONTABILIDAD_DOCUMENT_SERIES_KEYS } from '../constants/contabilidad-config.defaults';
import {
  CONTABILIDAD_DOCUMENT_TYPE,
  CONTABILIDAD_DOCUMENT_TYPE_LABELS,
  CONTABILIDAD_SUNAT_DOCUMENT_CODE,
} from '../constants/contabilidad-documents.defaults';

const ELECTRONIC_INVOICE_SERIES = /^F[A-Z0-9]{3}$/;
const ELECTRONIC_RECEIPT_SERIES = /^B[A-Z0-9]{3}$/;
/** Series de comprobantes físicos o de contingencia (4 dígitos). */
const PHYSICAL_SERIES = /^\d{4}$/;
/** SEE – SOL: E001 (facturas y recibos por honorarios emitidos en el portal SUNAT). */
const SOL_PORTAL_SERIES = /^E\d{3}$/;
/** Boletas emitidas desde SEE – SOL. */
const SOL_PORTAL_RECEIPT_SERIES = /^EB\d{2}$/;

/** Código de la tabla 10 para un tipo de comprobante guardado por nombre. */
export function sunatDocumentCode(documentType: string): string {
  return CONTABILIDAD_SUNAT_DOCUMENT_CODE[documentType] ?? '00';
}

/** Acepta el nombre (FACTURA) o el código de la tabla 10 (01) y devuelve el nombre. */
export function normalizeDocumentType(
  value: string | null | undefined,
): string {
  const raw = (value ?? '').trim().toUpperCase();
  if (raw in CONTABILIDAD_SUNAT_DOCUMENT_CODE) return raw;
  const byCode = Object.entries(CONTABILIDAD_SUNAT_DOCUMENT_CODE).find(
    ([, code]) => code === raw.padStart(2, '0'),
  );
  return byCode ? byCode[0] : raw;
}

function label(documentType: string): string {
  return (
    CONTABILIDAD_DOCUMENT_TYPE_LABELS[documentType] ?? documentType
  ).toLowerCase();
}

/**
 * Valida la serie según el tipo de comprobante (tabla 10). En notas de crédito y
 * débito la serie depende del comprobante que modifican (F… para facturas, B…
 * para boletas). Ventas: solo series electrónicas propias o de contingencia
 * (4 dígitos). Compras: además E001 / EB01 (SEE – SOL).
 */
export function seriesFormatViolation(input: {
  context: 'SALES' | 'PURCHASE';
  documentType: string;
  series: string;
  referencedDocumentType?: string | null;
}): string | null {
  const series = input.series.trim().toUpperCase();
  if (!series) return 'La serie es obligatoria.';
  const isNote =
    input.documentType === CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO ||
    input.documentType === CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO;
  const target = isNote
    ? (input.referencedDocumentType ?? CONTABILIDAD_DOCUMENT_TYPE.FACTURA)
    : input.documentType;
  const purchase = input.context === 'PURCHASE';
  const what = isNote
    ? `La ${label(input.documentType)} de una ${label(target)}`
    : `La ${label(target)}`;

  switch (target) {
    case CONTABILIDAD_DOCUMENT_TYPE.FACTURA:
      if (
        ELECTRONIC_INVOICE_SERIES.test(series) ||
        PHYSICAL_SERIES.test(series) ||
        (purchase && SOL_PORTAL_SERIES.test(series))
      )
        return null;
      return `${what} debe usar una serie F seguida de 3 caracteres (p. ej. F001)${purchase ? ', E001' : ''} o una serie física de 4 dígitos.`;
    case CONTABILIDAD_DOCUMENT_TYPE.BOLETA:
      if (
        ELECTRONIC_RECEIPT_SERIES.test(series) ||
        PHYSICAL_SERIES.test(series) ||
        (purchase && SOL_PORTAL_RECEIPT_SERIES.test(series))
      )
        return null;
      return `${what} debe usar una serie B seguida de 3 caracteres (p. ej. B001)${purchase ? ', EB01' : ''} o una serie física de 4 dígitos.`;
    case CONTABILIDAD_DOCUMENT_TYPE.RECIBO_HONORARIOS:
      if (SOL_PORTAL_SERIES.test(series) || PHYSICAL_SERIES.test(series))
        return null;
      return `${what} debe usar la serie E001 (electrónico) o una serie física de 4 dígitos.`;
    default:
      return /^[A-Z0-9-]{1,20}$/.test(series)
        ? null
        : 'La serie debe tener hasta 20 caracteres alfanuméricos.';
  }
}

/** Número del comprobante: solo dígitos, hasta 8 (correlativo SUNAT). */
export function documentNumberViolation(
  documentType: string,
  number: string,
): string | null {
  const value = number.trim();
  if (!value) return 'El número es obligatorio.';
  const strict = [
    CONTABILIDAD_DOCUMENT_TYPE.FACTURA,
    CONTABILIDAD_DOCUMENT_TYPE.BOLETA,
    CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO,
    CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO,
    CONTABILIDAD_DOCUMENT_TYPE.RECIBO_HONORARIOS,
  ] as string[];
  if (strict.includes(documentType)) {
    return /^\d{1,8}$/.test(value) && Number(value) > 0
      ? null
      : 'El número debe tener de 1 a 8 dígitos y ser mayor que cero.';
  }
  return /^[A-Za-z0-9-]{1,20}$/.test(value)
    ? null
    : 'El número debe tener hasta 20 caracteres alfanuméricos.';
}

/** Formatea el correlativo con ceros a la izquierda (padLength 0 = sin relleno). */
export function formatCorrelative(value: number, padLength: number): string {
  const text = String(Math.trunc(value));
  return padLength > 0 ? text.padStart(Math.min(padLength, 8), '0') : text;
}

/**
 * Siguiente correlativo libre de una serie: last + 1, saltando los números ya
 * usados (p. ej. registrados a mano antes de activar la numeración automática).
 * `isTaken` recibe el número formateado y el número sin ceros.
 */
export async function allocateCorrelative(
  lastNumber: number,
  padLength: number,
  isTaken: (formatted: string, plain: string) => Promise<boolean>,
): Promise<{ value: number; formatted: string }> {
  let next = Math.max(0, Math.trunc(lastNumber)) + 1;
  for (;;) {
    if (next > 99_999_999)
      throw new Error('La serie alcanzó el correlativo máximo (99999999).');
    const formatted = formatCorrelative(next, padLength);
    if (!(await isTaken(formatted, String(next))))
      return { value: next, formatted };
    next++;
  }
}

/** Clave de la serie configurada (contabilidad_document_series) para ventas. */
export function salesSeriesKeyFor(
  documentType: string,
  referencedDocumentType?: string | null,
): string | null {
  const onReceipt =
    referencedDocumentType === CONTABILIDAD_DOCUMENT_TYPE.BOLETA;
  switch (documentType) {
    case CONTABILIDAD_DOCUMENT_TYPE.FACTURA:
      return CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_INVOICE;
    case CONTABILIDAD_DOCUMENT_TYPE.BOLETA:
      return CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT;
    case CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO:
      return onReceipt
        ? CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT_CREDIT_NOTE
        : CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_CREDIT_NOTE;
    case CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO:
      return onReceipt
        ? CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT_DEBIT_NOTE
        : CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_DEBIT_NOTE;
    default:
      return null;
  }
}

/** Tipo de comprobante que corresponde a cada clave de serie (validación de la configuración). */
export function seriesKeyFormatViolation(
  seriesKey: string,
  series: string,
): string | null {
  const map: Record<string, [string, string | null]> = {
    [CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_INVOICE]: [
      CONTABILIDAD_DOCUMENT_TYPE.FACTURA,
      null,
    ],
    [CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT]: [
      CONTABILIDAD_DOCUMENT_TYPE.BOLETA,
      null,
    ],
    [CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_CREDIT_NOTE]: [
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO,
      CONTABILIDAD_DOCUMENT_TYPE.FACTURA,
    ],
    [CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_DEBIT_NOTE]: [
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO,
      CONTABILIDAD_DOCUMENT_TYPE.FACTURA,
    ],
    [CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT_CREDIT_NOTE]: [
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_CREDITO,
      CONTABILIDAD_DOCUMENT_TYPE.BOLETA,
    ],
    [CONTABILIDAD_DOCUMENT_SERIES_KEYS.SALES_RECEIPT_DEBIT_NOTE]: [
      CONTABILIDAD_DOCUMENT_TYPE.NOTA_DEBITO,
      CONTABILIDAD_DOCUMENT_TYPE.BOLETA,
    ],
  };
  const entry = map[seriesKey];
  if (!entry) return null;
  return seriesFormatViolation({
    context: 'SALES',
    documentType: entry[0],
    series,
    referencedDocumentType: entry[1],
  });
}
