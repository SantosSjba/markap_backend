export const PRODUCCION_FURNITURE_REPOSITORY = Symbol(
  'ProduccionFurnitureRepository',
);

export interface ProduccionFurnitureImageDto {
  id: string;
  sortOrder: number;
  url: string;
}

export interface ProduccionFurnitureBomLineDto {
  id: string;
  sortOrder: number;
  materialId: string | null;
  materialName: string;
  unit: string;
  quantity: number;
  unitCost: number | null;
  wastePercent: number | null;
  notes: string | null;
}

/** Línea BOM ya resuelta (con snapshot del material si hay `materialId`). */
export interface ProduccionFurnitureBomLineInput {
  materialId?: string | null;
  materialName: string;
  unit: string;
  quantity: number;
  unitCost?: number | null;
  wastePercent?: number | null;
  notes?: string | null;
}

/** Línea BOM tal como llega de la API: con `materialId` el nombre/unidad/costo se copian del material. */
export interface ProduccionFurnitureBomLineRequest {
  materialId?: string | null;
  materialName?: string;
  unit?: string;
  quantity: number;
  unitCost?: number | null;
  wastePercent?: number | null;
  notes?: string | null;
}

export interface ProduccionMaterialSnapshot {
  id: string;
  name: string;
  unit: string;
  unitCost: number;
  avgUnitCost: number;
}

export interface ProduccionFurnitureListItem {
  id: string;
  code: string;
  name: string;
  category: string;
  referencePrice: number;
  referencePriceCurrency: string;
  isCustom: boolean;
  customClientName: string | null;
  legacyCode: string | null;
  isActive: boolean;
  imageCount: number;
  bomLineCount: number;
  updatedAt: string;
}

export interface ProduccionFurnitureDetail {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string | null;
  widthCm: number | null;
  depthCm: number | null;
  heightCm: number | null;
  referencePrice: number;
  referencePriceCurrency: string;
  technicalSheetUrl: string | null;
  notes: string | null;
  isActive: boolean;
  isCustom: boolean;
  customClientName: string | null;
  originQuotationId: string | null;
  /** Código de la cotización de origen (fichas a medida). */
  originQuotationCode: string | null;
  finish: string | null;
  material: string | null;
  finishedStockQty: number;
  finishedStockAvgCost: number;
  legacyCode: string | null;
  images: ProduccionFurnitureImageDto[];
  bomLines: ProduccionFurnitureBomLineDto[];
  updatedAt: string;
}

export interface CreateProduccionFurniturePayload {
  code: string;
  finish?: string | null;
  material?: string | null;
  referencePriceCurrency?: string;
  name: string;
  category: string;
  description?: string | null;
  widthCm?: number | null;
  depthCm?: number | null;
  heightCm?: number | null;
  referencePrice: number;
  technicalSheetUrl?: string | null;
  notes?: string | null;
  isActive?: boolean;
  imageUrls?: string[];
  bomLines?: ProduccionFurnitureBomLineInput[];
}

export interface UpdateProduccionFurniturePayload {
  finish?: string | null;
  material?: string | null;
  referencePriceCurrency?: string;
  name?: string;
  category?: string;
  description?: string | null;
  widthCm?: number | null;
  depthCm?: number | null;
  heightCm?: number | null;
  referencePrice?: number;
  technicalSheetUrl?: string | null;
  notes?: string | null;
  isActive?: boolean;
  imageUrls?: string[];
  bomLines?: ProduccionFurnitureBomLineInput[];
}

export interface ListProduccionFurnitureFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  category?: string;
  isActive?: boolean;
  /** Incluye fichas a medida (`isCustom=true`); por defecto se excluyen. */
  includeCustom?: boolean;
}

export interface ListProduccionFurnitureResult {
  data: ProduccionFurnitureListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface ProduccionFurnitureStats {
  total: number;
  active: number;
  inactive: number;
}

export interface ProduccionFurnitureRepository {
  list(
    filters: ListProduccionFurnitureFilters,
  ): Promise<ListProduccionFurnitureResult>;
  getStats(applicationSlug: string): Promise<ProduccionFurnitureStats>;
  findById(
    id: string,
    applicationSlug?: string,
  ): Promise<ProduccionFurnitureDetail | null>;
  create(
    applicationId: string,
    payload: CreateProduccionFurniturePayload,
  ): Promise<ProduccionFurnitureDetail>;
  update(
    id: string,
    payload: UpdateProduccionFurniturePayload,
  ): Promise<ProduccionFurnitureDetail>;
  delete(id: string): Promise<void>;
  findMaterialsByIds(
    applicationId: string,
    ids: string[],
  ): Promise<ProduccionMaterialSnapshot[]>;
  /** Convierte una ficha a medida en mueble de catálogo. */
  promote(
    id: string,
    payload: { category: string; code: string; legacyCode: string | null },
  ): Promise<ProduccionFurnitureDetail>;
}
