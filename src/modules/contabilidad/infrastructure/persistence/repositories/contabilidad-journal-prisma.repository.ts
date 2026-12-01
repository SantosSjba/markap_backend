import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  formatDateOnly,
  parseDateOnly,
  todayDateOnlyLima,
} from '../../../../../shared/domain/utils/peru-date.util';
import {
  Atomic,
  PrismaService,
} from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_AUDIT_ACTION,
  CONTABILIDAD_AUDIT_ENTITY_TYPE,
} from '../../../domain/constants/contabilidad-audit.defaults';
import {
  CONTABILIDAD_JOURNAL_ENTRY_KIND,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_PERIOD_STATUS } from '../../../domain/constants/contabilidad-period.defaults';
import type { ContabilidadAuditRepository } from '../../../domain/repositories/contabilidad-audit.repository';
import { CONTABILIDAD_AUDIT_REPOSITORY } from '../../../domain/repositories/contabilidad-audit.repository';
import type {
  ContabilidadJournalEntryDetailDto,
  ContabilidadJournalEntryListItemDto,
  ContabilidadJournalLineInput,
  ContabilidadJournalRepository,
  CreateContabilidadJournalEntryInput,
  ListContabilidadJournalEntriesFilters,
  ReverseContabilidadJournalEntryOptions,
  UpdateContabilidadJournalEntryInput,
} from '../../../domain/repositories/contabilidad-journal.repository';
import {
  amountsBalanced,
  parsePenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';
import {
  journalReversalViolation,
  resolveReversalDate,
  reversalDateViolation,
} from '../../../domain/utils/contabilidad-journal-rules.util';
import {
  convertForeignToPen,
  FUNCTIONAL_CURRENCY,
  normalizeCurrencyCode,
  parseExchangeRate,
  rateNatureForAccountType,
} from '../../../domain/utils/contabilidad-multicurrency.util';
import { resolveExchangeRate } from '../helpers/contabilidad-exchange-rate.resolver';
import {
  ContabilidadJournalPrismaMapper,
  journalLinkedSourceCount,
  journalLinkedSources,
} from '../mappers/contabilidad-journal-prisma.mapper';

const lineInclude = {
  account: { select: { code: true, name: true } },
  costCenter: { select: { code: true, name: true } },
} as const;

const detailInclude = {
  lines: { orderBy: { lineNumber: 'asc' as const }, include: lineInclude },
  _count: { select: { lines: true, ...journalLinkedSourceCount } },
  reversalOf: { select: { id: true, entryNumber: true } },
  reversals: {
    select: { id: true, entryNumber: true, entryDate: true, status: true },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
  },
} as const;

interface NormalizedLine {
  accountId: string;
  debit: number;
  credit: number;
  foreignCurrency: string | null;
  foreignAmount: number | null;
  exchangeRate: number | null;
  costCenterId: string | null;
  auxiliaryRuc: string | null;
  auxiliaryDoc: string | null;
  description: string | null;
}

const VALID_ENTRY_KINDS = new Set<string>(
  Object.values(CONTABILIDAD_JOURNAL_ENTRY_KIND),
);

@Injectable()
export class ContabilidadJournalPrismaRepository implements ContabilidadJournalRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTABILIDAD_AUDIT_REPOSITORY)
    private readonly audit: ContabilidadAuditRepository,
  ) {}

  async list(
    applicationId: string,
    filters: ListContabilidadJournalEntriesFilters,
  ): Promise<ContabilidadJournalEntryListItemDto[]> {
    const where: Prisma.ContabilidadJournalEntryWhereInput = { applicationId };

    if (filters.legalEntityId) where.legalEntityId = filters.legalEntityId;
    if (filters.periodId) where.periodId = filters.periodId;
    if (filters.status) where.status = filters.status;
    if (filters.entryKind) where.entryKind = filters.entryKind;

    if (filters.dateFrom || filters.dateTo) {
      where.entryDate = {};
      if (filters.dateFrom) where.entryDate.gte = new Date(filters.dateFrom);
      if (filters.dateTo) where.entryDate.lte = new Date(filters.dateTo);
    }

    const q = filters.search?.trim();
    if (q) {
      const asNumber = Number(q);
      if (Number.isInteger(asNumber) && asNumber > 0) {
        where.OR = [
          { description: { contains: q, mode: 'insensitive' } },
          { entryNumber: asNumber },
        ];
      } else {
        where.description = { contains: q, mode: 'insensitive' };
      }
    }

    if (filters.accountId) {
      where.lines = { some: { accountId: filters.accountId } };
    }
    if (filters.costCenterId) {
      where.lines = { some: { costCenterId: filters.costCenterId } };
    }

    const rows = await this.prisma.contabilidadJournalEntry.findMany({
      where,
      include: { _count: { select: { lines: true } } },
      orderBy: [{ entryDate: 'desc' }, { entryNumber: 'desc' }],
    });

    return rows.map((row) => ContabilidadJournalPrismaMapper.toListItem(row));
  }

  async findById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadJournalEntryDetailDto | null> {
    const row = await this.prisma.contabilidadJournalEntry.findFirst({
      where: { applicationId, id },
      include: detailInclude,
    });
    return row ? ContabilidadJournalPrismaMapper.toDetail(row) : null;
  }

  @Atomic()
  async createDraft(
    applicationId: string,
    input: CreateContabilidadJournalEntryInput,
    createdBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto> {
    const normalized = await this.normalizeLines(
      applicationId,
      input.lines,
      input.entryDate,
    );
    const totals = this.computeTotals(normalized);
    const legalEntityId = await this.resolvePeriodLegalEntityId(
      applicationId,
      input.periodId,
    );
    const entryDate = this.parseEntryDate(input.entryDate);

    const row = await this.prisma.contabilidadJournalEntry.create({
      data: {
        applicationId,
        legalEntityId,
        periodId: input.periodId,
        // Los borradores no consumen correlativo: se numera al contabilizar.
        entryNumber: 0,
        entryDate,
        description: input.description.trim(),
        status: CONTABILIDAD_JOURNAL_STATUS.DRAFT,
        entryKind: this.entryKind(input.entryKind),
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        totalDebit: totals.debit,
        totalCredit: totals.credit,
        createdBy: createdBy ?? null,
        lines: { create: this.lineCreates(normalized) },
      },
      include: detailInclude,
    });

    await this.audit.create({
      applicationId,
      legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_ENTRY,
      entityId: row.id,
      action: CONTABILIDAD_AUDIT_ACTION.JOURNAL_CREATE,
      userId: createdBy ?? null,
      summary: `Borrador registrado: ${row.description}`,
      payload: {
        entryDate: formatDateOnly(row.entryDate),
        totalDebit: totals.debit,
        totalCredit: totals.credit,
      },
    });

    return ContabilidadJournalPrismaMapper.toDetail(row);
  }

  @Atomic()
  async updateDraft(
    applicationId: string,
    id: string,
    input: UpdateContabilidadJournalEntryInput,
    updatedBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto> {
    await this.lockEntry(id);
    const existing = await this.prisma.contabilidadJournalEntry.findFirst({
      where: { applicationId, id },
    });
    if (!existing) throw new Error('Asiento contable no encontrado.');
    if (existing.status !== CONTABILIDAD_JOURNAL_STATUS.DRAFT) {
      throw new Error('Solo se pueden editar asientos en borrador.');
    }

    const normalized = input.lines
      ? await this.normalizeLines(
          applicationId,
          input.lines,
          input.entryDate ?? formatDateOnly(existing.entryDate),
        )
      : null;
    const totals = normalized ? this.computeTotals(normalized) : null;

    if (normalized) {
      await this.prisma.contabilidadJournalEntryLine.deleteMany({
        where: { journalEntryId: id },
      });
    }

    const row = await this.prisma.contabilidadJournalEntry.update({
      where: { id },
      data: {
        entryDate: input.entryDate
          ? this.parseEntryDate(input.entryDate)
          : undefined,
        description: input.description?.trim(),
        entryKind: input.entryKind
          ? this.entryKind(input.entryKind)
          : undefined,
        totalDebit: totals ? totals.debit : undefined,
        totalCredit: totals ? totals.credit : undefined,
        updatedBy: updatedBy ?? undefined,
        lines: normalized
          ? { create: this.lineCreates(normalized) }
          : undefined,
      },
      include: detailInclude,
    });

    await this.audit.create({
      applicationId,
      legalEntityId: existing.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_ENTRY,
      entityId: id,
      action: CONTABILIDAD_AUDIT_ACTION.JOURNAL_UPDATE,
      userId: updatedBy ?? null,
      summary: `Borrador actualizado: ${row.description}`,
      payload: {
        totalDebit: Number(row.totalDebit),
        totalCredit: Number(row.totalCredit),
      },
    });

    return ContabilidadJournalPrismaMapper.toDetail(row);
  }

  @Atomic()
  async deleteDraft(
    applicationId: string,
    id: string,
    deletedBy?: string | null,
  ): Promise<void> {
    await this.lockEntry(id);
    const existing = await this.prisma.contabilidadJournalEntry.findFirst({
      where: { applicationId, id },
    });
    if (!existing) throw new Error('Asiento contable no encontrado.');
    if (existing.status !== CONTABILIDAD_JOURNAL_STATUS.DRAFT) {
      throw new Error('Solo se pueden eliminar asientos en borrador.');
    }
    await this.prisma.contabilidadJournalEntry.delete({ where: { id } });
    await this.audit.create({
      applicationId,
      legalEntityId: existing.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_ENTRY,
      entityId: id,
      action: CONTABILIDAD_AUDIT_ACTION.JOURNAL_DELETE,
      userId: deletedBy ?? null,
      summary: `Borrador eliminado: ${existing.description}`,
      payload: { entryDate: formatDateOnly(existing.entryDate) },
    });
  }

  @Atomic()
  async post(
    applicationId: string,
    id: string,
    postedBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT p.id FROM contabilidad_periods p JOIN contabilidad_journal_entries e ON e.period_id = p.id WHERE e.id = ${id} FOR SHARE OF p`;
    await this.lockEntry(id);
    const existing = await this.prisma.contabilidadJournalEntry.findFirst({
      where: { applicationId, id },
      include: { lines: true, period: true },
    });
    if (!existing) throw new Error('Asiento contable no encontrado.');
    if (existing.status !== CONTABILIDAD_JOURNAL_STATUS.DRAFT) {
      throw new Error('Solo se pueden contabilizar asientos en borrador.');
    }
    if (existing.period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new Error('El periodo contable está cerrado.');
    }
    if (existing.lines.length < 2)
      throw new Error('El asiento necesita al menos dos líneas.');

    const totalDebit = roundPenAmount(Number(existing.totalDebit));
    const totalCredit = roundPenAmount(Number(existing.totalCredit));
    if (!amountsBalanced(totalDebit, totalCredit) || totalDebit <= 0) {
      throw new Error(
        'El asiento no cuadra: el total del debe y del haber deben ser iguales.',
      );
    }

    const entryNumber = await this.nextEntryNumber(
      existing.legalEntityId,
      existing.periodId,
    );

    const row = await this.prisma.contabilidadJournalEntry.update({
      where: { id },
      data: {
        entryNumber,
        status: CONTABILIDAD_JOURNAL_STATUS.POSTED,
        postedBy: postedBy ?? null,
        postedAt: new Date(),
      },
      include: detailInclude,
    });

    await this.markAccountsWithMovements(
      applicationId,
      existing.lines.map((line) => line.accountId),
    );
    await this.audit.create({
      applicationId,
      legalEntityId: existing.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_ENTRY,
      entityId: id,
      action: CONTABILIDAD_AUDIT_ACTION.JOURNAL_POST,
      userId: postedBy ?? null,
      summary: `Asiento N° ${entryNumber} publicado`,
      payload: {
        entryNumber,
        entryDate: formatDateOnly(existing.entryDate),
        totalDebit,
        totalCredit,
      },
    });

    return ContabilidadJournalPrismaMapper.toDetail(row);
  }

  @Atomic()
  async reverse(
    applicationId: string,
    id: string,
    postedBy?: string | null,
    options: ReverseContabilidadJournalEntryOptions = {},
  ): Promise<ContabilidadJournalEntryDetailDto> {
    await this.lockEntry(id);
    const original = await this.prisma.contabilidadJournalEntry.findFirst({
      where: { applicationId, id },
      include: {
        lines: { orderBy: { lineNumber: 'asc' } },
        period: true,
        _count: { select: journalLinkedSourceCount },
      },
    });
    if (!original) throw new Error('Asiento contable no encontrado.');

    const origin = options.origin ?? 'DOCUMENT';
    const violation = journalReversalViolation(
      {
        status: original.status,
        entryKind: original.entryKind,
        reversalOfId: original.reversalOfId,
        linkedSources: journalLinkedSources(original),
      },
      origin,
    );
    if (violation) throw new Error(violation);

    const originalDate = formatDateOnly(original.entryDate);
    const reversalDate = resolveReversalDate({
      requestedDate: options.reversalDate,
      originalDate,
      originalPeriodOpen:
        original.period.status === CONTABILIDAD_PERIOD_STATUS.OPEN,
      today: todayDateOnlyLima(),
    });
    const dateViolation = reversalDateViolation(reversalDate, originalDate);
    if (dateViolation) throw new Error(dateViolation);

    const parsedReversalDate = this.parseEntryDate(reversalDate);
    const targetPeriod = await this.prisma.contabilidadPeriod.findFirst({
      where: {
        applicationId,
        legalEntityId: original.legalEntityId,
        year: parsedReversalDate.getUTCFullYear(),
        month: parsedReversalDate.getUTCMonth() + 1,
      },
    });
    if (!targetPeriod) {
      throw new Error(
        'No existe el periodo contable de la fecha de reversión. Créelo antes de revertir.',
      );
    }
    await this.lockPeriod(targetPeriod.id);
    if (targetPeriod.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
      throw new Error(
        'El periodo de la fecha de reversión está cerrado. Indique una fecha de un periodo abierto.',
      );
    }

    const entryNumber = await this.nextEntryNumber(
      original.legalEntityId,
      targetPeriod.id,
    );

    await this.prisma.contabilidadJournalEntry.update({
      where: { id },
      data: { status: CONTABILIDAD_JOURNAL_STATUS.REVERSED },
    });

    const originalLabel =
      original.entryNumber > 0 ? `N° ${original.entryNumber}` : 'sin número';
    const reason = options.reason?.trim();
    const reversal = await this.prisma.contabilidadJournalEntry.create({
      data: {
        applicationId,
        legalEntityId: original.legalEntityId,
        periodId: targetPeriod.id,
        entryNumber,
        entryDate: parsedReversalDate,
        description: `Reversa de asiento ${originalLabel} — ${original.description}${reason ? ` (${reason})` : ''}`,
        status: CONTABILIDAD_JOURNAL_STATUS.POSTED,
        entryKind: CONTABILIDAD_JOURNAL_ENTRY_KIND.REVERSION,
        sourceType: original.sourceType,
        sourceId: original.sourceId,
        totalDebit: original.totalCredit,
        totalCredit: original.totalDebit,
        reversalOfId: original.id,
        createdBy: postedBy ?? null,
        postedBy: postedBy ?? null,
        postedAt: new Date(),
        lines: {
          create: original.lines.map((line, index) => ({
            lineNumber: index + 1,
            accountId: line.accountId,
            debit: line.credit,
            credit: line.debit,
            foreignCurrency: line.foreignCurrency,
            foreignAmount: line.foreignAmount,
            exchangeRate: line.exchangeRate,
            costCenterId: line.costCenterId,
            auxiliaryRuc: line.auxiliaryRuc,
            auxiliaryDoc: line.auxiliaryDoc,
            description: line.description
              ? `Reversa: ${line.description}`
              : 'Reversa',
          })),
        },
      },
      include: detailInclude,
    });

    await this.markAccountsWithMovements(
      applicationId,
      original.lines.map((line) => line.accountId),
    );
    await this.audit.create({
      applicationId,
      legalEntityId: original.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_ENTRY,
      entityId: id,
      action: CONTABILIDAD_AUDIT_ACTION.JOURNAL_REVERSE,
      userId: postedBy ?? null,
      summary: `Reversa del asiento ${originalLabel} con el asiento N° ${entryNumber}`,
      payload: {
        origin,
        originalEntryId: id,
        reversalEntryId: reversal.id,
        reversalEntryNumber: entryNumber,
        reversalDate,
        reversalPeriodId: targetPeriod.id,
        reason: reason ?? null,
      },
    });

    return ContabilidadJournalPrismaMapper.toDetail(reversal);
  }

  @Atomic()
  async createAndPost(
    applicationId: string,
    input: CreateContabilidadJournalEntryInput,
    postedBy?: string | null,
  ): Promise<ContabilidadJournalEntryDetailDto> {
    const normalized = await this.normalizeLines(
      applicationId,
      input.lines,
      input.entryDate,
    );
    if (normalized.length < 2)
      throw new Error('El asiento necesita al menos dos líneas.');
    const totals = this.computeTotals(normalized);
    if (!amountsBalanced(totals.debit, totals.credit) || totals.debit <= 0) {
      throw new Error(
        'El asiento no cuadra: el total del debe y del haber deben ser iguales.',
      );
    }

    await this.lockPeriod(input.periodId);
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: input.periodId },
    });
    if (!period) throw new Error('Periodo contable no encontrado.');
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN)
      throw new Error('El periodo contable está cerrado.');

    const entryNumber = await this.nextEntryNumber(
      period.legalEntityId,
      input.periodId,
    );
    const entryDate = this.parseEntryDate(input.entryDate);
    const entryKind = this.entryKind(input.entryKind);

    const row = await this.prisma.contabilidadJournalEntry.create({
      data: {
        applicationId,
        legalEntityId: period.legalEntityId,
        periodId: input.periodId,
        entryNumber,
        entryDate,
        description: input.description.trim(),
        status: CONTABILIDAD_JOURNAL_STATUS.POSTED,
        entryKind,
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        totalDebit: totals.debit,
        totalCredit: totals.credit,
        createdBy: postedBy ?? null,
        postedBy: postedBy ?? null,
        postedAt: new Date(),
        lines: { create: this.lineCreates(normalized) },
      },
      include: detailInclude,
    });

    await this.markAccountsWithMovements(
      applicationId,
      normalized.map((line) => line.accountId),
    );
    await this.audit.create({
      applicationId,
      legalEntityId: period.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.JOURNAL_ENTRY,
      entityId: row.id,
      action: CONTABILIDAD_AUDIT_ACTION.JOURNAL_AUTO_POST,
      userId: postedBy ?? null,
      summary: `Asiento N° ${entryNumber} generado: ${row.description}`,
      payload: {
        entryNumber,
        entryKind,
        sourceType: input.sourceType ?? null,
        sourceId: input.sourceId ?? null,
        entryDate: formatDateOnly(entryDate),
        totalDebit: totals.debit,
        totalCredit: totals.credit,
      },
    });

    return ContabilidadJournalPrismaMapper.toDetail(row);
  }

  private entryKind(value?: string | null): string {
    if (!value) return CONTABILIDAD_JOURNAL_ENTRY_KIND.NORMAL;
    if (!VALID_ENTRY_KINDS.has(value))
      throw new Error('Clase de asiento no válida.');
    return value;
  }

  private lineCreates(normalized: NormalizedLine[]) {
    return normalized.map((line, index) => ({
      lineNumber: index + 1,
      accountId: line.accountId,
      debit: line.debit,
      credit: line.credit,
      foreignCurrency: line.foreignCurrency,
      foreignAmount: line.foreignAmount,
      exchangeRate: line.exchangeRate,
      costCenterId: line.costCenterId,
      auxiliaryRuc: line.auxiliaryRuc,
      auxiliaryDoc: line.auxiliaryDoc,
      description: line.description,
    }));
  }

  private async markAccountsWithMovements(
    applicationId: string,
    accountIds: string[],
  ): Promise<void> {
    const unique = [...new Set(accountIds)];
    if (!unique.length) return;
    await this.prisma.contabilidadAccount.updateMany({
      where: { applicationId, id: { in: unique }, hasMovements: false },
      data: { hasMovements: true },
    });
  }

  private async resolvePeriodLegalEntityId(
    applicationId: string,
    periodId: string,
  ): Promise<string> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
      select: { legalEntityId: true },
    });
    if (!period) throw new Error('Periodo contable no encontrado.');
    return period.legalEntityId;
  }

  /** Bloquea el asiento hasta el final de la transacción en curso. */
  private async lockEntry(id: string): Promise<void> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_journal_entries WHERE id = ${id} FOR UPDATE`;
  }

  /** Impide cerrar el periodo mientras se registra un asiento en él. */
  private async lockPeriod(periodId: string): Promise<void> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_periods WHERE id = ${periodId} FOR SHARE`;
  }

  /**
   * Siguiente correlativo del periodo. Debe llamarse dentro de una transacción:
   * el bloqueo consultivo serializa la numeración por entidad y periodo, y solo
   * los asientos contabilizados consumen número (sin huecos).
   */
  private async nextEntryNumber(
    legalEntityId: string,
    periodId: string,
  ): Promise<number> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional de lectura; no modifica filas.
    this.prisma
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`journal:${legalEntityId}:${periodId}`}))`;
    const last = await this.prisma.contabilidadJournalEntry.findFirst({
      where: { legalEntityId, periodId, entryNumber: { gt: 0 } },
      orderBy: { entryNumber: 'desc' },
      select: { entryNumber: true },
    });
    return (last?.entryNumber ?? 0) + 1;
  }

  private parseEntryDate(value: string): Date {
    const date = parseDateOnly(value);
    if (Number.isNaN(date.getTime()))
      throw new Error('Fecha del asiento no válida.');
    return date;
  }

  private computeTotals(lines: NormalizedLine[]) {
    const debit = roundPenAmount(
      lines.reduce((sum, line) => sum + line.debit, 0),
    );
    const credit = roundPenAmount(
      lines.reduce((sum, line) => sum + line.credit, 0),
    );
    return { debit, credit };
  }

  private async normalizeLines(
    applicationId: string,
    lines: ContabilidadJournalLineInput[],
    entryDate: string,
  ): Promise<NormalizedLine[]> {
    if (!lines?.length) throw new Error('Agrega al menos una línea.');

    const normalized: NormalizedLine[] = [];

    for (const line of lines) {
      let debit = parsePenAmount(line.debit);
      let credit = parsePenAmount(line.credit);
      if (Number.isNaN(debit) || Number.isNaN(credit)) {
        throw new Error('Importe no válido.');
      }
      if (debit > 0 && credit > 0)
        throw new Error('Una línea no puede tener debe y haber a la vez.');

      const account = await this.prisma.contabilidadAccount.findFirst({
        where: { applicationId, id: line.accountId },
      });
      if (!account || !account.isActive)
        throw new Error('Cuenta contable no encontrada.');
      if (!account.isMovement)
        throw new Error(
          `La cuenta ${account.code} es una cuenta título; use una subcuenta de movimiento.`,
        );

      if (line.costCenterId) {
        const cc = await this.prisma.contabilidadCostCenter.findFirst({
          where: { applicationId, id: line.costCenterId, isActive: true },
        });
        if (!cc) throw new Error('Centro de costo no encontrado.');
      }

      const foreignCurrencyInput = line.foreignCurrency?.trim()
        ? normalizeCurrencyCode(line.foreignCurrency)
        : null;
      const isForeign =
        !!foreignCurrencyInput && foreignCurrencyInput !== FUNCTIONAL_CURRENCY;
      const foreignAmountRaw =
        line.foreignAmount != null && line.foreignAmount !== ''
          ? parsePenAmount(line.foreignAmount)
          : 0;

      let storedForeignCurrency: string | null = null;
      let storedForeignAmount: number | null = null;
      let storedExchangeRate: number | null = null;

      if (isForeign && line.fxAdjustment) {
        // Ajuste por diferencia de cambio: solo soles, moneda sin importe.
        const rate = parseExchangeRate(line.exchangeRate);
        storedForeignCurrency = foreignCurrencyInput;
        storedForeignAmount = 0;
        storedExchangeRate = Number.isFinite(rate) ? rate : null;
      } else if (isForeign && foreignAmountRaw > 0) {
        let rate = parseExchangeRate(line.exchangeRate);
        if (!Number.isFinite(rate)) {
          const resolved = await resolveExchangeRate(
            this.prisma,
            applicationId,
            foreignCurrencyInput,
            entryDate,
            rateNatureForAccountType(account.accountType),
          );
          rate = resolved.rate;
        }
        const penFromForeign = convertForeignToPen(foreignAmountRaw, rate);
        if (debit > 0) {
          debit = penFromForeign;
        } else if (credit > 0) {
          credit = penFromForeign;
        } else {
          throw new Error(
            'Indique debe o haber para la línea en moneda extranjera',
          );
        }
        storedForeignCurrency = foreignCurrencyInput;
        storedForeignAmount = foreignAmountRaw;
        storedExchangeRate = rate;
      } else if (
        isForeign &&
        line.foreignAmount != null &&
        line.foreignAmount !== ''
      ) {
        throw new Error('Importe en moneda extranjera no válido');
      }

      normalized.push({
        accountId: line.accountId,
        debit,
        credit,
        foreignCurrency: storedForeignCurrency,
        foreignAmount: storedForeignAmount,
        exchangeRate: storedExchangeRate,
        costCenterId: line.costCenterId ?? null,
        auxiliaryRuc: line.auxiliaryRuc?.trim() || null,
        auxiliaryDoc: line.auxiliaryDoc?.trim() || null,
        description: line.description?.trim() || null,
      });
    }

    return normalized;
  }
}
