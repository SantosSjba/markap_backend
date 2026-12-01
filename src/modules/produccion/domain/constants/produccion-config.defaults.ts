export const PRODUCCION_NUMBERING_SERIES_KEYS = {
  FURNITURE: 'FURNITURE',
  WORK_ORDER: 'WORK_ORDER',
  QUOTATION: 'QUOTATION',
  PURCHASE_ORDER: 'PURCHASE_ORDER',
  ORDER: 'ORDER',
  DELIVERY: 'DELIVERY',
} as const;

export type ProduccionNumberingSeriesKey =
  (typeof PRODUCCION_NUMBERING_SERIES_KEYS)[keyof typeof PRODUCCION_NUMBERING_SERIES_KEYS];

export const PRODUCCION_DEFAULT_PRODUCTION_STAGES = [
  { stageKey: 'planificacion', label: 'Planificación', sortOrder: 0 },
  { stageKey: 'corte', label: 'Corte', sortOrder: 1 },
  { stageKey: 'ensamble', label: 'Ensamble', sortOrder: 2 },
  { stageKey: 'acabados', label: 'Acabados', sortOrder: 3 },
] as const;

export const PRODUCCION_DEFAULT_STAGE_KEY_SET = new Set(
  PRODUCCION_DEFAULT_PRODUCTION_STAGES.map((s) => s.stageKey),
);

export const PRODUCCION_DEFAULT_FURNITURE_CATEGORIES = [
  { code: 'comedor', label: 'Comedor', sortOrder: 0 },
  { code: 'dormitorio', label: 'Dormitorio', sortOrder: 1 },
  { code: 'oficina', label: 'Oficina', sortOrder: 2 },
  { code: 'cocina', label: 'Cocina', sortOrder: 3 },
  { code: 'sala', label: 'Sala', sortOrder: 4 },
  { code: 'otro', label: 'Otro', sortOrder: 5 },
] as const;

export const PRODUCCION_DEFAULT_MATERIAL_CATEGORIES = [
  { code: 'tableros', label: 'Tableros', sortOrder: 0, appliesWaste: true },
  { code: 'herrajes', label: 'Herrajes', sortOrder: 1, appliesWaste: false },
  { code: 'adhesivos', label: 'Adhesivos', sortOrder: 2, appliesWaste: false },
  { code: 'acabados', label: 'Acabados', sortOrder: 3, appliesWaste: false },
  { code: 'otros', label: 'Otros', sortOrder: 4, appliesWaste: false },
] as const;

export const PRODUCCION_DEFAULT_DOCUMENT_TYPES = [
  { code: 'plano', label: 'Plano', sortOrder: 0 },
  { code: 'foto_avance', label: 'Foto de avance', sortOrder: 1 },
  { code: 'guia_firmada', label: 'Guía firmada', sortOrder: 2 },
  { code: 'ficha_tecnica', label: 'Ficha técnica', sortOrder: 3 },
  { code: 'otro', label: 'Otro', sortOrder: 4 },
] as const;

export const PRODUCCION_DEFAULT_PAYMENT_METHODS = [
  { code: 'efectivo', label: 'Efectivo', sortOrder: 0 },
  { code: 'transferencia', label: 'Transferencia', sortOrder: 1 },
  { code: 'yape_plin', label: 'Yape / Plin', sortOrder: 2 },
  { code: 'tarjeta', label: 'Tarjeta', sortOrder: 3 },
] as const;

export const PRODUCCION_CURRENCY_CODES = ['PEN', 'USD', 'EUR'] as const;

export const PRODUCCION_DEFAULT_UNITS = [
  { code: 'und', label: 'Unidad (und)', sortOrder: 0 },
  { code: 'plancha', label: 'Plancha', sortOrder: 1 },
  { code: 'm', label: 'Metro (m)', sortOrder: 2 },
  { code: 'm2', label: 'Metro cuadrado (m²)', sortOrder: 3 },
  { code: 'kg', label: 'Kilogramo (kg)', sortOrder: 4 },
  { code: 'lt', label: 'Litro (lt)', sortOrder: 5 },
] as const;

export const PRODUCCION_DEFAULT_NUMBERING = [
  {
    seriesKey: PRODUCCION_NUMBERING_SERIES_KEYS.FURNITURE,
    prefix: 'MUE',
    includeYear: false,
  },
  {
    seriesKey: PRODUCCION_NUMBERING_SERIES_KEYS.WORK_ORDER,
    prefix: 'OT',
    includeYear: true,
  },
  {
    seriesKey: PRODUCCION_NUMBERING_SERIES_KEYS.QUOTATION,
    prefix: 'COT',
    includeYear: true,
  },
  {
    seriesKey: PRODUCCION_NUMBERING_SERIES_KEYS.PURCHASE_ORDER,
    prefix: 'OC',
    includeYear: true,
  },
  {
    seriesKey: PRODUCCION_NUMBERING_SERIES_KEYS.ORDER,
    prefix: 'PED',
    includeYear: true,
  },
  {
    seriesKey: PRODUCCION_NUMBERING_SERIES_KEYS.DELIVERY,
    prefix: 'ENT',
    includeYear: true,
  },
] as const;

/** Valores por defecto de los parámetros de Producción (§4.1 del diseño). */
export const PRODUCCION_DEFAULT_SETTINGS = {
  igvPercent: 18,
  woodWastePercent: 10,
  quotationValidDays: 15,
  baseCurrency: 'PEN',
  defaultQuoteCurrency: 'PEN',
  defaultUtilityPercent: 30,
  defaultDepositPercent: 50,
  defaultLeadTimeDays: 20,
  pricesIncludeIgv: false,
} as const;
