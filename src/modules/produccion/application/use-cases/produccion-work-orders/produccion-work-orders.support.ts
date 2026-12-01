import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ApplicationRepository } from '../../../../identity/domain/repositories/application.repository';
import { APPLICATION_REPOSITORY } from '../../../../identity/domain/repositories/application.repository';
import type { CostBreakdown } from '../../../domain/costing/furniture-cost.calculator';
import { computeWorkOrderCost } from '../../../domain/costing/work-order-cost.calculator';
import {
  PRODUCCION_CONFIG_REPOSITORY,
  type ProduccionConfigRepository,
} from '../../../domain/repositories/produccion-config.repository';
import {
  PRODUCCION_FURNITURE_COSTING_REPOSITORY,
  type ProduccionFurnitureCostingRepository,
} from '../../../domain/repositories/produccion-furniture-costing.repository';
import {
  PRODUCCION_DEFAULT_STAGES,
  PRODUCCION_WORK_ORDER_REPOSITORY,
  type ProduccionWorkOrderConsumptionRecord,
  type ProduccionWorkOrderExpenseRecord,
  type ProduccionWorkOrderLaborLogRecord,
  type ProduccionWorkOrderMaterialLineRecord,
  type ProduccionWorkOrderRecord,
  type ProduccionWorkOrderRepository,
} from '../../../domain/repositories/produccion-work-order.repository';
import { round2, round4 } from '../../../domain/utils/round';
import {
  allocateConsumedToLines,
  hasNetConsumptions,
  isWorkOrderOverdue,
  WORK_ORDER_NOT_FOUND_MESSAGE,
} from '../../../domain/work-orders/work-order-rules';

export const SLUG = 'produccion';

export function assertProduccion(slug: string) {
  if (slug.trim() !== SLUG) {
    throw new BadRequestException(
      'Solo aplica para applicationSlug produccion',
    );
  }
}

export interface ProduccionWorkOrderCostSummary {
  baseCurrency: string;
  estimated: CostBreakdown;
  actual: CostBreakdown;
  deviation: CostBreakdown;
  /** Desviación total / estimado total × 100; null si el estimado es 0. */
  deviationPercent: number | null;
  counts: { consumptions: number; laborLogs: number; expenses: number };
}

export type ProduccionWorkOrderMaterialLineView =
  ProduccionWorkOrderMaterialLineRecord & {
    consumedQty: number;
    pendingQty: number;
    estTotal: number;
  };

export type ProduccionWorkOrderConsumptionView =
  ProduccionWorkOrderConsumptionRecord & {
    kind: 'CONSUMPTION' | 'RETURN';
    totalCost: number;
  };

export type ProduccionWorkOrderLaborLogView =
  ProduccionWorkOrderLaborLogRecord & {
    stageLabel: string | null;
    total: number;
  };

export type ProduccionWorkOrderExpenseView =
  ProduccionWorkOrderExpenseRecord & { amountBase: number };

export interface ProduccionWorkOrderDetail extends Omit<
  ProduccionWorkOrderRecord,
  'materialLines' | 'consumptions' | 'laborLogs' | 'expenses'
> {
  baseCurrency: string;
  currentStageLabel: string | null;
  isOverdue: boolean;
  hasConsumptions: boolean;
  materialLines: ProduccionWorkOrderMaterialLineView[];
  consumptions: ProduccionWorkOrderConsumptionView[];
  laborLogs: ProduccionWorkOrderLaborLogView[];
  expenses: ProduccionWorkOrderExpenseView[];
  costSummary: ProduccionWorkOrderCostSummary;
}

export function workOrderCostSummary(
  estimated: CostBreakdown,
  inputs: {
    consumptions: { quantity: number; unitCost: number }[];
    laborLogs: { hours: number; hourlyRate: number }[];
    expenses: { amount: number; exchangeRate: number | null }[];
  },
  baseCurrency: string,
): ProduccionWorkOrderCostSummary {
  const cost = computeWorkOrderCost({ estimated, ...inputs });
  return {
    baseCurrency,
    ...cost,
    deviationPercent:
      estimated.total > 0
        ? round2((cost.deviation.total / estimated.total) * 100)
        : null,
    counts: {
      consumptions: inputs.consumptions.length,
      laborLogs: inputs.laborLogs.length,
      expenses: inputs.expenses.length,
    },
  };
}

/** Etapas activas de configuración (o las por defecto). */
export async function resolveWorkOrderStages(
  config: Pick<
    ProduccionConfigRepository,
    'ensureDefaults' | 'listProductionStages'
  >,
  applicationId: string,
): Promise<{ stageKey: string; label: string; sortOrder: number }[]> {
  await config.ensureDefaults(applicationId);
  const rows = await config.listProductionStages(applicationId);
  const active = rows
    .filter((s) => s.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (active.length)
    return active.map((s) => ({
      stageKey: s.stageKey,
      label: s.label,
      sortOrder: s.sortOrder,
    }));
  return PRODUCCION_DEFAULT_STAGES.map((s) => ({ ...s }));
}

@Injectable()
export class ProduccionWorkOrdersSupport {
  constructor(
    @Inject(PRODUCCION_WORK_ORDER_REPOSITORY)
    readonly repo: ProduccionWorkOrderRepository,
    @Inject(PRODUCCION_CONFIG_REPOSITORY)
    readonly config: ProduccionConfigRepository,
    @Inject(PRODUCCION_FURNITURE_COSTING_REPOSITORY)
    readonly costing: ProduccionFurnitureCostingRepository,
    @Inject(APPLICATION_REPOSITORY)
    private readonly applications: ApplicationRepository,
  ) {}

  async appId(): Promise<string> {
    const app = await this.applications.findBySlug(SLUG);
    if (!app?.id)
      throw new BadRequestException('Aplicación produccion no encontrada');
    return app.id;
  }

  async baseCurrency(applicationId: string): Promise<string> {
    await this.config.ensureDefaults(applicationId);
    return (await this.config.getSettings(applicationId)).baseCurrency;
  }

  async getOrFail(
    id: string,
    applicationSlug: string = SLUG,
  ): Promise<ProduccionWorkOrderRecord> {
    assertProduccion(applicationSlug);
    const row = await this.repo.findRecord(id, applicationSlug);
    if (!row) throw new NotFoundException(WORK_ORDER_NOT_FOUND_MESSAGE);
    return row;
  }

  async detailById(id: string): Promise<ProduccionWorkOrderDetail> {
    return this.detail(await this.getOrFail(id));
  }

  async detail(
    r: ProduccionWorkOrderRecord,
  ): Promise<ProduccionWorkOrderDetail> {
    const baseCurrency = await this.baseCurrency(r.applicationId);
    const consumed = allocateConsumedToLines(r.materialLines, r.consumptions);
    const stageLabel = new Map(r.stages.map((s) => [s.id, s.label]));
    const current = r.stages.find((s) => s.stageKey === r.currentStageKey);
    return {
      ...r,
      baseCurrency,
      currentStageLabel: current?.label ?? null,
      isOverdue: isWorkOrderOverdue(r.status, r.dueAt, r.scheduledEnd),
      hasConsumptions: hasNetConsumptions(r.consumptions),
      materialLines: r.materialLines.map((l) => {
        const consumedQty = consumed.get(l.id) ?? 0;
        return {
          ...l,
          consumedQty,
          pendingQty: round4(Math.max(0, l.plannedQty - consumedQty)),
          estTotal: round2(l.plannedQty * l.estUnitCost),
        };
      }),
      consumptions: r.consumptions.map((c) => ({
        ...c,
        kind: c.quantity < 0 ? 'RETURN' : 'CONSUMPTION',
        totalCost: round2(c.quantity * c.unitCost),
      })),
      laborLogs: r.laborLogs.map((l) => ({
        ...l,
        stageLabel: l.stageId ? (stageLabel.get(l.stageId) ?? null) : null,
        total: round2(l.hours * l.hourlyRate),
      })),
      expenses: r.expenses.map((e) => ({
        ...e,
        amountBase: round2(e.amount * (e.exchangeRate ?? 1)),
      })),
      costSummary: workOrderCostSummary(r.estimated, r, baseCurrency),
    };
  }
}
