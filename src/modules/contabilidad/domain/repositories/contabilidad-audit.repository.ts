export const CONTABILIDAD_AUDIT_REPOSITORY = Symbol(
  'ContabilidadAuditRepository',
);

export interface CreateContabilidadAuditLogInput {
  applicationId: string;
  legalEntityId?: string | null;
  entityType: string;
  entityId?: string | null;
  action: string;
  userId?: string | null;
  summary?: string | null;
  payload?: Record<string, unknown> | null;
}

export interface ListContabilidadAuditLogsFilters {
  legalEntityId?: string;
  entityType?: string;
  action?: string;
  dateFrom?: string;
  dateTo?: string;
  userId?: string;
  /** Texto libre sobre el resumen del registro. */
  search?: string;
  /** Página (1…n). */
  page?: number;
  limit?: number;
}

export interface ContabilidadAuditLogDto {
  id: string;
  legalEntityId: string | null;
  legalEntityCode: string | null;
  legalEntityRuc: string | null;
  entityType: string;
  entityId: string | null;
  action: string;
  userId: string | null;
  /** Nombre del usuario (o null si fue una operación del sistema). */
  userName: string | null;
  summary: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

export interface ContabilidadAuditRepository {
  create(
    input: CreateContabilidadAuditLogInput,
  ): Promise<ContabilidadAuditLogDto>;
  list(
    applicationId: string,
    filters: ListContabilidadAuditLogsFilters,
  ): Promise<ContabilidadAuditLogPage>;
  /** Usuarios que aparecen en el log (para el filtro). */
  listUsers(
    applicationId: string,
    legalEntityId?: string,
  ): Promise<{ id: string; name: string }[]>;
}

export interface ContabilidadAuditLogPage {
  logs: ContabilidadAuditLogDto[];
  total: number;
  page: number;
  limit: number;
}
