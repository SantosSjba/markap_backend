import { Inject, Injectable, Optional } from '@nestjs/common';
import { todayDateOnlyLima } from '../../../../../shared/domain/utils/peru-date.util';
import { ARQUITECTURA_PROJECT_ACTIVE_STATUS_CODES } from '../../../domain/constants/arquitectura-project-stages.constants';
import { ARQUITECTURA_PROJECT_STATUS_CODES } from '../../../domain/constants/arquitectura-project-stages.constants';
import {
  ARQUITECTURA_PROJECT_REPOSITORY,
  type ArquitecturaProjectRepository,
  type ArquitecturaProjectStats,
  type ArquitecturaProjectStatus,
} from '../../../domain/repositories/arquitectura-project.repository';

/** Reloj inyectable para los tests (mes actual en Lima). */
export const ARQUITECTURA_PROJECT_STATS_CLOCK = Symbol(
  'ArquitecturaProjectStatsClock',
);

const ACTIVE = new Set<string>(ARQUITECTURA_PROJECT_ACTIVE_STATUS_CODES);

/**
 * Indicadores del listado de proyectos: conteo por etapa, nuevos del mes y cartera activa
 * (presupuesto activo, o estimado si no hay hoja, de proyectos no finalizados ni cancelados) por moneda, sin mezclarlas.
 */
@Injectable()
export class GetArquitecturaProjectStatsUseCase {
  private readonly now: () => Date;

  constructor(
    @Inject(ARQUITECTURA_PROJECT_REPOSITORY)
    private readonly repo: ArquitecturaProjectRepository,
    @Optional()
    @Inject(ARQUITECTURA_PROJECT_STATS_CLOCK)
    now?: () => Date,
  ) {
    this.now = now ?? (() => new Date());
  }

  async execute(applicationSlug: string): Promise<ArquitecturaProjectStats> {
    const rows = await this.repo.findStatsRows(applicationSlug);
    const currentMonth = todayDateOnlyLima(this.now()).slice(0, 7);

    const byStatus = Object.fromEntries(
      ARQUITECTURA_PROJECT_STATUS_CODES.map((code) => [code, 0]),
    ) as Record<ArquitecturaProjectStatus, number>;
    const budgets = new Map<string, number>();
    let createdThisMonth = 0;

    for (const r of rows) {
      if (r.status in byStatus)
        byStatus[r.status as ArquitecturaProjectStatus]++;
      if (todayDateOnlyLima(r.createdAt).slice(0, 7) === currentMonth) {
        createdThisMonth++;
      }
      if (ACTIVE.has(r.status)) {
        // Presupuesto activo (hoja) si existe; si no, el estimado del proyecto.
        const hasBudget = r.budgetTotal != null;
        const amount = hasBudget ? r.budgetTotal : r.estimatedBudget;
        const currency = hasBudget
          ? (r.budgetCurrency ?? r.currency)
          : r.currency;
        if (amount != null) {
          budgets.set(currency, (budgets.get(currency) ?? 0) + amount);
        }
      }
    }

    return {
      total: rows.length,
      byStatus,
      createdThisMonth,
      activeBudgetByCurrency: [...budgets]
        .map(([currency, amount]) => ({ currency, amount }))
        .sort((a, b) => b.amount - a.amount),
    };
  }
}
