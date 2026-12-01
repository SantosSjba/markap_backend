export const CONTABILIDAD_CONFIG_REPOSITORY = Symbol(
  'ContabilidadConfigRepository',
);

export interface ContabilidadCompanyProfileDto {
  ruc: string;
  legalName: string;
  tradeName: string | null;
  fiscalAddress: string;
  district: string;
  province: string;
  department: string;
  ubigeoCode: string;
}

export interface ContabilidadAppSettingsDto {
  taxRegime: string;
  isDetractionAgent: boolean;
  isRetentionAgent: boolean;
  isPerceptionAgent: boolean;
  /** Solo se usa cuando igvRateMode = CUSTOM (0% se respeta). */
  igvPercent: number;
  /** LEGAL (tabla IGV+IPM por fecha), REDUCED_MYPE o CUSTOM. */
  igvRateMode: string;
  /** Obligado a SIRE (RVIE/RCE): no se generan PLE 14.1 / 8.1. */
  sireObligated: boolean;
  /** Ingresos netos del ejercicio anterior (libros obligatorios por UIT). */
  previousYearIncome: number | null;
  /** Coeficiente de pagos a cuenta (ratio). Nulo = sin impuesto el año anterior. */
  incomeTaxCoefficient: number | null;
  currencyCode: string;
  fiscalYearStartMonth: number;
  amountDecimals: number;
}

export interface ContabilidadDocumentSeriesDto {
  seriesKey: string;
  sunatSeries: string;
  lastNumber: number;
  padLength: number;
  isActive: boolean;
  nextPreview: string;
}

export interface ContabilidadConfigRepository {
  ensureDefaults(applicationId: string): Promise<void>;
  /** true si ya existen el perfil de empresa y los parámetros (sin crear nada). */
  hasDefaults(applicationId: string): Promise<boolean>;
  getCompanyProfile(
    applicationId: string,
  ): Promise<ContabilidadCompanyProfileDto>;
  updateCompanyProfile(
    applicationId: string,
    data: Partial<ContabilidadCompanyProfileDto>,
  ): Promise<ContabilidadCompanyProfileDto>;
  getSettings(applicationId: string): Promise<ContabilidadAppSettingsDto>;
  updateSettings(
    applicationId: string,
    data: Partial<ContabilidadAppSettingsDto>,
  ): Promise<ContabilidadAppSettingsDto>;
  listDocumentSeries(
    applicationId: string,
  ): Promise<ContabilidadDocumentSeriesDto[]>;
  updateDocumentSeries(
    applicationId: string,
    seriesKey: string,
    data: {
      sunatSeries?: string;
      lastNumber?: number;
      padLength?: number;
      isActive?: boolean;
    },
  ): Promise<ContabilidadDocumentSeriesDto>;
  previewNextDocumentNumber(
    applicationId: string,
    seriesKey: string,
  ): Promise<string>;
}
