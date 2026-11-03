import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import {
  parseDateOnly,
  todayDateOnlyLima,
} from '../../../../shared/domain/utils/peru-date.util';
import type { ApplicationRepository } from '../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../identity/domain/repositories/application.repository';
import {
  VENTAS_REPORTS_GRANULARITY,
  type VentasReportsGranularity,
} from '../../domain/entities/ventas-reports.entity';
import {
  VENTAS_REPORTS_REPOSITORY,
  type VentasReportsRepository,
} from '../../domain/repositories/ventas-reports.repository';
import {
  VENTAS_COMPANY_COMMISSION_REPOSITORY,
  type VentasCompanyCommissionRepository,
} from '../../domain/repositories/ventas-company-commission.repository';
import { sumByCompanyAccount } from '../../../company-accounts/domain/company-account.catalog';

const VENTAS_SLUG = 'ventas';

function assertVentasSlug(slug: string | undefined | null): void {
  if (slug?.trim() !== VENTAS_SLUG) {
    throw new BadRequestException(
      'Estos reportes solo aplican a Ventas (applicationSlug=ventas).',
    );
  }
}

function isGranularity(v: string): v is VentasReportsGranularity {
  return (VENTAS_REPORTS_GRANULARITY as readonly string[]).includes(v);
}

function parseRange(
  startDate?: string,
  endDate?: string,
): { start: Date; end: Date } {
  let end: Date;
  if (endDate?.trim()) {
    try {
      end = parseDateOnly(endDate.trim());
    } catch {
      throw new BadRequestException('endDate inválida. Use YYYY-MM-DD.');
    }
    end.setUTCHours(23, 59, 59, 999);
  } else {
    end = new Date();
  }

  let start: Date;
  if (startDate?.trim()) {
    try {
      start = parseDateOnly(startDate.trim());
    } catch {
      throw new BadRequestException('startDate inválida. Use YYYY-MM-DD.');
    }
    start.setUTCHours(0, 0, 0, 0);
  } else {
    const endYmd = endDate?.trim() || todayDateOnlyLima();
    start = parseDateOnly(endYmd);
    start.setUTCDate(start.getUTCDate() - 89);
    start.setUTCHours(0, 0, 0, 0);
  }

  if (start.getTime() > end.getTime()) {
    throw new BadRequestException(
      'startDate no puede ser posterior a endDate.',
    );
  }

  return { start, end };
}

@Injectable()
export class VentasReportsOperationsService {
  constructor(
    @Inject(VENTAS_REPORTS_REPOSITORY)
    private readonly reports: VentasReportsRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applicationRepository: ApplicationRepository,
    @Inject(VENTAS_COMPANY_COMMISSION_REPOSITORY)
    private readonly companyCommissions: VentasCompanyCommissionRepository,
  ) {}

  private async resolveApplicationId(
    applicationSlug?: string,
  ): Promise<string> {
    assertVentasSlug(applicationSlug ?? VENTAS_SLUG);
    const app = await this.applicationRepository.findBySlug(VENTAS_SLUG);
    if (!app) throw new EntityNotFoundException('Application', VENTAS_SLUG);
    return app.id;
  }

  async salesByPeriod(
    applicationSlug: string | undefined,
    startDate?: string,
    endDate?: string,
    granularity?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const { start, end } = parseRange(startDate, endDate);
    const g: VentasReportsGranularity =
      granularity && isGranularity(granularity) ? granularity : 'month';
    return this.reports.getSalesByPeriod(
      { applicationId, startDate: start, endDate: end },
      g,
    );
  }

  async agentPerformance(
    applicationSlug: string | undefined,
    startDate?: string,
    endDate?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const { start, end } = parseRange(startDate, endDate);
    return this.reports.getAgentPerformance({
      applicationId,
      startDate: start,
      endDate: end,
    });
  }

  async conversion(
    applicationSlug: string | undefined,
    startDate?: string,
    endDate?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const { start, end } = parseRange(startDate, endDate);
    return this.reports.getConversion({
      applicationId,
      startDate: start,
      endDate: end,
    });
  }

  async financialFlow(
    applicationSlug: string | undefined,
    startDate?: string,
    endDate?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const { start, end } = parseRange(startDate, endDate);
    return this.reports.getFinancialFlow({
      applicationId,
      startDate: start,
      endDate: end,
    });
  }

  /**
   * Comisiones del periodo: lo que cobró la inmobiliaria (por fecha de cobro), lo que
   * queda por cobrar de las ventas cerradas en el periodo y lo pagado a asesores,
   * cada uno con la cuenta de la empresa donde ingresó o desde donde salió.
   */
  async commissions(
    applicationSlug: string | undefined,
    startDate?: string,
    endDate?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const { start, end } = parseRange(startDate, endDate);
    const all = {
      applicationId,
      page: 1,
      limit: 10_000,
      startDate: start,
      endDate: end,
    };
    const [collected, pending, payouts] = await Promise.all([
      this.companyCommissions.list({
        ...all,
        status: 'PAID',
        dateField: 'paidAt',
      }),
      this.companyCommissions.list({
        ...all,
        status: 'PENDING',
        dateField: 'closedAt',
      }),
      this.reports.getAgentCommissionPayouts({
        applicationId,
        startDate: start,
        endDate: end,
      }),
    ]);
    const byCurrency = (rows: { currency: string; amount: number }[]) => {
      const totals = new Map<
        string,
        { currency: string; count: number; amount: number }
      >();
      for (const r of rows) {
        const t = totals.get(r.currency) ?? {
          currency: r.currency,
          count: 0,
          amount: 0,
        };
        t.count += 1;
        t.amount = Math.round((t.amount + r.amount) * 100) / 100;
        totals.set(r.currency, t);
      }
      return [...totals.values()].sort((a, b) =>
        a.currency.localeCompare(b.currency),
      );
    };
    return {
      companyCollected: {
        totalsByCurrency: byCurrency(collected.items),
        byAccount: collected.paidByAccount,
        items: collected.items,
      },
      companyPending: {
        totalsByCurrency: byCurrency(pending.items),
        items: pending.items,
      },
      agentPayouts: {
        totalsByCurrency: byCurrency(payouts),
        byAccount: sumByCompanyAccount(payouts),
        items: payouts,
      },
    };
  }

  /** Resúmenes por moneda de la pantalla Reportes (granularidad: mes o año) */
  async summary(
    kind: 'sales' | 'agents' | 'conversion' | 'financial',
    applicationSlug: string | undefined,
    startDate?: string,
    endDate?: string,
    granularity?: string,
  ) {
    const applicationId = await this.resolveApplicationId(applicationSlug);
    const { start, end } = parseRange(startDate, endDate);
    const range = { applicationId, startDate: start, endDate: end };
    const g = granularity === 'year' ? 'year' : 'month';
    if (kind === 'sales') return this.reports.getSalesSummary(range, g);
    if (kind === 'agents') return this.reports.getAgentsSummary(range);
    if (kind === 'conversion')
      return this.reports.getConversionSummary(range, g);
    return this.reports.getFinancialSummary(range, g);
  }
}
