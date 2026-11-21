export const ARQUITECTURA_CATALOG_MATERIAL_REPOSITORY = Symbol(
  'ArquitecturaCatalogMaterialRepository',
);

export interface ArquitecturaCatalogMaterialImageDto {
  id: string;
  sortOrder: number;
  url: string;
}

export interface ArquitecturaCatalogMaterialListItem {
  id: string;
  code: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  price: number;
  currency: string;
  stock: number;
  imageCount: number;
  suppliersCount: number;
  updatedAt: string;
}

export interface ArquitecturaCatalogMaterialDetail {
  id: string;
  code: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  price: number;
  currency: string;
  description: string | null;
  stock: number;
  technicalSheetUrl: string | null;
  images: ArquitecturaCatalogMaterialImageDto[];
  suppliers: ArquitecturaCatalogMaterialSupplierDto[];
  purchases: ArquitecturaCatalogMaterialPurchaseDto[];
  updatedAt: string;
}

export interface ArquitecturaCatalogMaterialSupplierDto {
  linkId: string;
  supplierId: string;
  companyName: string;
  ruc: string;
  supplierSku: string | null;
}

export interface ArquitecturaCatalogMaterialPurchaseDto {
  id: string;
  supplierId: string;
  supplierName: string;
  purchasedAt: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  currency: string;
  invoiceRef: string | null;
}

export interface ArquitecturaCatalogMaterialStats {
  total: number;
  /** Categorías usadas (para el filtro) */
  categories: string[];
  outOfStock: number;
  withoutSupplier: number;
}

export interface CreateArquitecturaCatalogMaterialPayload {
  code: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  price: number;
  currency?: string;
  description?: string | null;
  stock?: number;
  technicalSheetUrl?: string | null;
  imageUrls?: string[];
}

export interface UpdateArquitecturaCatalogMaterialPayload {
  name?: string;
  category?: string;
  brand?: string;
  unit?: string;
  price?: number;
  currency?: string;
  description?: string | null;
  stock?: number;
  technicalSheetUrl?: string | null;
  /** Si se envía, reemplaza todas las imágenes por orden */
  imageUrls?: string[];
}

export interface ListArquitecturaCatalogMaterialsFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  category?: string;
  /** `OUT` = sin stock */
  stock?: 'OUT';
}

export interface ListArquitecturaCatalogMaterialsResult {
  data: ArquitecturaCatalogMaterialListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface ArquitecturaCatalogMaterialRepository {
  list(
    filters: ListArquitecturaCatalogMaterialsFilters,
  ): Promise<ListArquitecturaCatalogMaterialsResult>;
  findById(
    id: string,
    applicationSlug?: string,
  ): Promise<ArquitecturaCatalogMaterialDetail | null>;
  create(
    applicationId: string,
    payload: CreateArquitecturaCatalogMaterialPayload,
  ): Promise<ArquitecturaCatalogMaterialDetail>;
  update(
    id: string,
    payload: UpdateArquitecturaCatalogMaterialPayload,
  ): Promise<ArquitecturaCatalogMaterialDetail>;
  delete(id: string): Promise<void>;
  stats(applicationSlug: string): Promise<ArquitecturaCatalogMaterialStats>;
}
