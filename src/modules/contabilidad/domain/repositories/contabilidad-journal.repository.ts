import type { JournalReversalOrigin } from '../utils/contabilidad-journal-rules.util';

export const CONTABILIDAD_JOURNAL_REPOSITORY = Symbol(
  'ContabilidadJournalRepository',
);

export interface ContabilidadJournalLineInput {
  accountId: string;
  debit?: number | string;
  credit?: number | string;
  foreignCurrency?: string | null;
  foreignAmount?: number | string | null;
  exchangeRate?: number | string | null;
  costCenterId?: string | null;
  auxiliaryRuc?: string | null;
  auxiliaryDoc?: string | null;
  description?: string | null;
  /**
   * Ajuste por diferencia de cambio: conserva la moneda con importe extranjero
   * 0 y el importe en soles indicado (solo lo usa el cierre).
   */
  fxAdjustment?: boolean;
}

export interface CreateContabilidadJournalEntryInput {
  periodId: string;
  entryDate: string;
  description: string;
  lines: ContabilidadJournalLineInput[];
  /** Clase de asiento (por defecto NORMAL). */
  entryKind?: string;
  /** Documento de origen cuando el asiento es automático. */
  sourceType?: string | null;
  sourceId?: string | null;
}

export interface ReverseContabilidadJournalEntryOptions {
  /** MANUAL (libro diario), DOCUMENT (anulación del documento) o CLOSING (reapertura). */
  origin?: JournalReversalOrigin;
  /** Fecha de la reversión (AAAA-MM-DD); su periodo debe estar abierto. */
  reversalDate?: string | null;
  /** Motivo indicado por el usuario. */
  reason?: string | null;
}

export interface UpdateContabilidadJournalEntryInput {
  entryDate?: string;
  description?: string;
  lines?: ContabilidadJournalLineInput[];
  entryKind?: string;
}

export interface ListContabilidadJournalEntriesFilters {
  legalEntityId?: string;
  periodId?: string;
  status?: string;
  entryKind?: string;
  dateFrom?: string;
  dateTo?: string;
  accountId?: string;
  costCenterId?: string;
  search?: string;
}

export interface ContabilidadJournalLineDto {
  id: string;
  lineNumber: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: string;
  credit: string;
  foreignCurrency: string | null;
  foreignAmount: string | null;
  exchangeRate: string | null;
  costCenterId: string | null;
  costCenterCode: string | null;
  costCenterName: string | null;
  auxiliaryRuc: string | null;
  auxiliaryDoc: string | null;
  description: string | null;
}

export interface ContabilidadJournalEntryListItemDto {
  id: string;
  periodId: string;
  /** Correlativo del periodo; 0 mientras el asiento es borrador. */
  entryNumber: number;
  entryDate: string;
  description: string;
  status: string;
  entryKind: string;
  sourceType: string | null;
  sourceId: string | null;
  totalDebit: string;
  totalCredit: string;
  lineCount: number;
  postedAt: string | null;
  reversalOfId: string | null;
}

export interface ContabilidadJournalEntryDetailDto extends ContabilidadJournalEntryListItemDto {
  lines: ContabilidadJournalLineDto[];
  /** Documentos vinculados (ventas, compras, tesorería…) que impiden revertirlo a mano. */
  linkedSources: string[];
  /** Número del asiento original cuando este asiento es una reversión. */
  reversalOfNumber: number | null;
  /** Asiento de reversión que anuló este asiento (estado REVERSED). */
  reversedById: string | null;
  reversedByNumber: number | null;
  reversedByDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContabilidadJournalRepository {
  list(
    applicationId: string,
    filters: ListContabilidadJournalEntriesFilters,
  ): Promise<ContabilidadJournalEntryListItemDto[]>;
  findById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadJournalEntryDetailDto | null>;
  /** Crea un borrador sin número; el correlativo se asigna al contabilizar. */
  createDraft(
    applicationId: string,
    input: CreateContabilidadJournalEntryInput,
    createdBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto>;
  updateDraft(
    applicationId: string,
    id: string,
    input: UpdateContabilidadJournalEntryInput,
    updatedBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto>;
  deleteDraft(
    applicationId: string,
    id: string,
    deletedBy?: string | null,
  ): Promise<void>;
  /** Contabiliza un borrador y le asigna el siguiente número del periodo. */
  post(
    applicationId: string,
    id: string,
    postedBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto>;
  /**
   * Revierte un asiento contabilizado con un asiento espejo (clase REVERSION).
   * Sin opciones se comporta como la anulación de un documento (origin DOCUMENT).
   */
  reverse(
    applicationId: string,
    id: string,
    postedBy?: string | null,
    options?: ReverseContabilidadJournalEntryOptions,
  ): Promise<ContabilidadJournalEntryDetailDto>;
  createAndPost(
    applicationId: string,
    input: CreateContabilidadJournalEntryInput,
    postedBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto>;
}
