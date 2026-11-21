import { Inject, Injectable } from '@nestjs/common';
import {
  ARQUITECTURA_PROJECT_BUDGET_REPOSITORY,
  type ArquitecturaProjectBudgetRepository,
} from '../../../domain/repositories/arquitectura-project-budget.repository';

/** Lleva a «costo real» los costos de Ejecución cuyo concepto coincide con la descripción. */
@Injectable()
export class SyncArquitecturaProjectBudgetFromExecutionUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_BUDGET_REPOSITORY)
    private readonly repo: ArquitecturaProjectBudgetRepository,
  ) {}

  execute(projectId: string, applicationSlug = 'arquitectura') {
    return this.repo.syncActualCostsFromExecution(projectId, applicationSlug);
  }
}
