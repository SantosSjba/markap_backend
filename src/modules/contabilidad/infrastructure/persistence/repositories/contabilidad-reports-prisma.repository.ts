import { parseDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { CONTABILIDAD_DOCUMENT_STATUS } from '../../../domain/constants/contabilidad-documents.defaults';
import {
  CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../../../domain/constants/contabilidad-journal.defaults';
import {
  CONTABILIDAD_TREASURY_MOVEMENT_TYPE,
  CONTABILIDAD_TREASURY_MOVEMENT_TYPE_LABELS,
  CONTABILIDAD_TREASURY_SOURCE_TYPE,
} from '../../../domain/constants/contabilidad-treasury.defaults';
import type {
  ContabilidadFinancialRepository,
  FinancialAnalysisDto,
  FinancialReportQuery,
} from '../../../domain/repositories/contabilidad-financial.repository';
import type {
  CashFlowTreasuryDto,
  ContabilidadDashboardActivityDto,
  ContabilidadDashboardDto,
  ContabilidadDashboardKpiDto,
  ContabilidadReportsRepository,
  TrialBalanceDto,
} from '../../../domain/repositories/contabilidad-reports.repository';
import type { ContabilidadTaxesRepository } from '../../../domain/repositories/contabilidad-taxes.repository';
import {
  formatPenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';

export class ContabilidadReportsPrismaRepository implements ContabilidadReportsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financial: ContabilidadFinancialRepository,
    private readonly taxes: ContabilidadTaxesRepository,
  ) {}

  /**
   * KPIs del inicio con la misma selección que los estados financieros
   * (periodo / acumulado / rango, comparativo y empresa): resultados de la
   * ventana y del año, y saldos al cierre de la ventana.
   */
  async getDashboard(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<ContabilidadDashboardDto> {
    const selection = await this.financial.resolveSelection(
      applicationId,
      query,
    );
    const { current, prior } = selection;
    const ytdFrom = `${current.dateTo.slice(0, 4)}-01-01`;
    const priorYtdFrom = prior ? `${prior.dateTo.slice(0, 4)}-01-01` : null;
    const entityQuery = { legalEntityId: selection.legalEntityId };
    const igvPeriodId =
      selection.scope === 'PERIOD' ? selection.periodId : null;

    const [
      windowIs,
      ytdIs,
      balances,
      priorBalances,
      igv,
      entryCounts,
      recentActivity,
    ] = await Promise.all([
      this.financial.incomeStatement(applicationId, {
        ...query,
        ...entityQuery,
      }),
      this.financial.incomeStatement(applicationId, {
        scope: 'RANGE',
        compare: 'NONE',
        ...entityQuery,
        dateFrom: ytdFrom,
        dateTo: current.dateTo,
      }),
      this.financial.keyBalances(
        applicationId,
        selection.legalEntityId,
        current.dateTo,
      ),
      prior
        ? this.financial.keyBalances(
            applicationId,
            selection.legalEntityId,
            prior.dateTo,
          )
        : Promise.resolve(null),
      // La liquidación de IGV es mensual: solo con alcance de un periodo.
      igvPeriodId
        ? this.taxes
            .getIgvSummary(applicationId, igvPeriodId, 0)
            .catch(() => null)
        : Promise.resolve(null),
      this.entryCounts(
        applicationId,
        selection.legalEntityId,
        current.dateFrom,
        current.dateTo,
      ),
      this.recentActivity(
        applicationId,
        selection.legalEntityId,
        current.dateFrom,
        current.dateTo,
      ),
    ]);
    const priorYtdIs =
      prior && priorYtdFrom
        ? await this.financial.incomeStatement(applicationId, {
            scope: 'RANGE',
            compare: 'NONE',
            ...entityQuery,
            dateFrom: priorYtdFrom,
            dateTo: prior.dateTo,
          })
        : null;

    const ratio = (b: typeof balances | null) =>
      b && b.currentLiabilities > 0.005
        ? roundPenAmount(b.currentAssets / b.currentLiabilities)
        : null;
    const currentRatio = ratio(balances);
    const priorRatio = ratio(priorBalances);
    const money = (n: number | null | undefined) =>
      n == null ? null : formatPenAmount(n);

    const kpis: ContabilidadDashboardKpiDto[] = [
      {
        key: 'net_income',
        label: 'Resultado del periodo',
        value: windowIs.netIncome,
        priorValue: windowIs.priorNetIncome,
        format: 'money',
        hint: current.label,
      },
      {
        key: 'net_income_ytd',
        label: 'Resultado acumulado del año',
        value: ytdIs.netIncome,
        priorValue: priorYtdIs?.netIncome ?? null,
        format: 'money',
        hint: ytdIs.selection.current.label,
      },
      {
        key: 'cash_bank',
        label: 'Caja y bancos',
        value: formatPenAmount(balances.cash),
        priorValue: money(priorBalances?.cash),
        format: 'money',
        hint: 'Saldo de la cuenta 10 al cierre',
      },
      {
        key: 'cxc',
        label: 'Cuentas por cobrar',
        value: formatPenAmount(balances.receivables),
        priorValue: money(priorBalances?.receivables),
        format: 'money',
        hint: 'Saldo de las cuentas 12 y 13',
      },
      {
        key: 'cxp',
        label: 'Cuentas por pagar',
        value: formatPenAmount(balances.payables),
        priorValue: money(priorBalances?.payables),
        format: 'money',
        hint: 'Saldo de las cuentas 42 y 43',
      },
      {
        key: 'inventories',
        label: 'Existencias',
        value: formatPenAmount(balances.inventories),
        priorValue: money(priorBalances?.inventories),
        format: 'money',
        hint: 'Saldo de las cuentas 20 a 29',
      },
      {
        key: 'liquidity',
        label: 'Liquidez corriente',
        value: currentRatio != null ? currentRatio.toFixed(2) : '—',
        priorValue: priorRatio != null ? priorRatio.toFixed(2) : null,
        format: 'text',
        hint: 'Activo corriente / Pasivo corriente',
      },
      {
        // Resultado de la liquidación mensual (PDT 621), no el saldo contable de
        // 40111/40112: por eso se rotula como «del periodo».
        key: 'igv_balance',
        label: 'IGV del periodo por pagar',
        value: !igv
          ? '—'
          : Number(igv.balanceToPay) > 0
            ? igv.balanceToPay
            : Number(igv.balanceInFavor) > 0
              ? `-${igv.balanceInFavor}`
              : '0.00',
        priorValue: null,
        format: igv ? 'money' : 'text',
        hint: !igvPeriodId
          ? 'Disponible al elegir un periodo mensual'
          : !igv
            ? 'No se pudo calcular la liquidación del periodo'
            : Number(igv.balanceInFavor) > 0
              ? 'Saldo a favor: pasa al mes siguiente'
              : 'Liquidación del mes (PDT 621)',
      },
      {
        key: 'total_assets',
        label: 'Total activo',
        value: formatPenAmount(balances.totalAssets),
        priorValue: money(priorBalances?.totalAssets),
        format: 'money',
      },
      {
        key: 'posted_entries',
        label: 'Asientos contabilizados',
        value: String(entryCounts.posted),
        priorValue: null,
        format: 'number',
        hint:
          entryCounts.draft > 0
            ? `${entryCounts.draft.toLocaleString('es-PE')} en borrador`
            : null,
      },
    ];

    return {
      selection,
      periodId: selection.periodId,
      legalEntityId: selection.legalEntityId,
      year: selection.year,
      month: selection.month,
      periodLabel: current.label,
      asOf: current.dateTo,
      priorAsOf: prior?.dateTo ?? null,
      kpis,
      recentActivity,
    };
  }

  async getTrialBalance(
    applicationId: string,
    query: FinancialReportQuery,
    costCenterId?: string | null,
  ): Promise<TrialBalanceDto> {
    const selection = await this.financial.resolveSelection(
      applicationId,
      query,
    );
    let costCenterLabel: string | null = null;
    if (costCenterId) {
      const cc = await this.prisma.contabilidadCostCenter.findFirst({
        where: { applicationId, id: costCenterId },
        select: { code: true, name: true },
      });
      if (!cc) throw new Error('Centro de costo no encontrado.');
      costCenterLabel = `${cc.code} — ${cc.name}`;
    }
    const tb = await this.financial.trialBalance(
      applicationId,
      selection.legalEntityId,
      selection.current.dateFrom,
      selection.current.dateTo,
      costCenterId ?? null,
    );
    const isAnalytical = Boolean(costCenterId);
    return {
      selection,
      periodId: selection.periodId,
      year: selection.year,
      month: selection.month,
      lines: tb.lines,
      totalDebit: tb.totalDebit,
      totalCredit: tb.totalCredit,
      isBalanced: isAnalytical
        ? null
        : Math.abs(Number(tb.totalDebit) - Number(tb.totalCredit)) < 0.01,
      isAnalytical,
      costCenterId: costCenterId ?? null,
      costCenterLabel,
    };
  }

  monthlyResults(
    applicationId: string,
    query: { legalEntityId?: string | null; year: number },
  ) {
    return this.financial.monthlyResults(applicationId, query);
  }

  getFinancialAnalysis(
    applicationId: string,
    query: FinancialReportQuery,
  ): Promise<FinancialAnalysisDto> {
    return this.financial.financialAnalysis(applicationId, query);
  }

  async getCashFlowTreasury(
    applicationId: string,
    periodId: string,
  ): Promise<CashFlowTreasuryDto> {
    const period = await this.requirePeriod(applicationId, periodId);
    const movements = await this.prisma.contabilidadTreasuryMovement.findMany({
      // Solo movimientos vigentes: los anulados ya tienen su asiento revertido.
      where: {
        applicationId,
        periodId,
        status: CONTABILIDAD_DOCUMENT_STATUS.ACTIVE,
      },
      select: { movementType: true, sourceType: true, amount: true },
    });

    const byType = new Map<string, { in: number; out: number }>();
    let cashIn = 0;
    let cashOut = 0;
    let bankIn = 0;
    let bankOut = 0;

    for (const m of movements) {
      const amt = Number(m.amount);
      const isIn =
        m.movementType === CONTABILIDAD_TREASURY_MOVEMENT_TYPE.IN ||
        m.movementType === CONTABILIDAD_TREASURY_MOVEMENT_TYPE.TRANSFER_IN;
      const bucket = byType.get(m.movementType) ?? { in: 0, out: 0 };
      if (isIn) bucket.in += amt;
      else bucket.out += amt;
      byType.set(m.movementType, bucket);

      if (m.sourceType === CONTABILIDAD_TREASURY_SOURCE_TYPE.CASH) {
        if (isIn) cashIn += amt;
        else cashOut += amt;
      } else {
        if (isIn) bankIn += amt;
        else bankOut += amt;
      }
    }

    let totalIn = 0;
    let totalOut = 0;
    const rows = [...byType.entries()].map(([movementType, v]) => {
      totalIn += v.in;
      totalOut += v.out;
      return {
        movementType,
        label:
          CONTABILIDAD_TREASURY_MOVEMENT_TYPE_LABELS[movementType] ??
          movementType,
        inAmount: formatPenAmount(v.in),
        outAmount: formatPenAmount(v.out),
        netAmount: formatPenAmount(roundPenAmount(v.in - v.out)),
      };
    });
    rows.sort((a, b) => a.label.localeCompare(b.label));

    return {
      periodId,
      year: period.year,
      month: period.month,
      rows,
      totalIn: formatPenAmount(roundPenAmount(totalIn)),
      totalOut: formatPenAmount(roundPenAmount(totalOut)),
      netChange: formatPenAmount(roundPenAmount(totalIn - totalOut)),
      cashIn: formatPenAmount(roundPenAmount(cashIn)),
      cashOut: formatPenAmount(roundPenAmount(cashOut)),
      bankIn: formatPenAmount(roundPenAmount(bankIn)),
      bankOut: formatPenAmount(roundPenAmount(bankOut)),
    };
  }

  private async requirePeriod(applicationId: string, periodId: string) {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
      select: { year: true, month: true, legalEntityId: true },
    });
    if (!period) throw new Error('Periodo contable no encontrado.');
    return period;
  }

  private entryWindowWhere(
    applicationId: string,
    legalEntityId: string,
    dateFrom: string,
    dateTo: string,
  ) {
    return {
      applicationId,
      legalEntityId,
      entryDate: {
        gte: parseDateOnly(dateFrom),
        lte: parseDateOnly(dateTo),
      },
    };
  }

  private async entryCounts(
    applicationId: string,
    legalEntityId: string,
    dateFrom: string,
    dateTo: string,
  ) {
    const where = this.entryWindowWhere(
      applicationId,
      legalEntityId,
      dateFrom,
      dateTo,
    );
    const [posted, draft] = await Promise.all([
      this.prisma.contabilidadJournalEntry.count({
        where: {
          ...where,
          status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
        },
      }),
      this.prisma.contabilidadJournalEntry.count({
        where: { ...where, status: CONTABILIDAD_JOURNAL_STATUS.DRAFT },
      }),
    ]);
    return { posted, draft };
  }

  private async recentActivity(
    applicationId: string,
    legalEntityId: string,
    dateFrom: string,
    dateTo: string,
  ): Promise<ContabilidadDashboardActivityDto[]> {
    const entries = await this.prisma.contabilidadJournalEntry.findMany({
      where: {
        ...this.entryWindowWhere(
          applicationId,
          legalEntityId,
          dateFrom,
          dateTo,
        ),
        status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
      },
      orderBy: { postedAt: 'desc' },
      take: 8,
      select: {
        id: true,
        entryNumber: true,
        description: true,
        postedAt: true,
        totalDebit: true,
      },
    });

    return entries.map((e) => ({
      id: e.id,
      title: 'Asiento contabilizado',
      detail: `N° ${e.entryNumber} — ${e.description} (S/ ${formatPenAmount(Number(e.totalDebit))})`,
      occurredAt: (e.postedAt ?? new Date()).toISOString(),
      tone: 'primary' as const,
    }));
  }
}
