export const PRODUCCION_DOCUMENT_REPOSITORY = Symbol(
  'ProduccionDocumentRepository',
);

export const PRODUCCION_DOCUMENT_LINK_KINDS = [
  'orderId',
  'workOrderId',
  'quotationId',
  'furnitureId',
  'supplierId',
] as const;
export type ProduccionDocumentLinkKey =
  (typeof PRODUCCION_DOCUMENT_LINK_KINDS)[number];

export type ProduccionDocumentLinks = {
  [K in ProduccionDocumentLinkKey]: string | null;
};

export interface ProduccionDocumentRecord extends ProduccionDocumentLinks {
  id: string;
  applicationId: string;
  docType: string;
  title: string;
  archivoId: string | null;
  fileUrl: string | null;
  notes: string | null;
  /** Código / nombre legible del elemento vinculado. */
  linkLabel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProduccionDocumentWrite extends ProduccionDocumentLinks {
  docType: string;
  title: string;
  archivoId: string | null;
  fileUrl: string | null;
  notes: string | null;
}

export interface ProduccionDocumentListQuery {
  applicationId: string;
  page: number;
  limit: number;
  search?: string;
  docType?: string;
  orderId?: string;
  workOrderId?: string;
  quotationId?: string;
  furnitureId?: string;
  supplierId?: string;
  /** Documentos de pedidos o cotizaciones de ese cliente. */
  clientId?: string;
}

export interface ProduccionDocumentRepository {
  list(
    query: ProduccionDocumentListQuery,
  ): Promise<{ data: ProduccionDocumentRecord[]; total: number }>;
  findRecord(id: string): Promise<ProduccionDocumentRecord | null>;
  /** ¿La entidad (pedido, OT, cotización, mueble, proveedor) pertenece a la aplicación? */
  linkedExists(
    applicationId: string,
    key: ProduccionDocumentLinkKey,
    id: string,
  ): Promise<boolean>;
  create(applicationId: string, data: ProduccionDocumentWrite): Promise<string>;
  update(
    id: string,
    patch: Partial<
      Pick<ProduccionDocumentWrite, 'title' | 'docType' | 'notes'>
    >,
  ): Promise<void>;
  delete(id: string): Promise<void>;
}
