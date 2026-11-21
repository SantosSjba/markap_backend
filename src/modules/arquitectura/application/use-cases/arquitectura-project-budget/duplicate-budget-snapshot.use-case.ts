import { Inject, Injectable } from '@nestjs/common';
import {
  ARQUITECTURA_PROJECT_BUDGET_REPOSITORY,
  type ArquitecturaProjectBudgetRepository,
} from '../../../domain/repositories/arquitectura-project-budget.repository';

/** Copia el presupuesto activo (filas, costos reales y abonos) como nueva versión activa. */
@Injectable()
export class DuplicateArquitecturaProjectBudgetSnapshotUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_BUDGET_REPOSITORY)
    private readonly repo: ArquitecturaProjectBudgetRepository,
  ) {}

  execute(projectId: string, applicationSlug = 'arquitectura') {
    return this.repo.duplicateActive(projectId, applicationSlug);
  }
}
