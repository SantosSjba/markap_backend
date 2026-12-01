export const CONTABILIDAD_LEGAL_ENTITY_REPOSITORY = Symbol(
  'ContabilidadLegalEntityRepository',
);

export interface ContabilidadLegalEntityDto {
  id: string;
  code: string;
  ruc: string;
  legalName: string;
  tradeName: string | null;
  fiscalAddress: string;
  district: string;
  province: string;
  department: string;
  ubigeoCode: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface ContabilidadLegalEntityWriteInput {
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

export interface ContabilidadLegalEntityRepository {
  ensureDefaults(applicationId: string): Promise<void>;
  /** Activas; con `includeInactive` también las desactivadas. */
  list(
    applicationId: string,
    options?: { includeInactive?: boolean },
  ): Promise<ContabilidadLegalEntityDto[]>;
  /** Busca por id sin filtrar por estado. */
  findAnyById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadLegalEntityDto | null>;
  findConflict(
    applicationId: string,
    data: { ruc?: string; code?: string },
    excludeId?: string,
  ): Promise<'ruc' | 'code' | null>;
  /** Crea la empresa; si `isDefault`, desmarca la principal anterior. */
  create(
    applicationId: string,
    data: ContabilidadLegalEntityWriteInput &
      Required<
        Pick<ContabilidadLegalEntityWriteInput, 'code' | 'ruc' | 'legalName'>
      >,
    userId?: string | null,
  ): Promise<ContabilidadLegalEntityDto>;
  update(
    applicationId: string,
    id: string,
    data: ContabilidadLegalEntityWriteInput,
    userId?: string | null,
  ): Promise<ContabilidadLegalEntityDto>;
  getDefault(applicationId: string): Promise<ContabilidadLegalEntityDto | null>;
  findById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadLegalEntityDto | null>;
}
