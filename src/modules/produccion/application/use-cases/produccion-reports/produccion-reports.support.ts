import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../../identity/domain/repositories/application.repository';
import { computeDocumentTotals } from '../../../domain/costing/document-totals.calculator';
import {
  PRODUCCION_ANALYTICS_REPOSITORY,
  type AnalyticsDocumentHeader,
  type AnalyticsReceivableOrderRow,
  type ProduccionAnalyticsRepository,
} from '../../../domain/repositories/produccion-analytics.repository';
import {
  PRODUCCION_CONFIG_REPOSITORY,
  type ProduccionAppSettingsDto,
  type ProduccionConfigRepository,
} from '../../../domain/repositories/produccion-config.repository';
import {
  defaultReportPeriod,
  isIsoDay,
  type ReportPeriod,
} from '../../../domain/reports/report-period';
import { netPaid } from '../../../domain/sales/order-rules';
import { limaTodayIso } from '../../../domain/sales/quotation-rules';
import { resolveWorkOrderStages } from '../produccion-work-orders/produccion-work-orders.support';

const SLUG = 'produccion';
/** Tope del periodo para mantener las consultas acotadas (~5 años). */
const MAX_PERIOD_DAYS = 1830;

export interface ProduccionReportsContext {
  applicationId: string;
  settings: ProduccionAppSettingsDto;
  todayIso: string;
}

export interface ReceivableSummary {
  row: AnalyticsReceivableOrderRow;
  total: number;
  paid: number;
  pending: number;
}

@Injectable()
export class ProduccionReportsSupport {
  constructor(
    @Inject(PRODUCCION_ANALYTICS_REPOSITORY)
    readonly analytics: ProduccionAnalyticsRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    readonly config: ProduccionConfigRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  /** Reloj inyectable para los specs. */
  now(): Date {
    return new Date();
  }

  async context(): Promise<ProduccionReportsContext> {
    const app = await this.applications.findBySlug(SLUG);
    if (!app?.id)
      throw new BadRequestException('Aplicación produccion no encontrada');
    await this.config.ensureDefaults(app.id);
    const settings = await this.config.getSettings(app.id);
    return {
      applicationId: app.id,
      settings,
      todayIso: limaTodayIso(this.now()),
    };
  }

  /** `from`/`to` en días Lima; por defecto los últimos 12 meses hasta hoy. */
  period(
    todayIso: string,
    from?: string,
    to?: string,
    fallback: ReportPeriod = defaultReportPeriod(todayIso),
  ): ReportPeriod {
    const f = from?.trim() || '';
    const t = to?.trim() || '';
    if (f && !isIsoDay(f))
      throw new BadRequestException(
        `La fecha «desde» (${f}) no es válida. Usa el formato AAAA-MM-DD.`,
      );
    if (t && !isIsoDay(t))
      throw new BadRequestException(
        `La fecha «hasta» (${t}) no es válida. Usa el formato AAAA-MM-DD.`,
      );
    const period = {
      from: f || (t && t < fallback.from ? t : fallback.from),
      to: t || (f && f > fallback.to ? f : fallback.to),
    };
    if (period.from > period.to)
      throw new BadRequestException(
        'La fecha «desde» no puede ser posterior a «hasta».',
      );
    const span =
      (Date.parse(`${period.to}T00:00:00Z`) -
        Date.parse(`${period.from}T00:00:00Z`)) /
      86_400_000;
    if (span > MAX_PERIOD_DAYS)
      throw new BadRequestException('El periodo no puede superar 5 años.');
    return period;
  }

  async stageLabels(applicationId: string): Promise<Map<string, string>> {
    const stages = await resolveWorkOrderStages(this.config, applicationId);
    return new Map(stages.map((s) => [s.stageKey, s.label]));
  }

  async stageOrder(
    applicationId: string,
  ): Promise<{ stageKey: string; label: string }[]> {
    return resolveWorkOrderStages(this.config, applicationId);
  }
}

/** Totales del documento (moneda del documento). */
export function documentTotals(
  doc: AnalyticsDocumentHeader & {
    lines: {
      quantity: number;
      unitPrice: number;
      discountPercent: number | null;
    }[];
  },
) {
  return computeDocumentTotals({
    lines: doc.lines,
    discountAmount: doc.discountAmount,
    igvEnabled: doc.igvEnabled,
    igvPercent: doc.igvPercent,
    depositPercent: 0,
  });
}

/** Total, cobrado (PAID, REFUND resta) y pendiente de cada pedido. */
export function summarizeReceivables(
  rows: AnalyticsReceivableOrderRow[],
): ReceivableSummary[] {
  return rows.map((row) => {
    const total = documentTotals(row).total;
    const paid = netPaid(row.payments);
    return { row, total, paid, pending: total - paid };
  });
}
