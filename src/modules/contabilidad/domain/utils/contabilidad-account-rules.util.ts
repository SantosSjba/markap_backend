import {
  CONTABILIDAD_ACCOUNT_TYPES,
  pcgeLevelForCode,
  type ContabilidadAccountType,
} from '../constants/contabilidad-pcge.defaults';

/** Longitud máxima de un código de cuenta (PCGE + divisionarias propias). */
export const CONTABILIDAD_ACCOUNT_CODE_MAX_LENGTH = 8;

const VALID_TYPES = new Set<string>(Object.values(CONTABILIDAD_ACCOUNT_TYPES));

export function isValidAccountType(
  value: string | undefined | null,
): value is ContabilidadAccountType {
  return !!value && VALID_TYPES.has(value);
}

/** Nivel de la cuenta derivado del código (2 dígitos = 1). */
export function accountLevelFromCode(code: string): number {
  return pcgeLevelForCode(code);
}

/**
 * Valida el código de una subcuenta: solo dígitos, empieza con el código del
 * padre y agrega exactamente un dígito. Devuelve el mensaje de error o null.
 */
export function validateChildAccountCode(
  code: string,
  parentCode: string,
): string | null {
  const c = code.trim();
  if (!/^\d+$/.test(c)) return 'El código solo puede contener dígitos.';
  if (c.length > CONTABILIDAD_ACCOUNT_CODE_MAX_LENGTH) {
    return `El código admite como máximo ${CONTABILIDAD_ACCOUNT_CODE_MAX_LENGTH} dígitos.`;
  }
  if (!c.startsWith(parentCode) || c.length !== parentCode.length + 1) {
    return `El código debe ser el de la cuenta padre (${parentCode}) más un dígito.`;
  }
  return null;
}

export interface AccountEditSnapshot {
  code: string;
  accountType: string;
  isMovement: boolean;
  hasMovements: boolean;
}

export interface AccountEditChanges {
  code?: string;
  accountType?: string;
  isMovement?: boolean;
}

/**
 * Una cuenta con líneas contabilizadas no puede cambiar código, tipo ni
 * condición de movimiento: cambiaría el significado de asientos ya registrados.
 */
export function accountEditViolation(
  existing: AccountEditSnapshot,
  changes: AccountEditChanges,
): string | null {
  if (!existing.hasMovements) return null;
  if (changes.code !== undefined && changes.code.trim() !== existing.code) {
    return 'No puede cambiar el código de una cuenta con movimientos.';
  }
  if (
    changes.accountType !== undefined &&
    changes.accountType !== existing.accountType
  ) {
    return 'No puede cambiar el tipo de una cuenta con movimientos.';
  }
  if (
    changes.isMovement !== undefined &&
    changes.isMovement !== existing.isMovement
  ) {
    return 'No puede cambiar la condición de cuenta de movimiento de una cuenta con movimientos.';
  }
  return null;
}

/**
 * El tipo de una subcuenta se hereda del padre. Si se envía uno distinto se
 * rechaza; si no se envía, se usa el del padre.
 */
export function resolveChildAccountType(
  parentType: string,
  requested?: string | null,
): { accountType: string } | { error: string } {
  if (requested && requested !== parentType) {
    return {
      error:
        'El tipo de cuenta se hereda de la cuenta padre y no puede ser distinto.',
    };
  }
  return { accountType: parentType };
}
