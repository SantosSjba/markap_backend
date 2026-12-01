import type { ClosingPlanEntryKind } from '../utils/contabilidad-closing.util';

export const CONTABILIDAD_CLOSING_REPOSITORY = Symbol(
  'ContabilidadClosingRepository',
);

export type ClosingCheckStatus = 'ok' | 'warning' | 'error';

export interface ClosingChecklistItemDto {
  id: string;
  label: string;
  status: ClosingCheckStatus;
  message: string;
}

export interface FxRevaluationLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  currencyCode: string;
  foreignBalance: string;
  bookBalance: string;
  /** BUY (compra) para activos, SELL (venta) para pasivos. */
  rateSide: 'BUY' | 'SELL';
  rateSideLabel: string;
  rate: string;
  rateDate: string;
  revaluedBalance: string;
  difference: string;
}

export interface FxRevaluationPreviewDto {
  periodId: string;
  closingDate: string;
  lines: FxRevaluationLineDto[];
  totalGain: string;
  totalLoss: string;
  netDifference: string;
  /** Monedas sin tipo de cambio publicado hasta la fecha de cierre. */
  missingRates: string[];
}

export interface FxRevaluationPostResultDto extends FxRevaluationPreviewDto {
  journalEntryId: string | null;
  entryNumber: number | null;
}

export interface ClosingPreviewDto {
  periodId: string;
  legalEntityId: string;
  year: number;
  month: number;
  label: string;
  periodStatus: string;
  canClose: boolean;
  /** Diciembre: el cierre incluye el cierre del ejercicio y la apertura del siguiente. */
  isAnnualClose: boolean;
  checklist: ClosingChecklistItemDto[];
  /**
   * Meses anteriores abiertos y sin asientos que se cerrarán junto con este.
   * Vacío si hay un mes anterior abierto con asientos (bloquea el cierre).
   */
  autoClosePeriods: { id: string; label: string }[];
  /** Meses anteriores abiertos con asientos que deben cerrarse primero. */
  blockingPeriods: { id: string; label: string }[];
  /** Meses vacíos que se cerrarán automáticamente cuando se levante el bloqueo. */
  pendingAutoClosePeriods: { id: string; label: string }[];
  fxRevaluation: FxRevaluationPreviewDto | null;
  annualClosingPreview: {
    netIncome: string;
    entries: {
      kind: ClosingPlanEntryKind;
      description: string;
      lineCount: number;
    }[];
  } | null;
}

export interface ClosingJournalEntryRefDto {
  journalEntryId: string;
  entryNumber: number;
  entryKind: string;
  description: string;
  periodId: string;
}

export interface ClosePeriodResultDto {
  periodId: string;
  label: string;
  status: string;
  closedAt: string | null;
  autoClosedPeriods: { id: string; label: string }[];
  fxRevaluation: FxRevaluationPostResultDto | null;
  annualClosing: {
    netIncome: string;
    entries: ClosingJournalEntryRefDto[];
  } | null;
}

export interface ReopenPeriodResultDto {
  periodId: string;
  label: string;
  status: string;
  reopenedAt: string | null;
  reopenReason: string | null;
  /** Asientos de cierre/apertura revertidos al reabrir diciembre. */
  reversedEntries: ClosingJournalEntryRefDto[];
}

export interface ClosePeriodOptions {
  /** Registrar la diferencia de cambio antes de cerrar. */
  revalueFx?: boolean;
  userId?: string | null;
}

export interface ContabilidadClosingRepository {
  /** Checklist del cierre (sin efectos). */
  getClosingPreview(
    applicationId: string,
    periodId: string,
  ): Promise<ClosingPreviewDto>;
  /** Cierre mensual (bloqueo) y, en diciembre, cierre anual + apertura. */
  closePeriod(
    applicationId: string,
    periodId: string,
    options: ClosePeriodOptions,
  ): Promise<ClosePeriodResultDto>;
  /** Reapertura con motivo, en orden y auditada. */
  reopenPeriod(
    applicationId: string,
    periodId: string,
    reason: string,
    userId?: string | null,
  ): Promise<ReopenPeriodResultDto>;
  /** Cálculo de la diferencia de cambio al cierre (sin efectos). */
  previewFxRevaluation(
    applicationId: string,
    periodId: string,
  ): Promise<FxRevaluationPreviewDto>;
  /** Registra el asiento de diferencia de cambio (676/776). */
  postFxRevaluation(
    applicationId: string,
    periodId: string,
    userId?: string | null,
  ): Promise<FxRevaluationPostResultDto>;
}
