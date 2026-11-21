import { withUniqueSuffix } from '../../../rentals/domain/utils/rental-code.util';
import { ARQUITECTURA_PROJECT_TYPES } from '../constants/arquitectura-project-types.constants';

/** Operación con la que empiezan los códigos de Arquitectura (como `VENTA-…` y `ALQUILER-…`). */
export const ARQUITECTURA_PROJECT_CODE_OPERATION = 'PROYECTO';

const CODE_SEPARATOR = '-';

/** Etiquetas de los tipos de proyecto. */
export const ARQUITECTURA_PROJECT_TYPE_LABELS: Record<string, string> =
  Object.fromEntries(ARQUITECTURA_PROJECT_TYPES.map((t) => [t.code, t.label]));

/** Abreviatura fija de cada tipo para el código (`MIXED_USE` → `MIXTO`). */
const TYPE_CODE_ABBREVIATIONS: Record<string, string> = Object.fromEntries(
  ARQUITECTURA_PROJECT_TYPES.map((t) => [t.code, t.codeAbbrev]),
);

/**
 * Apellido del cliente a partir de su nombre completo (no hay campo de apellido).
 * Personas («Nombres ApellidoPaterno ApellidoMaterno»): apellido paterno.
 * Empresas (RUC 20…): primera palabra de la razón social.
 */
export function suggestClientSurname(
  fullName: string,
  documentNumber?: string | null,
): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const isCompany = /^20\d{9}$/.test(documentNumber ?? '');
  if (isCompany || words.length === 1) return words[0];
  return words.length >= 3 ? words[words.length - 2] : words[1];
}

export interface ArquitecturaProjectCodeParts {
  year: number;
  /** Código del tipo de proyecto; en el código va su abreviatura (`MIXED_USE` → `MIXTO`) */
  typeCode?: string | null;
  district?: string | null;
  clientSurname?: string | null;
}

/** Mayúsculas, espacios simples y sin el separador dentro de cada parte */
function normalizePart(value: string | null | undefined): string {
  return (value ?? '')
    .split(CODE_SEPARATOR)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleUpperCase('es-PE');
}

/**
 * Código descriptivo del proyecto: operación + año + tipo + distrito + apellido del cliente
 * (`PROYECTO-2026-MIXTO-CAYMA-TORRES`). Partes vacías se omiten; si el código ya existe se
 * agrega sufijo (`…-2`). Los proyectos anteriores conservan su código `ARQ-PRY-0001` (en `legacyCode`).
 */
export function buildArquitecturaProjectCode(
  parts: ArquitecturaProjectCodeParts,
  usedCodes: readonly string[],
): string {
  const base = [
    ARQUITECTURA_PROJECT_CODE_OPERATION,
    String(parts.year),
    parts.typeCode ? (TYPE_CODE_ABBREVIATIONS[parts.typeCode] ?? '') : '',
    normalizePart(parts.district),
    normalizePart(parts.clientSurname),
  ]
    .filter(Boolean)
    .join(CODE_SEPARATOR);
  return withUniqueSuffix(base, usedCodes);
}
