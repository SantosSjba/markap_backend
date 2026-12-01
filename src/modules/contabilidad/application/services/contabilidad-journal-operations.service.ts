import { mapOperationError } from '../../../../shared/application/errors/map-operation-error';
import { PersistenceErrorPort } from '../../../../shared/application/ports/persistence-error.port';

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import { parseDateOnly } from '../../../../shared/domain/utils/peru-date.util';
import {
  CONTABILIDAD_JOURNAL_ENTRY_KIND,
  CONTABILIDAD_JOURNAL_ENTRY_KIND_LABELS,
  CONTABILIDAD_JOURNAL_SOURCE_TYPE_LABELS,
  CONTABILIDAD_JOURNAL_STATUS,
  CONTABILIDAD_JOURNAL_STATUS_LABELS,
  CONTABILIDAD_MANUAL_ENTRY_KINDS,
  type ContabilidadJournalEntryKind,
} from '../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_PERIOD_STATUS } from '../../domain/constants/contabilidad-period.defaults';
import type {
  ContabilidadJournalRepository,
  CreateContabilidadJournalEntryInput,
  ListContabilidadJournalEntriesFilters,
  UpdateContabilidadJournalEntryInput,
} from '../../domain/repositories/contabilidad-journal.repository';
import { CONTABILIDAD_JOURNAL_REPOSITORY } from '../../domain/repositories/contabilidad-journal.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import { parsePenAmount } from '../../domain/utils/contabilidad-journal-amounts';
import { ContabilidadContextService } from './contabilidad-context.service';

@Injectable()
export class ContabilidadJournalOperationsService {
  constructor(
    private readonly persistenceErrors: PersistenceErrorPort,

    @Inject(CONTABILIDAD_JOURNAL_REPOSITORY)
    private readonly journal: ContabilidadJournalRepository,
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    private readonly context: ContabilidadContextService,
  ) {}

  private labels() {
    return {
      statusLabels: CONTABILIDAD_JOURNAL_STATUS_LABELS,
      entryKindLabels: CONTABILIDAD_JOURNAL_ENTRY_KIND_LABELS,
      sourceTypeLabels: CONTABILIDAD_JOURNAL_SOURCE_TYPE_LABELS,
    };
  }

  /** Los asientos manuales solo pueden ser normales o de ajuste. */
  private manualEntryKind(value?: string | null): ContabilidadJournalEntryKind {
    if (!value) return CONTABILIDAD_JOURNAL_ENTRY_KIND.NORMAL;
    if (
      !CONTABILIDAD_MANUAL_ENTRY_KINDS.includes(
        value as ContabilidadJournalEntryKind,
      )
    ) {
      throw new BadRequestException(
        'Un asiento manual solo puede ser normal o de ajuste.',
      );
    }
    return value as ContabilidadJournalEntryKind;
  }

  private async assertOpenPeriod(applicationId: string, periodId: string) {
    const period = await this.periods.findPeriodById(applicationId, periodId);
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new BadRequestException('El periodo contable está cerrado.');
    }
    return period;
  }

  private assertEntryDateInPeriod(
    entryDate: string,
    year: number,
    month: number,
  ) {
    const date = parseDateOnly(entryDate);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('Fecha del asiento no válida.');
    }
    if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month) {
      throw new BadRequestException(
        'La fecha debe pertenecer al periodo seleccionado.',
      );
    }
  }

  private validateDraftLines(
    lines: CreateContabilidadJournalEntryInput['lines'],
  ) {
    if (!lines?.length)
      throw new BadRequestException('Debe registrar al menos una línea.');
    if (lines.length < 2)
      throw new BadRequestException('Un asiento requiere al menos dos líneas.');

    for (const line of lines) {
      if (!line.accountId)
        throw new BadRequestException('Cada línea debe tener una cuenta.');
      const debit = parsePenAmount(line.debit);
      const credit = parsePenAmount(line.credit);
      if (Number.isNaN(debit) || Number.isNaN(credit)) {
        throw new BadRequestException('Importe no válido en una línea.');
      }
      if (debit > 0 && credit > 0) {
        throw new BadRequestException(
          'Cada línea solo puede tener debe o haber.',
        );
      }
    }
  }

  async list(
    applicationSlug: string | undefined,
    filters: ListContabilidadJournalEntriesFilters,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const legalEntityId = await this.context.resolveLegalEntityId(
      applicationId,
      filters.legalEntityId,
    );
    const entries = await this.journal.list(applicationId, {
      ...filters,
      legalEntityId,
    });
    return { entries, ...this.labels() };
  }

  async getById(applicationSlug: string | undefined, id: string) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entry = await this.journal.findById(applicationId, id);
    if (!entry)
      throw new EntityNotFoundException('ContabilidadJournalEntry', id);
    return { entry, ...this.labels() };
  }

  async create(
    applicationSlug: string | undefined,
    body: CreateContabilidadJournalEntryInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    if (!body.periodId) throw new BadRequestException('Periodo obligatorio.');
    if (!body.entryDate) throw new BadRequestException('Fecha obligatoria.');
    if (!body.description?.trim())
      throw new BadRequestException('La glosa es obligatoria.');

    const period = await this.assertOpenPeriod(applicationId, body.periodId);
    this.assertEntryDateInPeriod(body.entryDate, period.year, period.month);
    this.validateDraftLines(body.lines);
    const entryKind = this.manualEntryKind(body.entryKind);

    try {
      return await this.journal.createDraft(
        applicationId,
        {
          periodId: body.periodId,
          entryDate: body.entryDate,
          description: body.description.trim(),
          lines: body.lines,
          entryKind,
        },
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async update(
    applicationSlug: string | undefined,
    id: string,
    body: UpdateContabilidadJournalEntryInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.journal.findById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadJournalEntry', id);
    if (existing.status !== CONTABILIDAD_JOURNAL_STATUS.DRAFT) {
      throw new BadRequestException(
        'Solo se pueden editar asientos en borrador.',
      );
    }

    const period = await this.periods.findPeriodById(
      applicationId,
      existing.periodId,
    );
    if (!period)
      throw new EntityNotFoundException(
        'ContabilidadPeriod',
        existing.periodId,
      );
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new BadRequestException('El periodo contable está cerrado.');
    }

    if (body.entryDate) {
      this.assertEntryDateInPeriod(body.entryDate, period.year, period.month);
    }
    if (body.description !== undefined && !body.description.trim()) {
      throw new BadRequestException('La glosa es obligatoria.');
    }
    if (body.lines) {
      this.validateDraftLines(body.lines);
    }
    const entryKind = body.entryKind
      ? this.manualEntryKind(body.entryKind)
      : undefined;

    try {
      return await this.journal.updateDraft(
        applicationId,
        id,
        {
          entryDate: body.entryDate,
          description: body.description?.trim(),
          lines: body.lines,
          entryKind,
        },
        userId,
      );
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async deleteDraft(
    applicationSlug: string | undefined,
    id: string,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.journal.findById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadJournalEntry', id);
    if (existing.status !== CONTABILIDAD_JOURNAL_STATUS.DRAFT) {
      throw new BadRequestException(
        'Solo se pueden eliminar asientos en borrador.',
      );
    }

    try {
      await this.journal.deleteDraft(applicationId, id, userId);
      return { ok: true };
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  async post(
    applicationSlug: string | undefined,
    id: string,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.journal.findById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadJournalEntry', id);

    const period = await this.periods.findPeriodById(
      applicationId,
      existing.periodId,
    );
    if (!period)
      throw new EntityNotFoundException(
        'ContabilidadPeriod',
        existing.periodId,
      );
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new BadRequestException('El periodo contable está cerrado.');
    }

    try {
      // El número correlativo y la auditoría se registran en la misma transacción.
      return await this.journal.post(applicationId, id, userId);
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }

  /**
   * Reversión manual desde el libro diario: crea un asiento espejo con su propia
   * fecha (por defecto la del original si su periodo sigue abierto, si no la de
   * hoy). No revierte reversiones, asientos de cierre/apertura ni asientos de
   * documentos (esos se deshacen anulando el documento).
   */
  async reverse(
    applicationSlug: string | undefined,
    id: string,
    userId?: string | null,
    options?: { reversalDate?: string | null; reason?: string | null },
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.journal.findById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadJournalEntry', id);

    if (options?.reversalDate) {
      const date = parseDateOnly(options.reversalDate);
      if (Number.isNaN(date.getTime()))
        throw new BadRequestException('Fecha de reversión no válida.');
    }

    try {
      return await this.journal.reverse(applicationId, id, userId, {
        origin: 'MANUAL',
        reversalDate: options?.reversalDate ?? null,
        reason: options?.reason ?? null,
      });
    } catch (error) {
      mapOperationError(error, this.persistenceErrors);
    }
  }
}
