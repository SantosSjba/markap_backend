import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import type {
  VentasReportsDateRange,
  VentasReportsGranularity,
} from '../../../domain/entities/ventas-reports.entity';
import {
  AgentPerformanceRow,
  ConversionReport,
  FinancialFlowReport,
  SalesByPeriodRow,
} from '../../../domain/entities/ventas-reports.entity';
import type {
  AgentCommissionPayoutRow,
  VentasReportsRepository,
} from '../../../domain/repositories/ventas-reports.repository';
import { formatDateOnly } from '../../../../../shared/domain/utils/peru-date.util';
import { computeNetPayable } from '../../../../../shared/utils/sale-commission.util';
import {
  COMPANY_ACCOUNT_SUMMARY_SELECT,
  toCompanyAccountSummary,
} from '../../../../company-accounts/domain/company-account.catalog';
import { periodLabel } from '../mappers/ventas-reports-prisma.mapper';
import type { VentasSummaryGranularity } from '../../../domain/entities/ventas-reports-summary.types';
import {
  buildAgentsSummary,
  buildConversionSummary,
  buildFinancialSummary,
  buildSalesSummary,
} from './ventas-reports-summary.prisma';

const payoutCommissionSelect = {
  id: true,
  currency: true,
  agent: { select: { id: true, fullName: true } },
  closing: { select: { property: { select: { code: true } } } },
  saleProcess: { select: { code: true, property: { select: { code: true } } } },
} as const;

@Injectable()
export class VentasReportsPrismaRepository implements VentasReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getAgentCommissionPayouts(
    range: VentasReportsDateRange,
  ): Promise<AgentCommissionPayoutRow[]> {
    const paidAt = { gte: range.startDate, lte: range.endDate };
    const [parts, singles] = await Promise.all([
      this.prisma.saleCommissionPaymentPart.findMany({
        where: {
          status: 'PAID',
          paidAt,
          saleCommission: { applicationId: range.applicationId },
        },
        include: {
          paidFromAccount: { select: COMPANY_ACCOUNT_SUMMARY_SELECT },
          saleCommission: { select: payoutCommissionSelect },
        },
      }),
      // Comisiones sin cuotas: el pago es la comisión neta de deducibles
      this.prisma.saleCommission.findMany({
        where: {
          applicationId: range.applicationId,
          status: 'PAID',
          paidAt,
          paymentParts: { none: {} },
        },
        select: {
          ...payoutCommissionSelect,
          amount: true,
          paidAt: true,
          deductibles: { select: { amount: true } },
          paidFromAccount: { select: COMPANY_ACCOUNT_SUMMARY_SELECT },
        },
      }),
    ]);
    type Commission = {
      id: string;
      currency: string;
      agent: { id: string; fullName: string };
      closing: { property: { code: string } } | null;
      saleProcess: { code: string; property: { code: string } } | null;
    };
    const base = (c: Commission) => ({
      commissionId: c.id,
      currency: c.currency,
      agent: c.agent,
      propertyCode:
        c.closing?.property.code ?? c.saleProcess?.property.code ?? null,
      saleCode: c.saleProcess?.code ?? null,
    });
    const rows: AgentCommissionPayoutRow[] = [
      ...parts.map((p) => ({
        id: p.id,
        paidAt: formatDateOnly(p.paidAt!),
        amount: Number(p.amount),
        label: p.label?.trim() || `Cuota ${p.partNumber}`,
        account: toCompanyAccountSummary(p.paidFromAccount),
        ...base(p.saleCommission),
      })),
      ...singles.map((c) => ({
        id: c.id,
        paidAt: formatDateOnly(c.paidAt!),
        amount: computeNetPayable(
          Number(c.amount),
          c.deductibles.map((d) => ({ amount: Number(d.amount) })),
        ),
        label: 'Pago único',
        account: toCompanyAccountSummary(c.paidFromAccount),
        ...base(c),
      })),
    ];
    return rows.sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  }

  async getSalesByPeriod(
    range: VentasReportsDateRange,
    granularity: VentasReportsGranularity,
  ): Promise<SalesByPeriodRow[]> {
    const rows = await this.prisma.saleClosing.findMany({
      where: {
        applicationId: range.applicationId,
        closedAt: { gte: range.startDate, lte: range.endDate },
      },
      select: { closedAt: true, finalPrice: true },
      orderBy: { closedAt: 'asc' },
    });

    const map = new Map<
      string,
      { closingsCount: number; totalAmount: number }
    >();
    for (const r of rows) {
      const key = periodLabel(r.closedAt, granularity);
      const cur = map.get(key) ?? { closingsCount: 0, totalAmount: 0 };
      cur.closingsCount += 1;
      cur.totalAmount += r.finalPrice;
      map.set(key, cur);
    }

    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([period, v]) =>
          new SalesByPeriodRow(
            period,
            v.closingsCount,
            Math.round(v.totalAmount * 100) / 100,
          ),
      );
  }

  async getAgentPerformance(
    range: VentasReportsDateRange,
  ): Promise<AgentPerformanceRow[]> {
    const grouped = await this.prisma.saleClosing.groupBy({
      by: ['agentId'],
      where: {
        applicationId: range.applicationId,
        closedAt: { gte: range.startDate, lte: range.endDate },
        agentId: { not: null },
      },
      _count: { _all: true },
      _sum: { finalPrice: true },
    });

    const agentIds = grouped
      .map((g) => g.agentId)
      .filter((id): id is string => id != null);
    if (agentIds.length === 0) return [];

    const agents = await this.prisma.agent.findMany({
      where: { id: { in: agentIds } },
      select: { id: true, fullName: true },
    });
    const nameById = new Map(agents.map((a) => [a.id, a.fullName]));

    const commByAgent = await this.prisma.saleCommission.groupBy({
      by: ['agentId'],
      where: {
        applicationId: range.applicationId,
        closing: {
          closedAt: { gte: range.startDate, lte: range.endDate },
        },
      },
      _sum: { amount: true },
    });
    const commissionSum = new Map(
      commByAgent.map((c) => [c.agentId, c._sum.amount ?? 0]),
    );

    return grouped
      .filter((g) => g.agentId)
      .map(
        (g) =>
          new AgentPerformanceRow(
            g.agentId as string,
            nameById.get(g.agentId as string) ?? '—',
            g._count._all,
            Math.round((g._sum.finalPrice ?? 0) * 100) / 100,
            Math.round((commissionSum.get(g.agentId as string) ?? 0) * 100) /
              100,
          ),
      )
      .sort((a, b) => b.totalSales - a.totalSales);
  }

  async getConversion(
    range: VentasReportsDateRange,
  ): Promise<ConversionReport> {
    const applicationId = range.applicationId;

    const [
      opportunitiesCreated,
      opportunitiesWon,
      opportunitiesLost,
      separationsCreated,
      closingsCount,
      stageGroups,
    ] = await Promise.all([
      this.prisma.saleProcess.count({
        where: {
          applicationId,
          deletedAt: null,
          createdAt: { gte: range.startDate, lte: range.endDate },
        },
      }),
      this.prisma.saleProcess.count({
        where: {
          applicationId,
          deletedAt: null,
          status: 'WON',
          closedAt: { gte: range.startDate, lte: range.endDate },
        },
      }),
      this.prisma.saleProcess.count({
        where: {
          applicationId,
          deletedAt: null,
          status: 'LOST',
          closedAt: { gte: range.startDate, lte: range.endDate },
        },
      }),
      this.prisma.saleSeparation.count({
        where: {
          applicationId,
          createdAt: { gte: range.startDate, lte: range.endDate },
        },
      }),
      this.prisma.saleClosing.count({
        where: {
          applicationId,
          closedAt: { gte: range.startDate, lte: range.endDate },
        },
      }),
      this.prisma.saleProcess.groupBy({
        by: ['pipelineStage'],
        where: { applicationId, deletedAt: null, status: 'ACTIVE' },
        _count: { _all: true },
      }),
    ]);

    const activePipelineByStage: Record<string, number> = {};
    for (const s of stageGroups) {
      activePipelineByStage[s.pipelineStage] = s._count._all;
    }

    const conversionRatePercent =
      opportunitiesCreated > 0
        ? Math.round((opportunitiesWon / opportunitiesCreated) * 10000) / 100
        : 0;

    return new ConversionReport(
      opportunitiesCreated,
      opportunitiesWon,
      opportunitiesLost,
      separationsCreated,
      closingsCount,
      conversionRatePercent,
      activePipelineByStage,
    );
  }

  async getFinancialFlow(
    range: VentasReportsDateRange,
  ): Promise<FinancialFlowReport> {
    const applicationId = range.applicationId;

    const [collectedAgg, pendingAgg, docsAgg, commGroups] = await Promise.all([
      this.prisma.saleBuyerPayment.aggregate({
        where: {
          status: 'PAID',
          paidAt: { gte: range.startDate, lte: range.endDate },
          closing: { applicationId },
        },
        _sum: { amount: true },
      }),
      this.prisma.saleBuyerPayment.aggregate({
        where: {
          status: 'PENDING',
          closing: { applicationId },
        },
        _sum: { amount: true },
      }),
      this.prisma.saleDocumentationCost.aggregate({
        where: {
          applicationId,
          expenseDate: { gte: range.startDate, lte: range.endDate },
        },
        _sum: { amount: true },
      }),
      this.prisma.saleCommission.groupBy({
        by: ['status'],
        where: {
          applicationId,
          closing: {
            closedAt: { gte: range.startDate, lte: range.endDate },
          },
        },
        _sum: { amount: true },
      }),
    ]);

    const buyerPaymentsCollected = collectedAgg._sum.amount ?? 0;
    const buyerPaymentsPending = pendingAgg._sum.amount ?? 0;
    const documentationCostsTotal = docsAgg._sum.amount ?? 0;

    let commissionsPaidAmount = 0;
    let commissionsPendingAmount = 0;
    for (const g of commGroups) {
      const amt = g._sum.amount ?? 0;
      if (g.status === 'PAID') commissionsPaidAmount += amt;
      else commissionsPendingAmount += amt;
    }

    commissionsPaidAmount = Math.round(commissionsPaidAmount * 100) / 100;
    commissionsPendingAmount = Math.round(commissionsPendingAmount * 100) / 100;

    const estimatedNetAfterCosts =
      Math.round(
        (buyerPaymentsCollected -
          documentationCostsTotal -
          commissionsPaidAmount) *
          100,
      ) / 100;

    return new FinancialFlowReport(
      Math.round(buyerPaymentsCollected * 100) / 100,
      Math.round(buyerPaymentsPending * 100) / 100,
      Math.round(documentationCostsTotal * 100) / 100,
      commissionsPaidAmount,
      commissionsPendingAmount,
      estimatedNetAfterCosts,
    );
  }

  getSalesSummary(
    range: VentasReportsDateRange,
    granularity: VentasSummaryGranularity,
  ) {
    return buildSalesSummary(this.prisma, range, granularity);
  }

  getAgentsSummary(range: VentasReportsDateRange) {
    return buildAgentsSummary(this.prisma, range);
  }

  getConversionSummary(
    range: VentasReportsDateRange,
    granularity: VentasSummaryGranularity,
  ) {
    return buildConversionSummary(this.prisma, range, granularity);
  }

  getFinancialSummary(
    range: VentasReportsDateRange,
    granularity: VentasSummaryGranularity,
  ) {
    return buildFinancialSummary(this.prisma, range, granularity);
  }
}
