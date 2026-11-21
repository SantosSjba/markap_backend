import { Inject, Injectable } from '@nestjs/common';
import { ArquitecturaBudgetSpreadsheetPort } from '../../ports/arquitectura-budget-spreadsheet.port';
import {
  ARQUITECTURA_PROJECT_BUDGET_REPOSITORY,
  type ArquitecturaProjectBudgetRepository,
} from '../../../domain/repositories/arquitectura-project-budget.repository';

/** Excel del presupuesto activo (estructura de la hoja + totales). */
@Injectable()
export class ExportArquitecturaProjectBudgetExcelUseCase {
  constructor(
    private readonly spreadsheet: ArquitecturaBudgetSpreadsheetPort,
    @Inject(ARQUITECTURA_PROJECT_BUDGET_REPOSITORY)
    private readonly repo: ArquitecturaProjectBudgetRepository,
  ) {}

  async execute(projectId: string, applicationSlug = 'arquitectura') {
    const sheet = await this.repo.getSheet(projectId, applicationSlug);
    return {
      fileName: `Presupuesto ${sheet.project.code} v${sheet.budget.version}.xlsx`,
      buffer: await this.spreadsheet.build(sheet),
    };
  }
}
