import { CONTABILIDAD_ACCOUNTS } from './contabilidad-pcge-accounts';

export const CONTABILIDAD_TAXES_APP_SLUG = 'contabilidad';

export const CONTABILIDAD_DETRACTION_STATUS = {
  PENDING: 'PENDING',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED',
} as const;

export const CONTABILIDAD_RETENTION_TYPE = {
  IGV: 'IGV',
  RENTA: 'RENTA',
} as const;

export const CONTABILIDAD_PERCEPTION_TYPE = {
  IGV: 'IGV',
} as const;

export const CONTABILIDAD_TAX_RECORD_STATUS = {
  ACTIVE: 'ACTIVE',
  CANCELLED: 'CANCELLED',
} as const;

/** Cuentas PCGE 2019 (fuente única: CONTABILIDAD_ACCOUNTS de la oleada 1A). */
export const CONTABILIDAD_IGV_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.IGV;
/** 40112 IPM: la parte IPM del tributo 1000 (Ley 32387). */
export const CONTABILIDAD_IPM_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.IPM;
/** 1042 Cuenta de detracciones del Banco de la Nación (lado del depósito). */
export const CONTABILIDAD_DETRACTION_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.BANK_SPECIFIC_PURPOSE;
/** 40114 IGV – régimen de retenciones. */
export const CONTABILIDAD_RETENTION_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.IGV_RETENTIONS;
/** 40113 IGV – régimen de percepciones. */
export const CONTABILIDAD_PERCEPTION_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.IGV_PERCEPTIONS;
/** 40172 Renta de cuarta categoría (retención 8 % practicada). */
export const CONTABILIDAD_RENTA_4TA_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.INCOME_TAX_FOURTH_CATEGORY;
export const CONTABILIDAD_PAYABLE_ACCOUNT_CODE = CONTABILIDAD_ACCOUNTS.PAYABLE;

export const CONTABILIDAD_DETRACTION_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  PAID: 'Pagada',
  CANCELLED: 'Anulada',
};

/** Estados de retenciones y percepciones. */
export const CONTABILIDAD_TAX_RECORD_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Vigente',
  CANCELLED: 'Anulada',
};

/** Filtro de estado: sin valor = solo vigentes; ALL = todas (incluye anuladas). */
export function taxRecordStatusFilter(
  status: string | undefined,
): string | undefined {
  const v = status?.trim().toUpperCase();
  if (!v) return CONTABILIDAD_TAX_RECORD_STATUS.ACTIVE;
  if (v === 'ALL') return undefined;
  return v;
}

export const CONTABILIDAD_RETENTION_TYPE_LABELS: Record<string, string> = {
  IGV: 'Retención IGV',
  RENTA: 'Retención de renta de cuarta categoría',
};

export const CONTABILIDAD_PERCEPTION_TYPE_LABELS: Record<string, string> = {
  IGV: 'Percepción IGV',
};

/**
 * Dirección de una retención/percepción:
 * - PRACTICED: la empresa es agente y retuvo/percibió a un tercero. No reduce su
 *   IGV propio; se declara y paga aparte (PDT 626 retenciones, PDT 697 percepciones,
 *   PLAME / PDT 621 casilla de 4ta categoría para renta).
 * - SUFFERED: un tercero agente retuvo/percibió a la empresa. Reduce su IGV por
 *   pagar (con arrastre del saldo no aplicado).
 */
export const CONTABILIDAD_WITHHOLDING_DIRECTION = {
  PRACTICED: 'PRACTICED',
  SUFFERED: 'SUFFERED',
} as const;

export const CONTABILIDAD_WITHHOLDING_DIRECTION_LABELS: Record<string, string> =
  {
    PRACTICED: 'Practicada (la empresa es agente)',
    SUFFERED: 'Sufrida (aplicable contra el IGV)',
  };

export interface ContabilidadDetraccionRateDefault {
  sunatCode: string;
  description: string;
  ratePercent: number;
  minAmount: number;
  annex: 'ANEXO_1' | 'ANEXO_2' | 'ANEXO_3';
  validFrom: string;
  validTo?: string | null;
}

/**
 * Tabla de detracciones (SPOT) — RS 183-2004/SUNAT y modificatorias.
 * Umbral general: operaciones mayores a S/ 700 (importe total con IGV).
 * Códigos según el catálogo 54 SUNAT. Editable: cada fila tiene vigencia.
 */
export const CONTABILIDAD_DEFAULT_DETRACTION_RATES: ContabilidadDetraccionRateDefault[] =
  [
    {
      sunatCode: '001',
      description: 'Azúcar y melaza de caña',
      ratePercent: 10,
      minAmount: 700,
      annex: 'ANEXO_2',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '010',
      description: 'Residuos, subproductos, desechos, recortes y desperdicios',
      ratePercent: 15,
      minAmount: 700,
      annex: 'ANEXO_2',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '012',
      description: 'Intermediación laboral y tercerización',
      ratePercent: 12,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '014',
      description: 'Carnes y despojos comestibles',
      ratePercent: 4,
      minAmount: 700,
      annex: 'ANEXO_2',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '017',
      description:
        'Harina, polvo y pellets de pescado, crustáceos, moluscos y demás invertebrados acuáticos',
      ratePercent: 4,
      minAmount: 700,
      annex: 'ANEXO_2',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '019',
      description: 'Arrendamiento de bienes',
      ratePercent: 10,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '020',
      description: 'Mantenimiento y reparación de bienes muebles',
      ratePercent: 12,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '021',
      description: 'Movimiento de carga',
      ratePercent: 10,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '022',
      description:
        'Otros servicios empresariales (incluye arquitectura y diseño)',
      ratePercent: 12,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '023',
      description: 'Leche',
      ratePercent: 4,
      minAmount: 700,
      annex: 'ANEXO_2',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '024',
      description: 'Comisión mercantil',
      ratePercent: 10,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '025',
      description: 'Fabricación de bienes por encargo',
      ratePercent: 10,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '026',
      description: 'Servicio de transporte de personas',
      ratePercent: 10,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '027',
      description: 'Servicio de transporte de bienes por vía terrestre',
      ratePercent: 4,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '030',
      description: 'Contratos de construcción',
      ratePercent: 4,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
    {
      sunatCode: '037',
      description: 'Demás servicios gravados con el IGV',
      ratePercent: 12,
      minAmount: 700,
      annex: 'ANEXO_3',
      validFrom: '2004-01-01',
    },
  ];

/** Umbral general de detracciones, retenciones y percepciones (importe con IGV). */
export const CONTABILIDAD_WITHHOLDING_THRESHOLD_PEN = 700;

/** Retención IGV del agente designado: 3% del importe total con IGV (> S/ 700). */
export const CONTABILIDAD_IGV_RETENTION_PERCENT = 3;

/** Retención de renta de cuarta categoría (recibos por honorarios). */
export const CONTABILIDAD_RENTA_4TA_RETENTION_PERCENT = 8;

/**
 * Tasas de referencia por tipo de retención. Ya no existe la "retención de renta
 * 1.5%": RENTA corresponde a la retención de cuarta categoría (8%).
 */
export const CONTABILIDAD_DEFAULT_RETENTION_RATES = {
  IGV: CONTABILIDAD_IGV_RETENTION_PERCENT,
  RENTA: CONTABILIDAD_RENTA_4TA_RETENTION_PERCENT,
} as const;

/** Percepción IGV venta interna: general 2%, comprador agente 0.5%, combustibles 1%. */
export const CONTABILIDAD_PERCEPTION_RATES = {
  GENERAL: 2,
  BUYER_IS_AGENT: 0.5,
  FUEL: 1,
} as const;

/** Tasa percepción IGV agente (referencia SUNAT, caso general). */
export const CONTABILIDAD_DEFAULT_PERCEPTION_RATE =
  CONTABILIDAD_PERCEPTION_RATES.GENERAL;

/**
 * @deprecated Usar taxParamsAt(fecha).regime.annualRatePercent. Se mantiene solo
 * como respaldo de compatibilidad.
 */
export const CONTABILIDAD_DEFAULT_INCOME_TAX_RATE_PERCENT = 29.5;
/** 40171 Renta de tercera categoría (4012 ahora es ISC). */
export const CONTABILIDAD_RENTA_ACCOUNT_CODE =
  CONTABILIDAD_ACCOUNTS.INCOME_TAX_THIRD_CATEGORY;
