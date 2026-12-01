import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import {
  Atomic,
  PrismaService,
} from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import {
  CONTABILIDAD_AUDIT_ACTION,
  CONTABILIDAD_AUDIT_ENTITY_TYPE,
} from '../../../domain/constants/contabilidad-audit.defaults';
import {
  CONTABILIDAD_CLOSING_ENTRY_KINDS,
  CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES,
  CONTABILIDAD_JOURNAL_ENTRY_KIND,
  CONTABILIDAD_JOURNAL_SOURCE_TYPE,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../../../domain/constants/contabilidad-journal.defaults';
import {
  CONTABILIDAD_ACCOUNTS,
  CONTABILIDAD_FX_MONETARY_PREFIXES,
} from '../../../domain/constants/contabilidad-pcge-accounts';
import {
  CONTABILIDAD_CLOSING_CHECK_IDS,
  CONTABILIDAD_PERIOD_STATUS,
  CONTABILIDAD_REOPEN_REASON_MIN_LENGTH,
  contabilidadPeriodLabel,
  contabilidadPeriodLastDay,
} from '../../../domain/constants/contabilidad-period.defaults';
import { CONTABILIDAD_RECONCILIATION_STATUS } from '../../../domain/constants/contabilidad-treasury.defaults';
import type { ContabilidadAuditRepository } from '../../../domain/repositories/contabilidad-audit.repository';
import { CONTABILIDAD_AUDIT_REPOSITORY } from '../../../domain/repositories/contabilidad-audit.repository';
import type {
  ClosePeriodOptions,
  ClosePeriodResultDto,
  ClosingChecklistItemDto,
  ClosingJournalEntryRefDto,
  ClosingPreviewDto,
  ContabilidadClosingRepository,
  FxRevaluationLineDto,
  FxRevaluationPostResultDto,
  FxRevaluationPreviewDto,
  ReopenPeriodResultDto,
} from '../../../domain/repositories/contabilidad-closing.repository';
import type {
  ContabilidadJournalRepository,
  ContabilidadJournalLineInput,
} from '../../../domain/repositories/contabilidad-journal.repository';
import { CONTABILIDAD_JOURNAL_REPOSITORY } from '../../../domain/repositories/contabilidad-journal.repository';
import type { ContabilidadPeriodRepository } from '../../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../../domain/repositories/contabilidad-period.repository';
import {
  computeAnnualClosingPlan,
  formatClosingAmount,
  pluralize,
  laterClosedPeriods,
  sequentialClosingCheck,
  type AnnualClosingPlan,
  type ClosingAccountBalance,
  type ClosingPeriodState,
} from '../../../domain/utils/contabilidad-closing.util';
import {
  buildFxRevaluationJournalLines,
  computeFxRevaluation,
  type FxAccountBalance,
  type FxRevaluationResult,
} from '../../../domain/utils/contabilidad-fx-revaluation.util';
import {
  formatPenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';
import {
  CONTABILIDAD_RATE_NATURE,
  FUNCTIONAL_CURRENCY,
} from '../../../domain/utils/contabilidad-multicurrency.util';
import { resolveExchangeRate } from '../helpers/contabilidad-exchange-rate.resolver';

interface PeriodRow {
  id: string;
  applicationId: string;
  legalEntityId: string;
  year: number;
  month: number;
  status: string;
  closedAt: Date | null;
  reopenedAt: Date | null;
  reopenReason: string | null;
}

interface FxComputation {
  closingDate: string;
  result: FxRevaluationResult;
  rateDates: Map<string, string>;
  accountNames: Map<string, string>;
  missingRates: string[];
}

const RATE_SIDE_LABELS = { BUY: 'Compra', SELL: 'Venta' } as const;

const periodSelect = {
  id: true,
  applicationId: true,
  legalEntityId: true,
  year: true,
  month: true,
  status: true,
  closedAt: true,
  reopenedAt: true,
  reopenReason: true,
} satisfies Prisma.ContabilidadPeriodSelect;

@Injectable()
export class ContabilidadClosingPrismaRepository implements ContabilidadClosingRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTABILIDAD_JOURNAL_REPOSITORY)
    private readonly journal: ContabilidadJournalRepository,
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    @Inject(CONTABILIDAD_AUDIT_REPOSITORY)
    private readonly audit: ContabilidadAuditRepository,
  ) {}

  // -------------------------------------------------------------------------
  // Vista previa (sin efectos)
  // -------------------------------------------------------------------------

  async getClosingPreview(
    applicationId: string,
    periodId: string,
  ): Promise<ClosingPreviewDto> {
    const period = await this.requirePeriod(applicationId, periodId);
    const checklist: ClosingChecklistItemDto[] = [];
    const isOpen = period.status === CONTABILIDAD_PERIOD_STATUS.OPEN;

    checklist.push({
      id: CONTABILIDAD_CLOSING_CHECK_IDS.PERIOD_OPEN,
      label: 'Periodo abierto',
      status: isOpen ? 'ok' : 'error',
      message: isOpen
        ? 'El periodo permite cierre.'
        : 'El periodo ya está cerrado.',
    });

    const states = await this.entityPeriodStates(
      applicationId,
      period.legalEntityId,
    );
    const sequence = sequentialClosingCheck(states, period);
    checklist.push({
      id: CONTABILIDAD_CLOSING_CHECK_IDS.SEQUENTIAL_ORDER,
      label: 'Cierre en orden',
      status: sequence.blocking.length ? 'error' : 'ok',
      message: sequence.blocking.length
        ? `Cierre primero: ${sequence.blocking.map((p) => contabilidadPeriodLabel(p.year, p.month)).join(', ')} (tiene${sequence.blocking.length === 1 ? '' : 'n'} asientos).${sequence.emptyEarlier.length ? ` Los ${sequence.emptyEarlier.length === 1 ? 'mes anterior vacío se cerrará' : `${sequence.emptyEarlier.length} meses anteriores vacíos se cerrarán`} automáticamente después.` : ''}`
        : sequence.autoClose.length
          ? sequence.autoClose.length === 1
            ? 'El mes anterior sin asientos se cerrará también.'
            : `Los ${sequence.autoClose.length} meses anteriores sin asientos se cerrarán también.`
          : 'Los periodos anteriores están cerrados.',
    });

    const draftCount = await this.prisma.contabilidadJournalEntry.count({
      where: {
        applicationId,
        periodId,
        status: CONTABILIDAD_JOURNAL_STATUS.DRAFT,
      },
    });
    checklist.push({
      id: CONTABILIDAD_CLOSING_CHECK_IDS.NO_DRAFT_ENTRIES,
      label: 'Asientos en borrador',
      status: draftCount === 0 ? 'ok' : 'error',
      message:
        draftCount === 0
          ? 'No hay asientos en borrador.'
          : `${pluralize(draftCount, 'asiento en borrador debe', 'asientos en borrador deben')} publicarse o eliminarse.`,
    });

    const unbalancedCount = await this.countUnbalanced(applicationId, periodId);
    checklist.push({
      id: CONTABILIDAD_CLOSING_CHECK_IDS.NO_UNBALANCED,
      label: 'Asientos balanceados',
      status: unbalancedCount === 0 ? 'ok' : 'error',
      message:
        unbalancedCount === 0
          ? 'Todos los asientos publicados están balanceados.'
          : `${pluralize(unbalancedCount, 'asiento publicado', 'asientos publicados')} con debe distinto del haber.`,
    });

    const trial = await this.prisma.contabilidadJournalEntryLine.aggregate({
      where: {
        journalEntry: {
          applicationId,
          periodId,
          status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
        },
      },
      _sum: { debit: true, credit: true },
    });
    const trialDebit = Number(trial._sum.debit ?? 0);
    const trialCredit = Number(trial._sum.credit ?? 0);
    const trialOk = Math.abs(trialDebit - trialCredit) < 0.005;
    checklist.push({
      id: CONTABILIDAD_CLOSING_CHECK_IDS.TRIAL_BALANCE,
      label: 'Balance de comprobación',
      status: trialOk ? 'ok' : 'error',
      message: trialOk
        ? `Debe y haber cuadran (${formatClosingAmount(trialDebit)}).`
        : `Descuadre: debe ${formatClosingAmount(trialDebit)} y haber ${formatClosingAmount(trialCredit)}.`,
    });

    const openRecons = await this.prisma.contabilidadBankReconciliation.count({
      where: {
        applicationId,
        periodId,
        status: CONTABILIDAD_RECONCILIATION_STATUS.OPEN,
      },
    });
    checklist.push({
      id: CONTABILIDAD_CLOSING_CHECK_IDS.BANK_RECONCILIATION,
      label: 'Conciliaciones bancarias',
      status: openRecons === 0 ? 'ok' : 'warning',
      message:
        openRecons === 0
          ? 'No hay conciliaciones bancarias abiertas.'
          : `${pluralize(openRecons, 'conciliación bancaria sigue abierta', 'conciliaciones bancarias siguen abiertas')} (recomendado cerrarlas).`,
    });

    const fx = await this.computeFx(applicationId, period);
    const fxPreview = this.toFxPreview(period.id, fx);
    checklist.push({
      id: CONTABILIDAD_CLOSING_CHECK_IDS.FX_REVALUATION,
      label: 'Diferencia de cambio',
      status:
        fx.missingRates.length || fx.result.lines.length ? 'warning' : 'ok',
      message: fx.missingRates.length
        ? `Falta el tipo de cambio de ${fx.missingRates.join(', ')} para actualizar los saldos en moneda extranjera.`
        : fx.result.lines.length
          ? `Hay diferencia de cambio sin registrar (neto ${formatClosingAmount(Number(fxPreview.netDifference))}). Regístrela antes de cerrar o marque la opción al cerrar.`
          : 'Los saldos en moneda extranjera están actualizados.',
    });

    let annualClosingPreview: ClosingPreviewDto['annualClosingPreview'] = null;
    const isAnnualClose = period.month === 12;
    if (isAnnualClose) {
      try {
        const plan = await this.buildAnnualPlan(applicationId, period);
        const nextJanuary = await this.prisma.contabilidadPeriod.findFirst({
          where: {
            applicationId,
            legalEntityId: period.legalEntityId,
            year: period.year + 1,
            month: 1,
          },
          select: { status: true },
        });
        if (nextJanuary?.status === CONTABILIDAD_PERIOD_STATUS.CLOSED) {
          throw new Error(
            `Enero ${period.year + 1} está cerrado: no se puede registrar el asiento de apertura.`,
          );
        }
        annualClosingPreview = {
          netIncome: formatPenAmount(plan.netIncome),
          entries: plan.entries.map((e) => ({
            kind: e.kind,
            description: e.description,
            lineCount: e.lines.length,
          })),
        };
        checklist.push({
          id: CONTABILIDAD_CLOSING_CHECK_IDS.ANNUAL_CLOSE,
          label: 'Cierre del ejercicio',
          status: 'ok',
          message: plan.entries.length
            ? `Se registrarán ${pluralize(plan.entries.length, 'asiento', 'asientos')} de cierre y apertura (resultado ${formatClosingAmount(plan.netIncome)}).`
            : 'No hay saldos que cerrar en el ejercicio.',
        });
      } catch (error) {
        checklist.push({
          id: CONTABILIDAD_CLOSING_CHECK_IDS.ANNUAL_CLOSE,
          label: 'Cierre del ejercicio',
          status: 'error',
          message:
            error instanceof Error
              ? error.message
              : 'No se pudo preparar el cierre del ejercicio.',
        });
      }
    }

    return {
      periodId: period.id,
      legalEntityId: period.legalEntityId,
      year: period.year,
      month: period.month,
      label: contabilidadPeriodLabel(period.year, period.month),
      periodStatus: period.status,
      canClose: isOpen && checklist.every((c) => c.status !== 'error'),
      isAnnualClose,
      checklist,
      autoClosePeriods: sequence.autoClose.map((p) => ({
        id: p.id,
        label: contabilidadPeriodLabel(p.year, p.month),
      })),
      blockingPeriods: sequence.blocking.map((p) => ({
        id: p.id,
        label: contabilidadPeriodLabel(p.year, p.month),
      })),
      pendingAutoClosePeriods: sequence.blocking.length
        ? sequence.emptyEarlier.map((p) => ({
            id: p.id,
            label: contabilidadPeriodLabel(p.year, p.month),
          }))
        : [],
      fxRevaluation: fxPreview,
      annualClosingPreview,
    };
  }

  async previewFxRevaluation(
    applicationId: string,
    periodId: string,
  ): Promise<FxRevaluationPreviewDto> {
    const period = await this.requirePeriod(applicationId, periodId);
    return this.toFxPreview(
      period.id,
      await this.computeFx(applicationId, period),
    );
  }

  // -------------------------------------------------------------------------
  // Operaciones
  // -------------------------------------------------------------------------

  @Atomic()
  async postFxRevaluation(
    applicationId: string,
    periodId: string,
    userId?: string | null,
  ): Promise<FxRevaluationPostResultDto> {
    const period = await this.lockAndRequirePeriod(applicationId, periodId);
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.OPEN)
      throw new Error('El periodo contable está cerrado.');
    return this.postFxRevaluationLocked(applicationId, period, userId ?? null);
  }

  @Atomic()
  async closePeriod(
    applicationId: string,
    periodId: string,
    options: ClosePeriodOptions,
  ): Promise<ClosePeriodResultDto> {
    const userId = options.userId ?? null;
    const period = await this.lockAndRequirePeriod(applicationId, periodId);
    const label = contabilidadPeriodLabel(period.year, period.month);
    if (period.status === CONTABILIDAD_PERIOD_STATUS.CLOSED)
      throw new Error('El periodo ya está cerrado.');

    const states = await this.entityPeriodStates(
      applicationId,
      period.legalEntityId,
    );
    const sequence = sequentialClosingCheck(states, period);
    if (sequence.blocking.length) {
      throw new Error(
        `Cierre primero los periodos anteriores: ${sequence.blocking.map((p) => contabilidadPeriodLabel(p.year, p.month)).join(', ')}.`,
      );
    }
    const drafts = await this.prisma.contabilidadJournalEntry.count({
      where: {
        applicationId,
        periodId,
        status: CONTABILIDAD_JOURNAL_STATUS.DRAFT,
      },
    });
    if (drafts > 0) {
      throw new Error(
        `Hay ${drafts} asiento(s) en borrador: publíquelos o elimínelos antes de cerrar.`,
      );
    }
    if ((await this.countUnbalanced(applicationId, periodId)) > 0) {
      throw new Error('Hay asientos publicados que no cuadran.');
    }

    const fxRevaluation = options.revalueFx
      ? await this.postFxRevaluationLocked(applicationId, period, userId)
      : null;

    let annualClosing: ClosePeriodResultDto['annualClosing'] = null;
    if (period.month === 12) {
      annualClosing = await this.postAnnualClosing(
        applicationId,
        period,
        userId,
      );
    }

    const now = new Date();
    for (const earlier of sequence.autoClose) {
      await this.prisma.contabilidadPeriod.update({
        where: { id: earlier.id },
        data: {
          status: CONTABILIDAD_PERIOD_STATUS.CLOSED,
          closedAt: now,
          closedBy: userId,
          updatedBy: userId,
        },
      });
      await this.audit.create({
        applicationId,
        legalEntityId: period.legalEntityId,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.PERIOD,
        entityId: earlier.id,
        action: CONTABILIDAD_AUDIT_ACTION.PERIOD_CLOSE,
        userId,
        summary: `${contabilidadPeriodLabel(earlier.year, earlier.month)} cerrado sin asientos (cierre de ${label})`,
        payload: { year: earlier.year, month: earlier.month, automatic: true },
      });
    }

    const closed = await this.prisma.contabilidadPeriod.update({
      where: { id: period.id },
      data: {
        status: CONTABILIDAD_PERIOD_STATUS.CLOSED,
        closedAt: now,
        closedBy: userId,
        updatedBy: userId,
      },
    });

    await this.audit.create({
      applicationId,
      legalEntityId: period.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.PERIOD,
      entityId: period.id,
      action: annualClosing
        ? CONTABILIDAD_AUDIT_ACTION.PERIOD_ANNUAL_CLOSE
        : CONTABILIDAD_AUDIT_ACTION.PERIOD_CLOSE,
      userId,
      summary: annualClosing
        ? `Cierre del ejercicio ${period.year} (${label})`
        : `${label} cerrado`,
      payload: {
        year: period.year,
        month: period.month,
        autoClosedPeriodIds: sequence.autoClose.map((p) => p.id),
        fxRevaluationEntryId: fxRevaluation?.journalEntryId ?? null,
        annualClosingEntryIds:
          annualClosing?.entries.map((e) => e.journalEntryId) ?? [],
        netIncome: annualClosing?.netIncome ?? null,
      },
    });

    return {
      periodId: closed.id,
      label,
      status: closed.status,
      closedAt: closed.closedAt?.toISOString() ?? null,
      autoClosedPeriods: sequence.autoClose.map((p) => ({
        id: p.id,
        label: contabilidadPeriodLabel(p.year, p.month),
      })),
      fxRevaluation,
      annualClosing,
    };
  }

  @Atomic()
  async reopenPeriod(
    applicationId: string,
    periodId: string,
    reason: string,
    userId?: string | null,
  ): Promise<ReopenPeriodResultDto> {
    const motive = reason?.trim() ?? '';
    if (motive.length < CONTABILIDAD_REOPEN_REASON_MIN_LENGTH) {
      throw new Error(
        `Indique el motivo de la reapertura (mínimo ${CONTABILIDAD_REOPEN_REASON_MIN_LENGTH} caracteres).`,
      );
    }
    const period = await this.lockAndRequirePeriod(applicationId, periodId);
    const label = contabilidadPeriodLabel(period.year, period.month);
    if (period.status !== CONTABILIDAD_PERIOD_STATUS.CLOSED)
      throw new Error('El periodo ya está abierto.');

    const states = await this.entityPeriodStates(
      applicationId,
      period.legalEntityId,
    );
    const later = laterClosedPeriods(states, period);
    if (later.length) {
      throw new Error(
        `No se puede reabrir ${label}: primero reabra ${later
          .reverse()
          .map((p) => contabilidadPeriodLabel(p.year, p.month))
          .join(', ')}.`,
      );
    }

    const reopened = await this.prisma.contabilidadPeriod.update({
      where: { id: period.id },
      data: {
        status: CONTABILIDAD_PERIOD_STATUS.OPEN,
        closedAt: null,
        closedBy: null,
        reopenedAt: new Date(),
        reopenedBy: userId ?? null,
        reopenReason: motive,
        updatedBy: userId ?? null,
      },
    });

    // Diciembre: deshacer el cierre del ejercicio y la apertura del siguiente.
    const reversedEntries: ClosingJournalEntryRefDto[] = [];
    if (period.month === 12) {
      const closingEntries =
        await this.prisma.contabilidadJournalEntry.findMany({
          where: {
            applicationId,
            legalEntityId: period.legalEntityId,
            status: CONTABILIDAD_JOURNAL_STATUS.POSTED,
            entryKind: { in: [...CONTABILIDAD_CLOSING_ENTRY_KINDS] },
            sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PERIOD_CLOSING,
            sourceId: period.id,
          },
          orderBy: [{ entryDate: 'desc' }, { entryNumber: 'desc' }],
          select: { id: true, entryDate: true },
        });
      for (const entry of closingEntries) {
        const reversal = await this.journal.reverse(
          applicationId,
          entry.id,
          userId ?? null,
          {
            origin: 'CLOSING',
            reversalDate: formatDateOnly(entry.entryDate),
            reason: `Reapertura de ${label}`,
          },
        );
        reversedEntries.push({
          journalEntryId: reversal.id,
          entryNumber: reversal.entryNumber,
          entryKind: reversal.entryKind,
          description: reversal.description,
          periodId: reversal.periodId,
        });
      }
    }

    await this.audit.create({
      applicationId,
      legalEntityId: period.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.PERIOD,
      entityId: period.id,
      action: CONTABILIDAD_AUDIT_ACTION.PERIOD_REOPEN,
      userId: userId ?? null,
      summary: `${label} reabierto: ${motive}`,
      payload: {
        year: period.year,
        month: period.month,
        reason: motive,
        reversedEntryIds: reversedEntries.map((e) => e.journalEntryId),
      },
    });

    return {
      periodId: reopened.id,
      label,
      status: reopened.status,
      reopenedAt: reopened.reopenedAt?.toISOString() ?? null,
      reopenReason: reopened.reopenReason,
      reversedEntries,
    };
  }

  // -------------------------------------------------------------------------
  // Cierre anual
  // -------------------------------------------------------------------------

  private async postAnnualClosing(
    applicationId: string,
    period: PeriodRow,
    userId: string | null,
  ): Promise<NonNullable<ClosePeriodResultDto['annualClosing']>> {
    const plan = await this.buildAnnualPlan(applicationId, period);
    const entries: ClosingJournalEntryRefDto[] = [];
    if (!plan.entries.length) {
      return { netIncome: formatPenAmount(plan.netIncome), entries };
    }

    const codes = new Set(
      plan.entries.flatMap((e) => e.lines.map((l) => l.accountCode)),
    );
    const accounts = await this.prisma.contabilidadAccount.findMany({
      where: { applicationId, code: { in: [...codes] } },
      select: { id: true, code: true, isActive: true, isMovement: true },
    });
    const idByCode = new Map(accounts.map((a) => [a.code, a]));
    const missing = [...codes].filter((code) => {
      const account = idByCode.get(code);
      return !account || !account.isActive || !account.isMovement;
    });
    if (missing.length) {
      throw new Error(
        `Faltan cuentas de movimiento para el cierre del ejercicio: ${missing.sort().join(', ')}. Impórtelas desde el catálogo PCGE.`,
      );
    }

    const closingDate = contabilidadPeriodLastDay(period.year, 12);
    const openingDate = `${period.year + 1}-01-01`;
    let openingPeriodId: string | null = null;

    for (const entry of plan.entries) {
      let targetPeriodId = period.id;
      let entryDate = closingDate;
      if (entry.kind === 'APERTURA') {
        if (!openingPeriodId) {
          await this.periods.ensureYearPeriods(
            applicationId,
            period.legalEntityId,
            period.year + 1,
          );
          const january = await this.periods.findPeriodForDate(
            applicationId,
            period.legalEntityId,
            openingDate,
          );
          if (!january)
            throw new Error('No se pudo crear el periodo de enero.');
          if (january.status !== CONTABILIDAD_PERIOD_STATUS.OPEN) {
            throw new Error(
              `${january.label} está cerrado: no se puede registrar el asiento de apertura.`,
            );
          }
          openingPeriodId = january.id;
        }
        targetPeriodId = openingPeriodId;
        entryDate = openingDate;
      }

      const lines: ContabilidadJournalLineInput[] = entry.lines.map((l) => ({
        accountId: idByCode.get(l.accountCode)!.id,
        debit: l.debit || undefined,
        credit: l.credit || undefined,
        description: l.description,
      }));
      const posted = await this.journal.createAndPost(
        applicationId,
        {
          periodId: targetPeriodId,
          entryDate,
          description: entry.description,
          lines,
          entryKind: entry.kind,
          sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.PERIOD_CLOSING,
          sourceId: period.id,
        },
        userId,
      );
      entries.push({
        journalEntryId: posted.id,
        entryNumber: posted.entryNumber,
        entryKind: posted.entryKind,
        description: posted.description,
        periodId: posted.periodId,
      });
    }

    return { netIncome: formatPenAmount(plan.netIncome), entries };
  }

  private async buildAnnualPlan(
    applicationId: string,
    period: PeriodRow,
  ): Promise<AnnualClosingPlan> {
    const entityPeriods = await this.prisma.contabilidadPeriod.findMany({
      where: {
        applicationId,
        legalEntityId: period.legalEntityId,
        year: { lte: period.year },
      },
      select: { id: true, year: true },
    });
    const yearIds = entityPeriods
      .filter((p) => p.year === period.year)
      .map((p) => p.id);
    const throughIds = entityPeriods.map((p) => p.id);

    const yearBalances = await this.balancesByAccount(applicationId, yearIds);
    const cumulative = await this.balancesByAccount(applicationId, throughIds);

    const resultBalances: ClosingAccountBalance[] = [];
    for (const b of yearBalances) {
      if (/^[6-9]/.test(b.code)) resultBalances.push(b);
    }
    const balanceSheetBalances: ClosingAccountBalance[] = [];
    for (const b of cumulative) {
      if (/^[1-5]/.test(b.code)) balanceSheetBalances.push(b);
    }

    return computeAnnualClosingPlan({
      year: period.year,
      resultBalances,
      balanceSheetBalances,
    });
  }

  /**
   * Saldos (debe − haber) por cuenta de los periodos indicados, contando los
   * asientos contabilizados y los reversados (el espejo anula al original).
   */
  private async balancesByAccount(
    applicationId: string,
    periodIds: string[],
  ): Promise<ClosingAccountBalance[]> {
    if (!periodIds.length) return [];
    const grouped = await this.prisma.contabilidadJournalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        journalEntry: {
          applicationId,
          periodId: { in: periodIds },
          status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
        },
      },
      _sum: { debit: true, credit: true },
    });
    if (!grouped.length) return [];
    const accounts = await this.prisma.contabilidadAccount.findMany({
      where: { applicationId, id: { in: grouped.map((g) => g.accountId) } },
      select: {
        id: true,
        code: true,
        accountType: true,
        analyticalDestinationCode: true,
      },
    });
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const result: ClosingAccountBalance[] = [];
    for (const g of grouped) {
      const account = byId.get(g.accountId);
      if (!account) continue;
      result.push({
        code: account.code,
        accountType: account.accountType,
        balance: roundPenAmount(
          Number(g._sum.debit ?? 0) - Number(g._sum.credit ?? 0),
        ),
        analyticalDestinationCode: account.analyticalDestinationCode,
      });
    }
    return result;
  }

  // -------------------------------------------------------------------------
  // Diferencia de cambio
  // -------------------------------------------------------------------------

  private async postFxRevaluationLocked(
    applicationId: string,
    period: PeriodRow,
    userId: string | null,
  ): Promise<FxRevaluationPostResultDto> {
    const fx = await this.computeFx(applicationId, period);
    if (fx.missingRates.length) {
      throw new Error(
        `Registre el tipo de cambio de ${fx.missingRates.join(', ')} antes de calcular la diferencia de cambio.`,
      );
    }
    const preview = this.toFxPreview(period.id, fx);
    if (!fx.result.lines.length) {
      return { ...preview, journalEntryId: null, entryNumber: null };
    }

    const [gain, loss] = await Promise.all([
      this.requireMovementAccount(applicationId, CONTABILIDAD_ACCOUNTS.FX_GAIN),
      this.requireMovementAccount(applicationId, CONTABILIDAD_ACCOUNTS.FX_LOSS),
    ]);
    const lines = buildFxRevaluationJournalLines(fx.result, gain, loss);
    const posted = await this.journal.createAndPost(
      applicationId,
      {
        periodId: period.id,
        entryDate: fx.closingDate,
        description: `Diferencia de cambio al cierre de ${contabilidadPeriodLabel(period.year, period.month)}`,
        lines,
        entryKind: CONTABILIDAD_JOURNAL_ENTRY_KIND.DIFERENCIA_CAMBIO,
        sourceType: CONTABILIDAD_JOURNAL_SOURCE_TYPE.FX_REVALUATION,
        sourceId: period.id,
      },
      userId,
    );
    await this.audit.create({
      applicationId,
      legalEntityId: period.legalEntityId,
      entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.PERIOD,
      entityId: period.id,
      action: CONTABILIDAD_AUDIT_ACTION.FX_REVALUATION,
      userId,
      summary: `Diferencia de cambio ${contabilidadPeriodLabel(period.year, period.month)}: ganancia S/ ${preview.totalGain}, pérdida S/ ${preview.totalLoss}`,
      payload: {
        journalEntryId: posted.id,
        entryNumber: posted.entryNumber,
        totalGain: preview.totalGain,
        totalLoss: preview.totalLoss,
        lines: preview.lines.map((l) => ({
          accountCode: l.accountCode,
          currencyCode: l.currencyCode,
          rate: l.rate,
          difference: l.difference,
        })),
      },
    });
    return {
      ...preview,
      journalEntryId: posted.id,
      entryNumber: posted.entryNumber,
    };
  }

  private async computeFx(
    applicationId: string,
    period: PeriodRow,
  ): Promise<FxComputation> {
    const closingDate = contabilidadPeriodLastDay(period.year, period.month);
    const throughPeriods = await this.prisma.contabilidadPeriod.findMany({
      where: {
        applicationId,
        legalEntityId: period.legalEntityId,
        OR: [
          { year: { lt: period.year } },
          { year: period.year, month: { lte: period.month } },
        ],
      },
      select: { id: true },
    });
    const lines = throughPeriods.length
      ? await this.prisma.contabilidadJournalEntryLine.findMany({
          where: {
            foreignCurrency: { not: null },
            NOT: { foreignCurrency: FUNCTIONAL_CURRENCY },
            account: {
              applicationId,
              OR: CONTABILIDAD_FX_MONETARY_PREFIXES.map((prefix) => ({
                code: { startsWith: prefix },
              })),
            },
            journalEntry: {
              applicationId,
              periodId: { in: throughPeriods.map((p) => p.id) },
              status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
            },
          },
          select: {
            accountId: true,
            debit: true,
            credit: true,
            foreignCurrency: true,
            foreignAmount: true,
            account: { select: { code: true, name: true, accountType: true } },
          },
        })
      : [];

    const balances = new Map<string, FxAccountBalance>();
    const accountNames = new Map<string, string>();
    for (const line of lines) {
      const currency = line.foreignCurrency!;
      const key = `${line.accountId}:${currency}`;
      const debit = Number(line.debit);
      const credit = Number(line.credit);
      const foreign = Number(line.foreignAmount ?? 0);
      const signedForeign = debit > 0 ? foreign : credit > 0 ? -foreign : 0;
      const current = balances.get(key) ?? {
        accountId: line.accountId,
        accountCode: line.account.code,
        accountType: line.account.accountType,
        currencyCode: currency,
        foreignBalance: 0,
        bookBalancePen: 0,
      };
      current.foreignBalance = roundPenAmount(
        current.foreignBalance + signedForeign,
      );
      current.bookBalancePen = roundPenAmount(
        current.bookBalancePen + debit - credit,
      );
      balances.set(key, current);
      accountNames.set(line.accountId, line.account.name);
    }

    const currencies = [
      ...new Set([...balances.values()].map((b) => b.currencyCode)),
    ].sort();
    const rates = new Map<string, { buyRate: number; sellRate: number }>();
    const rateDates = new Map<string, string>();
    const missingRates: string[] = [];
    for (const currency of currencies) {
      try {
        const resolved = await resolveExchangeRate(
          this.prisma,
          applicationId,
          currency,
          closingDate,
          CONTABILIDAD_RATE_NATURE.ASSET,
        );
        rates.set(currency, {
          buyRate: resolved.buyRate,
          sellRate: resolved.sellRate,
        });
        rateDates.set(currency, resolved.rateDate);
      } catch {
        missingRates.push(currency);
      }
    }

    const computable = [...balances.values()].filter((b) =>
      rates.has(b.currencyCode),
    );
    const result = computeFxRevaluation(
      computable.sort((a, b) =>
        `${a.accountCode}${a.currencyCode}`.localeCompare(
          `${b.accountCode}${b.currencyCode}`,
        ),
      ),
      rates,
    );
    return { closingDate, result, rateDates, accountNames, missingRates };
  }

  private toFxPreview(
    periodId: string,
    fx: FxComputation,
  ): FxRevaluationPreviewDto {
    const lines: FxRevaluationLineDto[] = fx.result.lines.map((l) => ({
      accountId: l.accountId,
      accountCode: l.accountCode,
      accountName: fx.accountNames.get(l.accountId) ?? '',
      currencyCode: l.currencyCode,
      foreignBalance: formatPenAmount(l.foreignBalance),
      bookBalance: formatPenAmount(l.bookBalancePen),
      rateSide: l.rateSide,
      rateSideLabel: RATE_SIDE_LABELS[l.rateSide],
      rate: l.rate.toFixed(3),
      rateDate: fx.rateDates.get(l.currencyCode) ?? fx.closingDate,
      revaluedBalance: formatPenAmount(l.revaluedBalancePen),
      difference: formatPenAmount(l.difference),
    }));
    return {
      periodId,
      closingDate: fx.closingDate,
      lines,
      totalGain: formatPenAmount(fx.result.totalGain),
      totalLoss: formatPenAmount(fx.result.totalLoss),
      netDifference: formatPenAmount(fx.result.totalGain - fx.result.totalLoss),
      missingRates: fx.missingRates,
    };
  }

  // -------------------------------------------------------------------------
  // Utilidades
  // -------------------------------------------------------------------------

  private async requireMovementAccount(
    applicationId: string,
    code: string,
  ): Promise<string> {
    const account = await this.prisma.contabilidadAccount.findFirst({
      where: { applicationId, code, isActive: true, isMovement: true },
      select: { id: true },
    });
    if (!account) {
      throw new Error(
        `Falta la cuenta ${code} en el plan de cuentas. Impórtela desde el catálogo PCGE.`,
      );
    }
    return account.id;
  }

  private async countUnbalanced(
    applicationId: string,
    periodId: string,
  ): Promise<number> {
    const posted = await this.prisma.contabilidadJournalEntry.findMany({
      where: {
        applicationId,
        periodId,
        status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
      },
      select: { totalDebit: true, totalCredit: true },
    });
    return posted.filter(
      (e) => Math.abs(Number(e.totalDebit) - Number(e.totalCredit)) >= 0.005,
    ).length;
  }

  private async entityPeriodStates(
    applicationId: string,
    legalEntityId: string,
  ): Promise<ClosingPeriodState[]> {
    const rows = await this.prisma.contabilidadPeriod.findMany({
      where: { applicationId, legalEntityId },
      select: {
        id: true,
        year: true,
        month: true,
        status: true,
        _count: { select: { journalEntries: true } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      year: r.year,
      month: r.month,
      status: r.status,
      entryCount: r._count.journalEntries,
    }));
  }

  private async requirePeriod(
    applicationId: string,
    periodId: string,
  ): Promise<PeriodRow> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
      select: periodSelect,
    });
    if (!period) throw new Error('Periodo contable no encontrado.');
    return period;
  }

  /** Bloquea el periodo (FOR UPDATE) hasta el final de la transacción. */
  private async lockAndRequirePeriod(
    applicationId: string,
    periodId: string,
  ): Promise<PeriodRow> {
    await // eslint-disable-next-line no-restricted-properties -- Bloqueo transaccional; no modifica filas.
    this.prisma
      .$queryRaw`SELECT id FROM contabilidad_periods WHERE id = ${periodId} FOR UPDATE`;
    return this.requirePeriod(applicationId, periodId);
  }
}
