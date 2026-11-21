import type { ArquitecturaProjectTypeCode } from '../constants/arquitectura-project-types.constants';

export type ArquitecturaProjectType = ArquitecturaProjectTypeCode;

export type ArquitecturaProjectLifecycleStatus =
  | 'DESIGN'
  | 'QUOTE'
  | 'APPROVED'
  | 'IN_PROGRESS'
  | 'FINISHED';

/** Ciclo comercial + cancelación administrativa. */
export type ArquitecturaProjectStatus =
  | ArquitecturaProjectLifecycleStatus
  | 'CANCELLED';

export interface ArquitecturaProjectAgentRef {
  id: string;
  fullName: string;
}

export interface ArquitecturaProjectClientRef {
  id: string;
  fullName: string;
  documentNumber: string;
}

export interface ArquitecturaProjectDistrictRef {
  id: string;
  name: string;
  provinceId: string;
  departmentId: string;
}

export interface ArquitecturaProjectListItem {
  id: string;
  code: string;
  name: string;
  projectType: ArquitecturaProjectType;
  status: ArquitecturaProjectStatus;
  progressPct: number;
  interventionLevel: string | null;
  currency: string;
  estimatedBudget: number | null;
  /** Total del presupuesto activo (hoja), o null si no hay presupuesto con partidas */
  budgetTotal: number | null;
  budgetCurrency: string | null;
  budgetVersion: number | null;
  /** Suma de los cobros al cliente en estado pagado */
  paidTotal: number;
  startDate: string | null;
  estimatedEndDate: string | null;
  district: ArquitecturaProjectDistrictRef | null;
  client: ArquitecturaProjectClientRef;
}

export interface ArquitecturaProjectMaterialDto {
  id: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  estimatedCost: number | null;
}

export interface ArquitecturaProjectDocumentDto {
  id: string;
  docType: string;
  title: string;
  fileUrl: string | null;
  archivoId: string | null;
}

export interface ArquitecturaProjectPaymentDto {
  id: string;
  paidAt: string;
  amount: number;
  concept: string;
  paymentType: string;
  status: string;
  scheduleItemId: string | null;
  /** null = moneda del presupuesto */
  currency: string | null;
  exchangeRate: number | null;
}

export interface ArquitecturaProjectActivityDto {
  id: string;
  activityType: string;
  title: string;
  description: string | null;
  occurredAt: string;
}

/** Tipos que se registran a mano; STATUS_CHANGE lo anota el sistema al cambiar de etapa. */
export const ARQUITECTURA_MANUAL_ACTIVITY_TYPES = [
  'NOTE',
  'MEETING',
  'TASK',
  'OTHER',
] as const;
export type ArquitecturaManualActivityType =
  (typeof ARQUITECTURA_MANUAL_ACTIVITY_TYPES)[number];

export interface CreateArquitecturaProjectActivityData {
  activityType: ArquitecturaManualActivityType | 'STATUS_CHANGE';
  title: string;
  description?: string | null;
  occurredAt: Date;
}

export interface ArquitecturaProjectMilestoneDto {
  id: string;
  title: string;
  plannedDate: string;
  completedAt: string | null;
}

export interface ArquitecturaProjectDetail extends Omit<
  ArquitecturaProjectListItem,
  'budgetTotal' | 'budgetCurrency' | 'budgetVersion'
> {
  legacyCode: string | null;
  addressLine: string | null;
  city: string | null;
  executionTimeNote: string | null;
  exchangeRate: number | null;
  defaultUtilityPct: number;
  defaultOverheadPct: number;
  defaultIgvPct: number;
  areaSqm: number | null;
  levelsCount: number | null;
  environmentsNote: string | null;
  designerAgent: ArquitecturaProjectAgentRef | null;
  architectJrAgent: ArquitecturaProjectAgentRef | null;
  architectSrAgent: ArquitecturaProjectAgentRef | null;
  supervisorAgent: ArquitecturaProjectAgentRef | null;
  commercialAgent: ArquitecturaProjectAgentRef | null;
  estimatedBudget: number | null;
  projectedCost: number | null;
  expectedMargin: number | null;
  materials: ArquitecturaProjectMaterialDto[];
  documents: ArquitecturaProjectDocumentDto[];
  payments: ArquitecturaProjectPaymentDto[];
  activities: ArquitecturaProjectActivityDto[];
  milestones: ArquitecturaProjectMilestoneDto[];
}

export interface CreateArquitecturaProjectData {
  applicationId: string;
  code: string;
  name: string;
  clientId: string;
  projectType: ArquitecturaProjectType;
  status: ArquitecturaProjectStatus;
  addressLine?: string | null;
  city?: string | null;
  interventionLevel?: string | null;
  executionTimeNote?: string | null;
  currency?: string;
  defaultUtilityPct?: number | null;
  defaultIgvPct?: number | null;
  defaultOverheadPct?: number | null;
  exchangeRate?: number | null;
  districtId?: string | null;
  areaSqm?: number | null;
  levelsCount?: number | null;
  environmentsNote?: string | null;
  startDate?: Date | null;
  estimatedEndDate?: Date | null;
  designerAgentId?: string | null;
  architectJrAgentId?: string | null;
  architectSrAgentId?: string | null;
  supervisorAgentId?: string | null;
  commercialAgentId?: string | null;
  estimatedBudget?: number | null;
  projectedCost?: number | null;
  expectedMargin?: number | null;
  progressPct?: number | null;
}

export interface UpdateArquitecturaProjectData {
  code?: string;
  name?: string;
  clientId?: string;
  projectType?: ArquitecturaProjectType;
  status?: ArquitecturaProjectStatus;
  addressLine?: string | null;
  city?: string | null;
  interventionLevel?: string | null;
  executionTimeNote?: string | null;
  currency?: string;
  defaultUtilityPct?: number | null;
  defaultIgvPct?: number | null;
  defaultOverheadPct?: number | null;
  exchangeRate?: number | null;
  districtId?: string | null;
  areaSqm?: number | null;
  levelsCount?: number | null;
  environmentsNote?: string | null;
  startDate?: Date | null;
  estimatedEndDate?: Date | null;
  designerAgentId?: string | null;
  architectJrAgentId?: string | null;
  architectSrAgentId?: string | null;
  supervisorAgentId?: string | null;
  commercialAgentId?: string | null;
  estimatedBudget?: number | null;
  projectedCost?: number | null;
  expectedMargin?: number | null;
  progressPct?: number | null;
}

export interface ListArquitecturaProjectsFilters {
  applicationSlug: string;
  page: number;
  limit: number;
  search?: string;
  status?: ArquitecturaProjectStatus;
  /** Si true, solo estados activos de obra/comercialización */
  inProgressOnly?: boolean;
  /** Filtrar proyectos de un cliente (flujo presupuestos) */
  clientId?: string;
  projectType?: ArquitecturaProjectType;
  /** Proyectos donde el agente figura en cualquiera de los cinco roles */
  agentId?: string;
}

export interface ArquitecturaProjectCurrencyAmount {
  currency: string;
  amount: number;
}

export interface ArquitecturaProjectStats {
  total: number;
  byStatus: Record<ArquitecturaProjectStatus, number>;
  createdThisMonth: number;
  /** Presupuesto estimado de proyectos activos, por moneda (mayor primero) */
  activeBudgetByCurrency: ArquitecturaProjectCurrencyAmount[];
}

/** Fila mínima para calcular los indicadores del listado */
export interface ArquitecturaProjectStatsRow {
  status: string;
  currency: string;
  estimatedBudget: number | null;
  /** Total del presupuesto activo, null si no hay */
  budgetTotal: number | null;
  budgetCurrency: string | null;
  createdAt: Date;
}

export interface ListArquitecturaProjectsResult {
  data: ArquitecturaProjectListItem[];
  total: number;
  page: number;
  limit: number;
}

export interface ArquitecturaProjectRepository {
  findMany(
    filters: ListArquitecturaProjectsFilters,
  ): Promise<ListArquitecturaProjectsResult>;
  findById(
    id: string,
    applicationSlug?: string,
  ): Promise<ArquitecturaProjectDetail | null>;
  create(
    data: CreateArquitecturaProjectData,
  ): Promise<ArquitecturaProjectDetail>;
  update(
    id: string,
    data: UpdateArquitecturaProjectData,
  ): Promise<ArquitecturaProjectDetail>;
  createActivity(
    projectId: string,
    data: CreateArquitecturaProjectActivityData,
  ): Promise<void>;
  /** Elimina una actividad registrada a mano; `false` si no existe o es automática */
  deleteManualActivity(projectId: string, activityId: string): Promise<boolean>;
  /** Códigos usados que empiezan con `prefix` (para el sufijo `-2`, `-3`…) */
  listCodesWithPrefix(applicationId: string, prefix: string): Promise<string[]>;
  findStatsRows(
    applicationSlug: string,
  ): Promise<ArquitecturaProjectStatsRow[]>;
  /** Proyectos por cliente (total y activos) para el listado de clientes */
  summarizeByClients(
    applicationSlug: string,
    clientIds: string[],
  ): Promise<ArquitecturaClientProjectsSummary[]>;
  /** Cobros del cliente en todos sus proyectos, más recientes primero */
  findClientPayments(
    applicationSlug: string,
    clientId: string,
  ): Promise<ArquitecturaClientPaymentDto[]>;
}

export interface ArquitecturaClientProjectsSummary {
  clientId: string;
  total: number;
  active: number;
}

export interface ArquitecturaClientPaymentDto {
  id: string;
  paidAt: string;
  amount: number;
  /** Moneda efectiva: la del cobro o, si no tiene, la del proyecto */
  currency: string;
  concept: string;
  paymentType: string;
  status: string;
  project: { id: string; code: string; name: string };
}

export const ARQUITECTURA_PROJECT_REPOSITORY = Symbol(
  'ArquitecturaProjectRepository',
);
