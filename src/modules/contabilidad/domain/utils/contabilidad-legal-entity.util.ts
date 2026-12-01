import {
  isValidPeruvianRuc,
  normalizeRuc,
} from '../../../../shared/utils/ruc-validator';

export interface LegalEntityInput {
  code?: string;
  ruc?: string;
  legalName?: string;
  tradeName?: string | null;
  fiscalAddress?: string;
  district?: string;
  province?: string;
  department?: string;
  ubigeoCode?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export type NormalizedLegalEntityInput = LegalEntityInput;

const LEGAL_ENTITY_CODE = /^[A-Z0-9_-]{2,12}$/;

/**
 * Valida y normaliza los datos de una empresa (RUC) del módulo contable.
 * `mode = 'create'` exige RUC, razón social y código; en `update` todo es opcional.
 * Devuelve el texto del error (en español) o los datos normalizados.
 */
export function normalizeLegalEntityInput(
  input: LegalEntityInput,
  mode: 'create' | 'update',
): { error: string } | { value: NormalizedLegalEntityInput } {
  const out: NormalizedLegalEntityInput = {};
  const trimmed = (v: string | undefined) =>
    v === undefined ? undefined : v.trim();

  if (input.ruc !== undefined || mode === 'create') {
    const ruc = normalizeRuc(input.ruc ?? '');
    if (!ruc) return { error: 'El RUC es obligatorio.' };
    if (!isValidPeruvianRuc(ruc)) {
      return {
        error: 'RUC inválido. Verifique el número y el dígito verificador.',
      };
    }
    out.ruc = ruc;
  }

  if (input.code !== undefined || mode === 'create') {
    const code = (input.code ?? '').trim().toUpperCase();
    if (!LEGAL_ENTITY_CODE.test(code)) {
      return {
        error:
          'El código interno debe tener de 2 a 12 caracteres (letras, números, guion o guion bajo).',
      };
    }
    out.code = code;
  }

  if (input.legalName !== undefined || mode === 'create') {
    const legalName = (input.legalName ?? '').trim();
    if (!legalName) return { error: 'La razón social es obligatoria.' };
    out.legalName = legalName;
  }

  if (input.tradeName !== undefined) {
    out.tradeName = input.tradeName?.trim() ? input.tradeName.trim() : null;
  }

  if (input.ubigeoCode !== undefined) {
    const ubigeo = input.ubigeoCode.trim();
    if (ubigeo && !/^\d{6}$/.test(ubigeo)) {
      return { error: 'El ubigeo debe tener 6 dígitos.' };
    }
    out.ubigeoCode = ubigeo;
  }

  out.fiscalAddress = trimmed(input.fiscalAddress);
  out.district = trimmed(input.district);
  out.province = trimmed(input.province);
  out.department = trimmed(input.department);
  if (input.isDefault !== undefined) out.isDefault = input.isDefault;
  if (input.isActive !== undefined) out.isActive = input.isActive;

  if (out.isDefault === true && out.isActive === false) {
    return { error: 'La empresa principal no puede quedar inactiva.' };
  }

  for (const key of Object.keys(out) as (keyof NormalizedLegalEntityInput)[]) {
    if (out[key] === undefined) delete out[key];
  }
  if (mode === 'update' && Object.keys(out).length === 0) {
    return { error: 'Envíe al menos un campo a actualizar.' };
  }
  return { value: out };
}
