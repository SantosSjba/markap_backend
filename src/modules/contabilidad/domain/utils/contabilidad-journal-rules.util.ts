import {
  CONTABILIDAD_CLOSING_ENTRY_KINDS,
  CONTABILIDAD_JOURNAL_ENTRY_KIND,
  CONTABILIDAD_JOURNAL_SOURCE_TYPE_LABELS,
  CONTABILIDAD_JOURNAL_STATUS,
  type ContabilidadJournalEntryKind,
} from '../constants/contabilidad-journal.defaults';

/**
 * Quién pide la reversión:
 * - MANUAL: el usuario desde el libro diario.
 * - DOCUMENT: la anulación del documento que originó el asiento.
 * - CLOSING: la reapertura de un periodo con asientos de cierre/apertura.
 */
export type JournalReversalOrigin = 'MANUAL' | 'DOCUMENT' | 'CLOSING';

export interface JournalReversalCandidate {
  status: string;
  entryKind: string;
  reversalOfId: string | null;
  /** Tipos de documento vinculados al asiento (ventas, compras, tesorería…). */
  linkedSources: readonly string[];
}

/** Devuelve el motivo por el que el asiento no puede revertirse, o null. */
export function journalReversalViolation(
  entry: JournalReversalCandidate,
  origin: JournalReversalOrigin,
): string | null {
  if (entry.status !== CONTABILIDAD_JOURNAL_STATUS.POSTED) {
    return entry.status === CONTABILIDAD_JOURNAL_STATUS.REVERSED
      ? 'El asiento ya fue revertido.'
      : 'Solo se pueden revertir asientos contabilizados.';
  }
  if (
    entry.reversalOfId ||
    entry.entryKind === CONTABILIDAD_JOURNAL_ENTRY_KIND.REVERSION
  ) {
    return 'No se puede revertir un asiento de reversión.';
  }
  const isClosingKind = CONTABILIDAD_CLOSING_ENTRY_KINDS.includes(
    entry.entryKind as ContabilidadJournalEntryKind,
  );
  if (isClosingKind && origin !== 'CLOSING') {
    return 'Los asientos de cierre y apertura se deshacen reabriendo el periodo, no revirtiéndolos.';
  }
  if (origin === 'MANUAL' && entry.linkedSources.length > 0) {
    const labels = [
      ...new Set(
        entry.linkedSources.map(
          (s) => CONTABILIDAD_JOURNAL_SOURCE_TYPE_LABELS[s] ?? 'documento',
        ),
      ),
    ];
    return `Este asiento fue generado por ${labels.join(', ').toLowerCase()}. Para revertirlo, anule el documento de origen: la anulación revierte el asiento y actualiza el registro.`;
  }
  return null;
}

/**
 * Fecha de la reversión: la indicada por el usuario; si no, la del original
 * cuando su periodo sigue abierto; si está cerrado, la fecha de hoy (el
 * periodo actual debe estar abierto).
 */
export function resolveReversalDate(input: {
  requestedDate?: string | null;
  originalDate: string;
  originalPeriodOpen: boolean;
  today: string;
}): string {
  if (input.requestedDate?.trim()) return input.requestedDate.trim();
  return input.originalPeriodOpen ? input.originalDate : input.today;
}

/** La fecha de reversión no puede ser anterior al asiento original. */
export function reversalDateViolation(
  reversalDate: string,
  originalDate: string,
): string | null {
  return reversalDate < originalDate
    ? 'La fecha de la reversión no puede ser anterior a la del asiento original.'
    : null;
}
