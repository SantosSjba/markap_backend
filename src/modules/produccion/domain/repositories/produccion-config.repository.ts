export const PRODUCCION_CONFIG_REPOSITORY = Symbol(
  'ProduccionConfigRepository',
);

export type ProduccionCurrencyCode = 'PEN' | 'USD' | 'EUR';

export interface ProduccionAppSettingsDto {
  igvPercent: number;
  woodWastePercent: number;
  quotationValidDays: number;
  /** Moneda base de costeo y valorización de almacén. */
  baseCurrency: ProduccionCurrencyCode;
  defaultQuoteCurrency: ProduccionCurrencyCode;
  defaultUtilityPercent: number;
  defaultDepositPercent: number;
  defaultLeadTimeDays: number;
  pricesIncludeIgv: boolean;
}

export interface ProduccionFurnitureCategoryDto {
  id: string;
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionMaterialCategoryDto {
  id: string;
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  /** Si true, el % de desperdicio de madera aplica a las líneas BOM de la categoría. */
  appliesWaste: boolean;
}

export interface ProduccionDocumentTypeDto {
  id: string;
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionPaymentMethodDto {
  id: string;
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionProductionStageDto {
  id: string;
  stageKey: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionUnitDto {
  id: string;
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionNumberingSeriesDto {
  seriesKey: string;
  prefix: string;
  lastNumber: number;
  padLength: number;
  includeYear: boolean;
  nextPreview: string;
}

export interface ProduccionFurnitureCategoryInput {
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionMaterialCategoryInput {
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  appliesWaste?: boolean;
}

export interface ProduccionDocumentTypeInput {
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionPaymentMethodInput {
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionProductionStageInput {
  stageKey: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionUnitInput {
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProduccionConfigRepository {
  ensureDefaults(applicationId: string): Promise<void>;
  getSettings(applicationId: string): Promise<ProduccionAppSettingsDto>;
  /** Hay movimientos de stock, cotizaciones, pedidos u OT: la moneda base queda fija. */
  hasBaseCurrencyDependents(applicationId: string): Promise<boolean>;
  updateSettings(
    applicationId: string,
    data: Partial<ProduccionAppSettingsDto>,
  ): Promise<ProduccionAppSettingsDto>;
  listFurnitureCategories(
    applicationId: string,
  ): Promise<ProduccionFurnitureCategoryDto[]>;
  replaceFurnitureCategories(
    applicationId: string,
    rows: ProduccionFurnitureCategoryInput[],
  ): Promise<void>;
  listMaterialCategories(
    applicationId: string,
  ): Promise<ProduccionMaterialCategoryDto[]>;
  replaceMaterialCategories(
    applicationId: string,
    rows: ProduccionMaterialCategoryInput[],
  ): Promise<void>;
  listProductionStages(
    applicationId: string,
  ): Promise<ProduccionProductionStageDto[]>;
  replaceProductionStages(
    applicationId: string,
    rows: ProduccionProductionStageInput[],
  ): Promise<void>;
  listUnits(applicationId: string): Promise<ProduccionUnitDto[]>;
  replaceUnits(
    applicationId: string,
    rows: ProduccionUnitInput[],
  ): Promise<void>;
  listDocumentTypes(
    applicationId: string,
  ): Promise<ProduccionDocumentTypeDto[]>;
  replaceDocumentTypes(
    applicationId: string,
    rows: ProduccionDocumentTypeInput[],
  ): Promise<void>;
  listPaymentMethods(
    applicationId: string,
  ): Promise<ProduccionPaymentMethodDto[]>;
  replacePaymentMethods(
    applicationId: string,
    rows: ProduccionPaymentMethodInput[],
  ): Promise<void>;
  listNumberingSeries(
    applicationId: string,
  ): Promise<ProduccionNumberingSeriesDto[]>;
  updateNumberingSeries(
    applicationId: string,
    seriesKey: string,
    data: {
      prefix?: string;
      lastNumber?: number;
      padLength?: number;
      includeYear?: boolean;
    },
  ): Promise<ProduccionNumberingSeriesDto>;
  allocateNextCode(applicationId: string, seriesKey: string): Promise<string>;
  /** Incrementa la serie y devuelve solo el correlativo (para códigos con formato propio). */
  allocateNextNumber(applicationId: string, seriesKey: string): Promise<number>;
  previewNextCode(applicationId: string, seriesKey: string): Promise<string>;
}
