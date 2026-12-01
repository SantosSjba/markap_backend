import {
  CONTABILIDAD_BOLETA_IDENTIFICATION_THRESHOLD_PEN,
  CONTABILIDAD_DOCUMENT_TYPE,
  CONTABILIDAD_IDENTITY_DOC_TYPE,
  CONTABILIDAD_IDENTITY_DOC_TYPE_VALUES,
  type ContabilidadIdentityDocType,
} from '../constants/contabilidad-documents.defaults';

const RUC_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;
const RUC_PREFIXES = ['10', '15', '16', '17', '20'] as const;

/** Dígito verificador del RUC (módulo 11) para los 10 primeros dígitos. */
export function rucCheckDigit(firstTen: string): number {
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(firstTen[i]) * RUC_WEIGHTS[i];
  const digit = 11 - (sum % 11);
  if (digit === 10) return 0;
  if (digit === 11) return 1;
  return digit;
}

/** RUC válido: 11 dígitos, prefijo 10/15/16/17/20 y dígito verificador correcto. */
export function isValidRuc(value: string): boolean {
  const ruc = value.trim();
  if (!/^\d{11}$/.test(ruc)) return false;
  if (!RUC_PREFIXES.includes(ruc.slice(0, 2) as (typeof RUC_PREFIXES)[number]))
    return false;
  return rucCheckDigit(ruc.slice(0, 10)) === Number(ruc[10]);
}

export function isIdentityDocType(
  value: string | null | undefined,
): value is ContabilidadIdentityDocType {
  return CONTABILIDAD_IDENTITY_DOC_TYPE_VALUES.includes(
    (value ?? '') as ContabilidadIdentityDocType,
  );
}

/** Deduce el tipo (tabla 2) por la forma del número: 11 dígitos → RUC, 8 → DNI. */
export function inferIdentityDocType(
  documentNumber: string,
): ContabilidadIdentityDocType {
  const value = documentNumber.trim();
  if (/^\d{11}$/.test(value)) return CONTABILIDAD_IDENTITY_DOC_TYPE.RUC;
  if (/^\d{8}$/.test(value)) return CONTABILIDAD_IDENTITY_DOC_TYPE.DNI;
  return CONTABILIDAD_IDENTITY_DOC_TYPE.OTHER;
}

/**
 * Valida un documento de identidad según la tabla 2. Devuelve el mensaje de
 * error (en español) o null si es válido.
 */
export function identityDocumentViolation(
  docType: string,
  documentNumber: string,
): string | null {
  const value = documentNumber.trim();
  if (!isIdentityDocType(docType))
    return 'Tipo de documento de identidad no válido.';
  if (!value) return 'El número de documento es obligatorio.';
  switch (docType) {
    case CONTABILIDAD_IDENTITY_DOC_TYPE.RUC:
      if (!/^\d{11}$/.test(value)) return 'El RUC debe tener 11 dígitos.';
      if (!isValidRuc(value))
        return 'El RUC no es válido (dígito verificador incorrecto).';
      return null;
    case CONTABILIDAD_IDENTITY_DOC_TYPE.DNI:
      return /^\d{8}$/.test(value) ? null : 'El DNI debe tener 8 dígitos.';
    case CONTABILIDAD_IDENTITY_DOC_TYPE.CE:
      return /^[A-Za-z0-9]{8,12}$/.test(value)
        ? null
        : 'El carné de extranjería debe tener entre 8 y 12 caracteres alfanuméricos.';
    case CONTABILIDAD_IDENTITY_DOC_TYPE.PASSPORT:
      return /^[A-Za-z0-9]{5,12}$/.test(value)
        ? null
        : 'El pasaporte debe tener entre 5 y 12 caracteres alfanuméricos.';
    default:
      return /^[A-Za-z0-9-]{1,15}$/.test(value)
        ? null
        : 'El documento debe tener hasta 15 caracteres alfanuméricos.';
  }
}

/**
 * Reglas del adquirente según el comprobante de venta:
 * - Factura: el cliente debe tener RUC.
 * - Boleta: cualquier documento; desde S/ 700 debe identificarse (no “varios”).
 */
export function salesCustomerViolation(input: {
  documentType: string;
  customerDocType: string;
  totalPen: number;
}): string | null {
  if (input.documentType === CONTABILIDAD_DOCUMENT_TYPE.FACTURA) {
    return input.customerDocType === CONTABILIDAD_IDENTITY_DOC_TYPE.RUC
      ? null
      : 'La factura solo puede emitirse a un cliente con RUC. Para DNI u otros documentos emita una boleta.';
  }
  if (
    input.documentType === CONTABILIDAD_DOCUMENT_TYPE.BOLETA &&
    input.customerDocType === CONTABILIDAD_IDENTITY_DOC_TYPE.OTHER &&
    input.totalPen >= CONTABILIDAD_BOLETA_IDENTIFICATION_THRESHOLD_PEN
  ) {
    return `Las boletas desde S/ ${CONTABILIDAD_BOLETA_IDENTIFICATION_THRESHOLD_PEN.toFixed(2)} deben identificar al cliente con su DNI, RUC, carné de extranjería o pasaporte.`;
  }
  return null;
}
