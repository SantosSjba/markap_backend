export const CONTABILIDAD_PERIOD_REPOSITORY = Symbol(
  'ContabilidadPeriodRepository',
);

export interface ContabilidadPeriodDto {
  id: string;
  legalEntityId: string;
  year: number;
  month: number;
  status: string;
  /** Etiqueta del estado para mostrar (Abierto / Cerrado). */
  statusLabel: string;
  /** Nombre del periodo, p. ej. «Octubre 2026». */
  label: string;
  closedAt: string | null;
  closedBy: string | null;
  reopenedAt: string | null;
  reopenedBy: string | null;
  reopenReason: string | null;
}

export interface ContabilidadCostCenterDto {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  isActive: boolean;
}

export interface CreateContabilidadCostCenterInput {
  code: string;
  name: string;
  parentId?: string | null;
}

export interface UpdateContabilidadCostCenterInput {
  code?: string;
  name?: string;
  parentId?: string | null;
  isActive?: boolean;
}

export interface ContabilidadPeriodRepository {
  /** Crea los 12 meses del año que falten (solo en operaciones explícitas). */
  ensureYearPeriods(
    applicationId: string,
    legalEntityId: string,
    year: number,
  ): Promise<ContabilidadPeriodDto[]>;
  listPeriods(
    applicationId: string,
    legalEntityId: string,
    year: number,
  ): Promise<ContabilidadPeriodDto[]>;
  /** Cantidad de periodos de la entidad (para detectar la configuración inicial). */
  countPeriods(applicationId: string, legalEntityId: string): Promise<number>;
  findPeriodById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadPeriodDto | null>;
  /** Periodo de una entidad que contiene la fecha (AAAA-MM-DD). */
  findPeriodForDate(
    applicationId: string,
    legalEntityId: string,
    date: string,
  ): Promise<ContabilidadPeriodDto | null>;
  ensureDefaultCostCenters(applicationId: string): Promise<void>;
  listCostCenters(
    applicationId: string,
    search?: string,
  ): Promise<ContabilidadCostCenterDto[]>;
  findCostCenterById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadCostCenterDto | null>;
  findCostCenterByCode(
    applicationId: string,
    code: string,
  ): Promise<ContabilidadCostCenterDto | null>;
  createCostCenter(
    applicationId: string,
    input: CreateContabilidadCostCenterInput,
  ): Promise<ContabilidadCostCenterDto>;
  updateCostCenter(
    applicationId: string,
    id: string,
    input: UpdateContabilidadCostCenterInput,
  ): Promise<ContabilidadCostCenterDto>;
  deactivateCostCenter(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadCostCenterDto>;
  hasCostCenterChildren(applicationId: string, id: string): Promise<boolean>;
}
