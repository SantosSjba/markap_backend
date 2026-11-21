/** Tipos de proyecto de Arquitectura, con su etiqueta y la abreviatura fija que va en el código. */
export const ARQUITECTURA_PROJECT_TYPES = [
  { code: 'RESIDENTIAL', label: 'Residencial', codeAbbrev: 'RESIDENCIAL' },
  { code: 'COMMERCIAL', label: 'Comercial', codeAbbrev: 'COMERCIAL' },
  {
    code: 'INSTITUTIONAL',
    label: 'Institucional',
    codeAbbrev: 'INSTITUCIONAL',
  },
  { code: 'MIXED_USE', label: 'Uso mixto', codeAbbrev: 'MIXTO' },
  { code: 'URBAN', label: 'Urbano', codeAbbrev: 'URBANO' },
] as const;

export type ArquitecturaProjectTypeCode =
  (typeof ARQUITECTURA_PROJECT_TYPES)[number]['code'];

export const ARQUITECTURA_PROJECT_TYPE_CODES = ARQUITECTURA_PROJECT_TYPES.map(
  (t) => t.code,
) as ['RESIDENTIAL', 'COMMERCIAL', 'INSTITUTIONAL', 'MIXED_USE', 'URBAN'];
