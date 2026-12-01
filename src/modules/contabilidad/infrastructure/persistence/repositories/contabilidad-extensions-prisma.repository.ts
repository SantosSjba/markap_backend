import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  formatDateOnly,
  parseDateOnly,
  toIsoDate,
} from '../../../../../shared/domain/utils/peru-date.util';
import { PrismaService } from '../../../../../shared/infrastructure/database/prisma/prisma.service';
import { accountBalanceFromTotals } from '../../../domain/constants/contabilidad-financial.defaults';
import {
  CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES,
  CONTABILIDAD_JOURNAL_STATUS,
} from '../../../domain/constants/contabilidad-journal.defaults';
import { CONTABILIDAD_ACCOUNT_TYPES } from '../../../domain/constants/contabilidad-pcge.defaults';
import { CONTABILIDAD_TAX_REGIMES } from '../../../domain/constants/contabilidad-config.defaults';
import {
  CONTABILIDAD_RENTA_ACCOUNT_CODE,
  CONTABILIDAD_RETENTION_TYPE,
  CONTABILIDAD_WITHHOLDING_DIRECTION,
} from '../../../domain/constants/contabilidad-taxes.defaults';
import type {
  ApplyJournalTemplateResultDto,
  ContabilidadElectronicDocumentLogDto,
  ContabilidadExchangeRateDto,
  ContabilidadExtensionsRepository,
  ContabilidadInventorySnapshotDto,
  ContabilidadJournalTemplateDto,
  CreateElectronicDocumentLogInput,
  CreateJournalTemplateInput,
  IncomeTaxDetailDto,
  IncomeTaxExportDto,
  IncomeTaxSummaryDto,
  ListElectronicDocumentLogsFilters,
  ListExchangeRatesFilters,
  ResolvedExchangeRateDto,
  UpdateJournalTemplateInput,
  UpsertExchangeRateInput,
  UpsertIncomeTaxPeriodInput,
} from '../../../domain/repositories/contabilidad-extensions.repository';
import type { ContabilidadFinancialRepository } from '../../../domain/repositories/contabilidad-financial.repository';
import { CONTABILIDAD_FINANCIAL_REPOSITORY } from '../../../domain/repositories/contabilidad-financial.repository';
import type { ContabilidadTaxParametersRepository } from '../../../domain/repositories/contabilidad-tax-parameters.repository';
import { CONTABILIDAD_TAX_PARAMETERS_REPOSITORY } from '../../../domain/repositories/contabilidad-tax-parameters.repository';
import {
  CONTABILIDAD_ADVANCE_METHOD,
  CONTABILIDAD_ADVANCE_METHOD_LABELS,
  computeAdjustmentsNet,
  computeAnnualIncomeTax,
  computeEstimatedIncomeTax,
  computeMonthlyAdvancePayment,
  computeNetTaxBalance,
  computeTaxableBase,
  resolveAppliedAdvancePayments,
} from '../../../domain/utils/contabilidad-income-tax.util';
import {
  normalizeTaxRegime,
  periodReferenceDate,
  taxParamsAt,
} from '../../../domain/utils/contabilidad-tax-params.util';
import {
  formatPenAmount,
  parsePenAmount,
  roundPenAmount,
} from '../../../domain/utils/contabilidad-journal-amounts';
import {
  CONTABILIDAD_RATE_NATURE,
  formatExchangeRate,
  normalizeExchangeRatePair,
  type ContabilidadRateNature,
} from '../../../domain/utils/contabilidad-multicurrency.util';
import {
  CONTABILIDAD_CPE_SOURCE_TYPE,
  CONTABILIDAD_CPE_STATUS_LABELS,
} from '../../../domain/constants/contabilidad-cpe.defaults';
import { resolveExchangeRate } from '../helpers/contabilidad-exchange-rate.resolver';

type ElectronicLogRow =
  Prisma.ContabilidadElectronicDocumentLogGetPayload<object>;

function mapElectronicLog(
  row: ElectronicLogRow,
  issueDate: string | null,
): ContabilidadElectronicDocumentLogDto {
  return {
    id: row.id,
    periodId: row.periodId,
    legalEntityId: row.legalEntityId,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    documentKind: row.documentKind,
    documentRef: row.documentRef,
    sunatStatus: row.sunatStatus,
    statusLabel:
      CONTABILIDAD_CPE_STATUS_LABELS[row.sunatStatus] ?? row.sunatStatus,
    sunatResponseCode: row.sunatResponseCode,
    sunatResponseMessage: row.sunatResponseMessage,
    isSimulated: row.isSimulated,
    ticket: row.ticket,
    issueDate,
    sendDeadline: row.sendDeadline ? toIsoDate(row.sendDeadline) : null,
    sentAt: row.sentAt?.toISOString() ?? null,
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    xmlHash: row.xmlHash,
    cdrReference: row.cdrReference,
    providerCode: row.providerCode,
    pdfUrl: row.pdfUrl,
    xmlUrl: row.xmlUrl,
    cdrUrl: row.cdrUrl,
    hasXml: Boolean(row.xmlContent),
    hasCdr: Boolean(row.cdrContent),
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const templateInclude = {
  lines: {
    orderBy: { lineNumber: 'asc' as const },
    include: {
      account: { select: { code: true, name: true } },
      costCenter: { select: { code: true } },
    },
  },
};

function mapTemplate(row: {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  lines: {
    id: string;
    lineNumber: number;
    accountId: string;
    defaultDebit: { toString(): string } | number;
    defaultCredit: { toString(): string } | number;
    costCenterId: string | null;
    description: string | null;
    account: { code: string; name: string };
    costCenter?: { code: string } | null;
  }[];
}): ContabilidadJournalTemplateDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lines: row.lines.map((line) => ({
      id: line.id,
      lineNumber: line.lineNumber,
      accountId: line.accountId,
      accountCode: line.account.code,
      accountName: line.account.name,
      defaultDebit: formatPenAmount(Number(line.defaultDebit)),
      defaultCredit: formatPenAmount(Number(line.defaultCredit)),
      costCenterId: line.costCenterId,
      costCenterCode: line.costCenter?.code ?? null,
      description: line.description,
    })),
  };
}

@Injectable()
export class ContabilidadExtensionsPrismaRepository implements ContabilidadExtensionsRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTABILIDAD_FINANCIAL_REPOSITORY)
    private readonly financial: ContabilidadFinancialRepository,
    @Inject(CONTABILIDAD_TAX_PARAMETERS_REPOSITORY)
    private readonly taxParameters: ContabilidadTaxParametersRepository,
  ) {}

  async listExchangeRates(
    applicationId: string,
    filters: ListExchangeRatesFilters,
  ): Promise<ContabilidadExchangeRateDto[]> {
    const rows = await this.prisma.contabilidadExchangeRate.findMany({
      where: {
        applicationId,
        ...(filters.currencyCode
          ? { currencyCode: filters.currencyCode.trim().toUpperCase() }
          : {}),
        ...(filters.dateFrom || filters.dateTo
          ? {
              rateDate: {
                ...(filters.dateFrom
                  ? { gte: parseDateOnly(filters.dateFrom) }
                  : {}),
                ...(filters.dateTo
                  ? { lte: parseDateOnly(filters.dateTo) }
                  : {}),
              },
            }
          : {}),
      },
      orderBy: [{ rateDate: 'desc' }, { currencyCode: 'asc' }],
    });

    return rows.map((row) => ({
      id: row.id,
      rateDate: toIsoDate(row.rateDate),
      currencyCode: row.currencyCode,
      buyRate: formatExchangeRate(Number(row.buyRate)),
      sellRate: formatExchangeRate(Number(row.sellRate)),
      source: row.source,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async upsertExchangeRate(
    applicationId: string,
    input: UpsertExchangeRateInput,
  ): Promise<ContabilidadExchangeRateDto> {
    const rateDate = parseDateOnly(input.rateDate);
    if (Number.isNaN(rateDate.getTime()))
      throw new Error('Fecha del tipo de cambio no válida.');
    const currencyCode = input.currencyCode.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currencyCode) || currencyCode === 'PEN')
      throw new Error('Moneda no válida: use un código ISO distinto de PEN.');
    // SBS: 3 decimales; compra ≤ venta y ambos > 0.
    const { buyRate, sellRate } = normalizeExchangeRatePair(
      input.buyRate,
      input.sellRate,
    );

    const row = await this.prisma.contabilidadExchangeRate.upsert({
      where: {
        applicationId_rateDate_currencyCode: {
          applicationId,
          rateDate,
          currencyCode,
        },
      },
      create: {
        applicationId,
        rateDate,
        currencyCode,
        buyRate,
        sellRate,
        source: input.source?.trim() || 'MANUAL',
      },
      update: {
        buyRate,
        sellRate,
        source: input.source?.trim() || 'MANUAL',
      },
    });

    return {
      id: row.id,
      rateDate: toIsoDate(row.rateDate),
      currencyCode: row.currencyCode,
      buyRate: formatExchangeRate(Number(row.buyRate)),
      sellRate: formatExchangeRate(Number(row.sellRate)),
      source: row.source,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async deleteExchangeRate(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadExchangeRateDto | null> {
    const row = await this.prisma.contabilidadExchangeRate.findFirst({
      where: { applicationId, id },
    });
    if (!row) return null;
    await this.prisma.contabilidadExchangeRate.delete({
      where: { id: row.id },
    });
    return {
      id: row.id,
      rateDate: toIsoDate(row.rateDate),
      currencyCode: row.currencyCode,
      buyRate: formatExchangeRate(Number(row.buyRate)),
      sellRate: formatExchangeRate(Number(row.sellRate)),
      source: row.source,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async resolveExchangeRate(
    applicationId: string,
    currencyCode: string,
    date: string,
    nature?: string,
  ): Promise<ResolvedExchangeRateDto> {
    const validNatures = Object.values(CONTABILIDAD_RATE_NATURE) as string[];
    if (nature && !validNatures.includes(nature))
      throw new Error('Naturaleza de la operación no válida.');
    const resolved = await resolveExchangeRate(
      this.prisma,
      applicationId,
      currencyCode,
      date,
      (nature as ContabilidadRateNature | undefined) ??
        CONTABILIDAD_RATE_NATURE.LIABILITY,
    );
    return {
      currencyCode: resolved.currencyCode,
      requestedDate: resolved.requestedDate,
      rateDate: resolved.rateDate,
      isFallback: resolved.isFallback,
      buyRate: formatExchangeRate(resolved.buyRate),
      sellRate: formatExchangeRate(resolved.sellRate),
      nature: resolved.nature,
      side: resolved.side,
      sideLabel: resolved.side === 'BUY' ? 'Compra' : 'Venta',
      rate: formatExchangeRate(resolved.rate),
    };
  }

  async listJournalTemplates(
    applicationId: string,
  ): Promise<ContabilidadJournalTemplateDto[]> {
    const rows = await this.prisma.contabilidadJournalTemplate.findMany({
      where: { applicationId },
      include: templateInclude,
      orderBy: [{ name: 'asc' }],
    });
    return rows.map(mapTemplate);
  }

  async findJournalTemplateById(
    applicationId: string,
    id: string,
  ): Promise<ContabilidadJournalTemplateDto | null> {
    const row = await this.prisma.contabilidadJournalTemplate.findFirst({
      where: { applicationId, id },
      include: templateInclude,
    });
    return row ? mapTemplate(row) : null;
  }

  async createJournalTemplate(
    applicationId: string,
    input: CreateJournalTemplateInput,
  ): Promise<ContabilidadJournalTemplateDto> {
    const row = await this.prisma.contabilidadJournalTemplate.create({
      data: {
        applicationId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        isActive: input.isActive ?? true,
        lines: {
          create: input.lines.map((line) => ({
            lineNumber: line.lineNumber,
            accountId: line.accountId,
            defaultDebit: roundPenAmount(Number(line.defaultDebit ?? 0)),
            defaultCredit: roundPenAmount(Number(line.defaultCredit ?? 0)),
            costCenterId: line.costCenterId ?? null,
            description: line.description?.trim() || null,
          })),
        },
      },
      include: templateInclude,
    });
    return mapTemplate(row);
  }

  async updateJournalTemplate(
    applicationId: string,
    id: string,
    input: UpdateJournalTemplateInput,
  ): Promise<ContabilidadJournalTemplateDto> {
    const existing = await this.prisma.contabilidadJournalTemplate.findFirst({
      where: { applicationId, id },
    });
    if (!existing) throw new Error('Plantilla no encontrada');

    if (input.lines) {
      await this.prisma.contabilidadJournalTemplateLine.deleteMany({
        where: { templateId: id },
      });
    }

    const row = await this.prisma.contabilidadJournalTemplate.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.lines
          ? {
              lines: {
                create: input.lines.map((line) => ({
                  lineNumber: line.lineNumber,
                  accountId: line.accountId,
                  defaultDebit: roundPenAmount(Number(line.defaultDebit ?? 0)),
                  defaultCredit: roundPenAmount(
                    Number(line.defaultCredit ?? 0),
                  ),
                  costCenterId: line.costCenterId ?? null,
                  description: line.description?.trim() || null,
                })),
              },
            }
          : {}),
      },
      include: templateInclude,
    });
    return mapTemplate(row);
  }

  async deleteJournalTemplate(
    applicationId: string,
    id: string,
  ): Promise<void> {
    const existing = await this.prisma.contabilidadJournalTemplate.findFirst({
      where: { applicationId, id },
    });
    if (!existing) throw new Error('Plantilla no encontrada');
    await this.prisma.contabilidadJournalTemplate.delete({ where: { id } });
  }

  async applyJournalTemplate(
    applicationId: string,
    templateId: string,
  ): Promise<ApplyJournalTemplateResultDto> {
    const template = await this.findJournalTemplateById(
      applicationId,
      templateId,
    );
    if (!template?.isActive)
      throw new Error('Plantilla no encontrada o inactiva');

    return {
      templateId: template.id,
      templateName: template.name,
      description: template.description ?? template.name,
      lines: template.lines.map((line) => ({
        lineNumber: line.lineNumber,
        accountId: line.accountId,
        accountCode: line.accountCode,
        accountName: line.accountName,
        debit: line.defaultDebit,
        credit: line.defaultCredit,
        costCenterId: line.costCenterId,
        description: line.description,
      })),
    };
  }

  async generateInventorySnapshot(
    applicationId: string,
    periodId: string,
  ): Promise<ContabilidadInventorySnapshotDto[]> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
    });
    if (!period) throw new Error('Periodo no encontrado');

    const periodIds = await this.prisma.contabilidadPeriod.findMany({
      where: {
        applicationId,
        OR: [
          { year: { lt: period.year } },
          { year: period.year, month: { lte: period.month } },
        ],
      },
      select: { id: true },
    });

    const grouped = await this.prisma.contabilidadJournalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        journalEntry: {
          applicationId,
          periodId: { in: periodIds.map((p) => p.id) },
          status: CONTABILIDAD_JOURNAL_STATUS.POSTED,
        },
      },
      _sum: { debit: true, credit: true },
    });

    const accountIds = grouped.map((g) => g.accountId);
    const accounts = accountIds.length
      ? await this.prisma.contabilidadAccount.findMany({
          where: {
            applicationId,
            id: { in: accountIds },
            accountType: {
              in: [
                CONTABILIDAD_ACCOUNT_TYPES.ASSET,
                CONTABILIDAD_ACCOUNT_TYPES.LIABILITY,
                CONTABILIDAD_ACCOUNT_TYPES.EQUITY,
              ],
            },
            isMovement: true,
          },
        })
      : [];
    const accountMap = new Map(accounts.map((a) => [a.id, a]));

    await this.prisma.contabilidadInventoryBalanceSnapshot.deleteMany({
      where: { applicationId, periodId },
    });

    const created: ContabilidadInventorySnapshotDto[] = [];
    for (const g of grouped) {
      const acc = accountMap.get(g.accountId);
      if (!acc) continue;
      const balance = accountBalanceFromTotals(
        acc.accountType,
        Number(g._sum.debit ?? 0),
        Number(g._sum.credit ?? 0),
      );
      if (Math.abs(balance) < 0.005) continue;

      const row = await this.prisma.contabilidadInventoryBalanceSnapshot.create(
        {
          data: {
            applicationId,
            periodId,
            accountId: acc.id,
            accountCode: acc.code,
            accountName: acc.name,
            balance: roundPenAmount(balance),
          },
        },
      );
      created.push({
        id: row.id,
        periodId: row.periodId,
        accountId: row.accountId,
        accountCode: row.accountCode,
        accountName: row.accountName,
        balance: formatPenAmount(Number(row.balance)),
        createdAt: row.createdAt.toISOString(),
      });
    }

    created.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
    return created;
  }

  async listInventorySnapshots(
    applicationId: string,
    periodId: string,
  ): Promise<ContabilidadInventorySnapshotDto[]> {
    const rows =
      await this.prisma.contabilidadInventoryBalanceSnapshot.findMany({
        where: { applicationId, periodId },
        orderBy: [{ accountCode: 'asc' }],
      });
    return rows.map((row) => ({
      id: row.id,
      periodId: row.periodId,
      accountId: row.accountId,
      accountCode: row.accountCode,
      accountName: row.accountName,
      balance: formatPenAmount(Number(row.balance)),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listElectronicDocumentLogs(
    applicationId: string,
    filters: ListElectronicDocumentLogsFilters,
  ): Promise<ContabilidadElectronicDocumentLogDto[]> {
    const q = filters.search?.trim();
    const rows = await this.prisma.contabilidadElectronicDocumentLog.findMany({
      where: {
        applicationId,
        ...(filters.periodId ? { periodId: filters.periodId } : {}),
        ...(filters.documentKind ? { documentKind: filters.documentKind } : {}),
        ...(filters.sourceType ? { sourceType: filters.sourceType } : {}),
        ...(filters.sourceId ? { sourceId: filters.sourceId } : {}),
        ...(q
          ? {
              OR: [
                { documentRef: { contains: q, mode: 'insensitive' } },
                { notes: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
    });

    const issueDates = await this.sourceIssueDates(rows);
    return rows.map((row) =>
      mapElectronicLog(
        row,
        row.sourceId ? (issueDates.get(row.sourceId) ?? null) : null,
      ),
    );
  }

  /** Fecha de emisión de los comprobantes de origen (facturas y notas). */
  private async sourceIssueDates(
    rows: { sourceType: string | null; sourceId: string | null }[],
  ): Promise<Map<string, string>> {
    const ids = (type: string) => [
      ...new Set(
        rows
          .filter((r) => r.sourceType === type && r.sourceId)
          .map((r) => r.sourceId!),
      ),
    ];
    const invoiceIds = ids(CONTABILIDAD_CPE_SOURCE_TYPE.SALES_INVOICE);
    const creditIds = ids(CONTABILIDAD_CPE_SOURCE_TYPE.SALES_CREDIT_NOTE);
    const debitIds = ids(CONTABILIDAD_CPE_SOURCE_TYPE.SALES_DEBIT_NOTE);
    const select = { id: true, issueDate: true } as const;
    const [invoices, credits, debits] = await Promise.all([
      invoiceIds.length
        ? this.prisma.contabilidadSalesInvoice.findMany({
            where: { id: { in: invoiceIds } },
            select,
          })
        : Promise.resolve([]),
      creditIds.length
        ? this.prisma.contabilidadSalesCreditNote.findMany({
            where: { id: { in: creditIds } },
            select,
          })
        : Promise.resolve([]),
      debitIds.length
        ? this.prisma.contabilidadSalesDebitNote.findMany({
            where: { id: { in: debitIds } },
            select,
          })
        : Promise.resolve([]),
    ]);
    return new Map(
      [...invoices, ...credits, ...debits].map((r) => [
        r.id,
        toIsoDate(r.issueDate),
      ]),
    );
  }

  async createElectronicDocumentLog(
    applicationId: string,
    input: CreateElectronicDocumentLogInput,
  ): Promise<ContabilidadElectronicDocumentLogDto> {
    const row = await this.prisma.contabilidadElectronicDocumentLog.create({
      data: {
        applicationId,
        periodId: input.periodId ?? null,
        documentKind: input.documentKind.trim(),
        documentRef: input.documentRef.trim(),
        sunatStatus: input.sunatStatus?.trim() || 'REGISTERED',
        xmlHash: input.xmlHash?.trim() || null,
        cdrReference: input.cdrReference?.trim() || null,
        notes: input.notes?.trim() || null,
      },
    });

    return mapElectronicLog(row, null);
  }

  async getIncomeTaxSummary(
    applicationId: string,
    periodId: string,
  ): Promise<IncomeTaxSummaryDto> {
    const detail = await this.getIncomeTaxDetail(applicationId, periodId);
    return {
      periodId: detail.periodId,
      year: detail.year,
      month: detail.month,
      totalIncome: detail.totalIncome,
      totalExpenses: detail.totalExpenses,
      netIncomeBeforeTax: detail.netIncomeBeforeTax,
      rentaAccountBalance: detail.rentaAccountBalance,
      estimatedTaxProvision: detail.estimatedTaxProvision,
    };
  }

  /**
   * Renta por régimen (RG 29.5%; RMT 10% hasta 15 UIT y 29.5% el exceso; RER
   * cuota mensual 1.5% sin anual) con pagos a cuenta calculados por mes.
   * Las retenciones de renta PRACTICADAS (4ta categoría) se muestran aparte y
   * no reducen el impuesto propio; solo las SUFRIDAS son crédito.
   */
  async getIncomeTaxDetail(
    applicationId: string,
    periodId: string,
  ): Promise<IncomeTaxDetailDto> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
    });
    if (!period) throw new Error('Periodo no encontrado');

    const [company, settings, tables, stored] = await Promise.all([
      this.prisma.contabilidadCompanyProfile.findFirst({
        where: { applicationId },
      }),
      this.prisma.contabilidadAppSettings.findUnique({
        where: { applicationId },
        select: {
          taxRegime: true,
          igvRateMode: true,
          igvPercent: true,
          incomeTaxCoefficient: true,
        },
      }),
      this.taxParameters.loadTables(),
      this.prisma.contabilidadIncomeTaxPeriodSummary.findUnique({
        where: { applicationId_periodId: { applicationId, periodId } },
      }),
    ]);

    const params = taxParamsAt(
      tables,
      periodReferenceDate(period.year, period.month),
      {
        taxRegime: settings?.taxRegime,
        igvRateMode: settings?.igvRateMode,
        customIgvPercent: settings ? Number(settings.igvPercent) : null,
      },
    );
    const regime = normalizeTaxRegime(settings?.taxRegime);
    const coefficient =
      settings?.incomeTaxCoefficient !== null &&
      settings?.incomeTaxCoefficient !== undefined
        ? Number(settings.incomeTaxCoefficient)
        : null;
    const generalRate = params.regime.annualRatePercent ?? 0;

    const adjustments = this.mapStoredAdjustments(stored);
    const rentaAccountBalance = await this.getRentaAccountBalance(
      applicationId,
      period,
    );

    const yearPeriods = await this.prisma.contabilidadPeriod.findMany({
      where: {
        applicationId,
        legalEntityId: period.legalEntityId,
        year: period.year,
        month: { lte: period.month },
      },
      orderBy: { month: 'asc' },
    });
    const yearPeriodIds = yearPeriods.map((p) => p.id);

    const storedByPeriod =
      await this.prisma.contabilidadIncomeTaxPeriodSummary.findMany({
        where: { applicationId, periodId: { in: yearPeriodIds } },
      });
    const storedMap = new Map(storedByPeriod.map((row) => [row.periodId, row]));

    let ytdNetIncome = 0;
    let ytdTaxableBase = 0;
    let ytdNetRevenue = 0;
    let ytdAdjustmentsNet = 0;
    let computedAdvancesYtd = 0;
    const advanceMonths: { computed: number; registered: number | null }[] = [];
    let accumulatedNet = 0;
    let current: {
      totalIncome: number;
      totalExpenses: number;
      netIncome: number;
      taxableBase: number;
      advance: ReturnType<typeof computeMonthlyAdvancePayment>;
    } | null = null;
    const monthlyTrend: IncomeTaxDetailDto['monthlyTrend'] = [];

    for (const p of yearPeriods) {
      const er = await this.financial.getIncomeStatement(applicationId, p.id);
      const pNet = Number(er.netIncome);
      const pRevenue = Number(er.income.total);
      const pStored = storedMap.get(p.id) ?? null;
      const pAdj = this.mapStoredAdjustments(pStored);
      const pTaxable = computeTaxableBase(pNet, pAdj);
      ytdAdjustmentsNet += computeAdjustmentsNet(pAdj);
      ytdNetIncome += pNet;
      ytdTaxableBase += pTaxable;
      ytdNetRevenue += pRevenue;
      accumulatedNet += pNet;
      const advance = computeMonthlyAdvancePayment({
        regime,
        monthlyNetRevenue: pRevenue,
        ytdNetRevenue,
        uit: params.uit,
        coefficient,
        params: params.regime,
      });
      computedAdvancesYtd += advance.amount;
      const registeredAdvance = pStored
        ? Number(pStored.advancePaymentAmount)
        : null;
      advanceMonths.push({
        computed: advance.amount,
        registered: registeredAdvance,
      });
      const applied = resolveAppliedAdvancePayments([
        { computed: advance.amount, registered: registeredAdvance },
      ]).months[0];
      // Estimación mensual referencial con la tasa general (o RER: cuota).
      const pTax =
        regime === 'RER'
          ? advance.amount
          : computeEstimatedIncomeTax(pTaxable, generalRate);
      monthlyTrend.push({
        periodId: p.id,
        year: p.year,
        month: p.month,
        label: `${p.year}-${String(p.month).padStart(2, '0')}`,
        netIncome: formatPenAmount(pNet),
        estimatedTax: formatPenAmount(pTax),
        accumulatedNetIncome: formatPenAmount(accumulatedNet),
        netRevenue: formatPenAmount(pRevenue),
        advancePayment: formatPenAmount(advance.amount),
        advanceRatePercent: advance.ratePercent.toFixed(2),
        advanceMethod: advance.method,
        appliedAdvancePayment: formatPenAmount(applied.amount),
        appliedAdvanceSource: applied.source,
      });
      if (p.id === periodId) {
        current = {
          totalIncome: pRevenue,
          totalExpenses: Number(er.expenses.total),
          netIncome: pNet,
          taxableBase: pTaxable,
          advance,
        };
      }
    }
    if (!current) {
      const er = await this.financial.getIncomeStatement(
        applicationId,
        periodId,
      );
      const net = Number(er.netIncome);
      current = {
        totalIncome: Number(er.income.total),
        totalExpenses: Number(er.expenses.total),
        netIncome: net,
        taxableBase: computeTaxableBase(net, adjustments),
        advance: computeMonthlyAdvancePayment({
          regime,
          monthlyNetRevenue: Number(er.income.total),
          ytdNetRevenue: Number(er.income.total),
          uit: params.uit,
          coefficient,
          params: params.regime,
        }),
      };
    }

    const annual = computeAnnualIncomeTax(
      regime,
      ytdTaxableBase,
      params.uit,
      params.regime,
    );
    const ytdEstimatedTax =
      regime === 'RER' ? roundPenAmount(computedAdvancesYtd) : annual.tax;
    const periodTax =
      regime === 'RER'
        ? current.advance.amount
        : computeEstimatedIncomeTax(current.taxableBase, generalRate);

    const renta4taWhere = {
      applicationId,
      retentionType: CONTABILIDAD_RETENTION_TYPE.RENTA,
      status: 'ACTIVE',
    };
    const [retentionsPeriodRows, practicedYtdAgg, sufferedYtdAgg] =
      await Promise.all([
        this.prisma.contabilidadRetention.findMany({
          where: {
            ...renta4taWhere,
            periodId,
            direction: CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED,
          },
          orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
        }),
        this.prisma.contabilidadRetention.aggregate({
          where: {
            ...renta4taWhere,
            periodId: { in: yearPeriodIds },
            direction: CONTABILIDAD_WITHHOLDING_DIRECTION.PRACTICED,
          },
          _sum: { amount: true },
        }),
        this.prisma.contabilidadRetention.aggregate({
          where: {
            ...renta4taWhere,
            periodId: { in: yearPeriodIds },
            direction: CONTABILIDAD_WITHHOLDING_DIRECTION.SUFFERED,
          },
          _sum: { amount: true },
        }),
      ]);

    const retentionsPeriodTotal = retentionsPeriodRows.reduce(
      (sum, row) => sum + Number(row.amount),
      0,
    );
    const practicedYtd = Number(practicedYtdAgg._sum.amount ?? 0);
    const sufferedYtd = Number(sufferedYtdAgg._sum.amount ?? 0);
    // Pagos a cuenta (regla única, mes a mes): el pagado registrado si existe;
    // si no, el calculado. Ver resolveAppliedAdvancePayments.
    const appliedAdvances = resolveAppliedAdvancePayments(advanceMonths);
    const advancePaymentsYtd = appliedAdvances.total;
    const netTaxBalanceYtd =
      regime === 'RER'
        ? 0
        : computeNetTaxBalance(
            ytdEstimatedTax,
            sufferedYtd,
            advancePaymentsYtd,
          );

    return {
      periodId,
      year: period.year,
      month: period.month,
      ruc: company?.ruc ?? '',
      legalName: company?.legalName ?? '',
      incomeTaxRatePercent: (regime === 'RER'
        ? (params.regime.monthlyFinalRatePercent ?? 0)
        : generalRate
      ).toFixed(2),
      totalIncome: formatPenAmount(current.totalIncome),
      totalExpenses: formatPenAmount(current.totalExpenses),
      netIncomeBeforeTax: formatPenAmount(current.netIncome),
      taxableBase: formatPenAmount(current.taxableBase),
      estimatedTaxProvision: formatPenAmount(periodTax),
      ytdNetIncome: formatPenAmount(ytdNetIncome),
      ytdTaxableBase: formatPenAmount(ytdTaxableBase),
      ytdAdjustmentsNet: formatPenAmount(ytdAdjustmentsNet),
      ytdEstimatedTax: formatPenAmount(ytdEstimatedTax),
      rentaAccountBalance: formatPenAmount(rentaAccountBalance),
      adjustments: {
        deductibleAdjustments: formatPenAmount(
          adjustments.deductibleAdjustments,
        ),
        nonDeductibleAdjustments: formatPenAmount(
          adjustments.nonDeductibleAdjustments,
        ),
        otherIncomeAdjustments: formatPenAmount(
          adjustments.otherIncomeAdjustments,
        ),
        otherExpenseAdjustments: formatPenAmount(
          adjustments.otherExpenseAdjustments,
        ),
        advancePaymentAmount: formatPenAmount(
          Number(stored?.advancePaymentAmount ?? 0),
        ),
        notes: stored?.notes ?? null,
      },
      retentionsPeriod: retentionsPeriodRows.map((row) => ({
        id: row.id,
        issueDate: formatDateOnly(row.issueDate),
        counterpartyRuc: row.counterpartyRuc,
        counterpartyName: row.counterpartyName,
        documentRef:
          row.documentSeries && row.documentNumber
            ? `${row.documentSeries}-${row.documentNumber}`
            : null,
        taxableBase: formatPenAmount(Number(row.taxableBase)),
        ratePercent: Number(row.ratePercent).toFixed(2),
        amount: formatPenAmount(Number(row.amount)),
      })),
      retentionsPeriodTotal: formatPenAmount(retentionsPeriodTotal),
      retentionsYtdTotal: formatPenAmount(practicedYtd),
      sufferedRetentionsYtdTotal: formatPenAmount(sufferedYtd),
      advancePaymentsYtd: formatPenAmount(advancePaymentsYtd),
      registeredAdvanceMonths: appliedAdvances.registeredMonths,
      netTaxBalanceYtd: formatPenAmount(netTaxBalanceYtd),
      monthlyTrend,
      taxRegime: regime,
      taxRegimeLabel:
        CONTABILIDAD_TAX_REGIMES.find((r) => r.code === regime)?.label ??
        regime,
      uit: formatPenAmount(params.uit),
      uitYear: params.uitYear,
      uitIsProvisional: params.uitIsProvisional,
      hasAnnualReturn: annual.hasAnnualReturn,
      ytdTaxBrackets: annual.brackets.map((b) => ({
        label: b.label,
        base: formatPenAmount(b.base),
        ratePercent: b.ratePercent.toFixed(2),
        tax: formatPenAmount(b.tax),
      })),
      advancePayment: {
        method: current.advance.method,
        methodLabel:
          CONTABILIDAD_ADVANCE_METHOD_LABELS[current.advance.method] ??
          current.advance.method,
        ratePercent: current.advance.ratePercent.toFixed(2),
        base: formatPenAmount(current.advance.base),
        amount: formatPenAmount(current.advance.amount),
        coefficient:
          current.advance.method === CONTABILIDAD_ADVANCE_METHOD.COEFFICIENT &&
          coefficient !== null
            ? coefficient.toFixed(4)
            : null,
      },
      computedAdvancePaymentsYtd: formatPenAmount(computedAdvancesYtd),
      ytdNetRevenue: formatPenAmount(ytdNetRevenue),
    };
  }

  async upsertIncomeTaxPeriodSummary(
    applicationId: string,
    periodId: string,
    input: UpsertIncomeTaxPeriodInput,
  ): Promise<IncomeTaxDetailDto> {
    const period = await this.prisma.contabilidadPeriod.findFirst({
      where: { applicationId, id: periodId },
    });
    if (!period) throw new Error('Periodo no encontrado');

    await this.prisma.contabilidadIncomeTaxPeriodSummary.upsert({
      where: { applicationId_periodId: { applicationId, periodId } },
      create: {
        applicationId,
        periodId,
        deductibleAdjustments: parsePenAmount(input.deductibleAdjustments ?? 0),
        nonDeductibleAdjustments: parsePenAmount(
          input.nonDeductibleAdjustments ?? 0,
        ),
        otherIncomeAdjustments: parsePenAmount(
          input.otherIncomeAdjustments ?? 0,
        ),
        otherExpenseAdjustments: parsePenAmount(
          input.otherExpenseAdjustments ?? 0,
        ),
        advancePaymentAmount: parsePenAmount(input.advancePaymentAmount ?? 0),
        notes: input.notes?.trim() || null,
      },
      update: {
        deductibleAdjustments: parsePenAmount(input.deductibleAdjustments ?? 0),
        nonDeductibleAdjustments: parsePenAmount(
          input.nonDeductibleAdjustments ?? 0,
        ),
        otherIncomeAdjustments: parsePenAmount(
          input.otherIncomeAdjustments ?? 0,
        ),
        otherExpenseAdjustments: parsePenAmount(
          input.otherExpenseAdjustments ?? 0,
        ),
        advancePaymentAmount: parsePenAmount(input.advancePaymentAmount ?? 0),
        notes: input.notes?.trim() || null,
      },
    });

    return this.getIncomeTaxDetail(applicationId, periodId);
  }

  async exportIncomeTaxDraft(
    applicationId: string,
    periodId: string,
  ): Promise<IncomeTaxExportDto> {
    const detail = await this.getIncomeTaxDetail(applicationId, periodId);
    return {
      periodId: detail.periodId,
      year: detail.year,
      month: detail.month,
      ruc: detail.ruc,
      legalName: detail.legalName,
      generatedAt: new Date().toISOString(),
      detail,
    };
  }

  private mapStoredAdjustments(
    stored: {
      deductibleAdjustments: { toString(): string } | number;
      nonDeductibleAdjustments: { toString(): string } | number;
      otherIncomeAdjustments: { toString(): string } | number;
      otherExpenseAdjustments: { toString(): string } | number;
    } | null,
  ) {
    return {
      deductibleAdjustments: stored ? Number(stored.deductibleAdjustments) : 0,
      nonDeductibleAdjustments: stored
        ? Number(stored.nonDeductibleAdjustments)
        : 0,
      otherIncomeAdjustments: stored
        ? Number(stored.otherIncomeAdjustments)
        : 0,
      otherExpenseAdjustments: stored
        ? Number(stored.otherExpenseAdjustments)
        : 0,
    };
  }

  private async getRentaAccountBalance(
    applicationId: string,
    period: { year: number; month: number },
  ): Promise<number> {
    const periodIds = await this.prisma.contabilidadPeriod.findMany({
      where: {
        applicationId,
        OR: [
          { year: { lt: period.year } },
          { year: period.year, month: { lte: period.month } },
        ],
      },
      select: { id: true },
    });

    const rentaAgg = await this.prisma.contabilidadJournalEntryLine.aggregate({
      where: {
        journalEntry: {
          applicationId,
          periodId: { in: periodIds.map((p) => p.id) },
          // POSTED + REVERSED: el original revertido y su espejo se compensan.
          status: { in: [...CONTABILIDAD_JOURNAL_EFFECTIVE_STATUSES] },
        },
        account: { code: CONTABILIDAD_RENTA_ACCOUNT_CODE },
      },
      _sum: { debit: true, credit: true },
    });

    return accountBalanceFromTotals(
      CONTABILIDAD_ACCOUNT_TYPES.LIABILITY,
      Number(rentaAgg._sum.debit ?? 0),
      Number(rentaAgg._sum.credit ?? 0),
    );
  }
}
