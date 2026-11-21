import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ArquitecturaBudgetSpreadsheetPort } from '../../ports/arquitectura-budget-spreadsheet.port';
import {
  ARQUITECTURA_PROJECT_BUDGET_REPOSITORY,
  type ArquitecturaProjectBudgetRepository,
} from '../../../domain/repositories/arquitectura-project-budget.repository';

/**
 * Importa un Excel de presupuesto (formato Markap Spaces o PRIZE) al presupuesto activo.
 * `replace` borra las filas actuales; si no, las importadas se agregan al final.
 */
@Injectable()
export class ImportArquitecturaProjectBudgetFromExcelUseCase {
  constructor(
    private readonly spreadsheet: ArquitecturaBudgetSpreadsheetPort,
    @Inject(ARQUITECTURA_PROJECT_BUDGET_REPOSITORY)
    private readonly repo: ArquitecturaProjectBudgetRepository,
  ) {}

  async execute(
    projectId: string,
    file: { buffer: Buffer; originalname?: string },
    options: { replace?: boolean } = {},
    applicationSlug = 'arquitectura',
  ) {
    if (!file.buffer?.length)
      throw new BadRequestException('Archivo Excel vacío');
    const parsed = this.spreadsheet.parse(file.buffer);
    const result = await this.repo.importRows(
      projectId,
      parsed.budget,
      options.replace ?? false,
      applicationSlug,
    );
    return {
      ...result,
      import: {
        sheetName: parsed.sheetName,
        format: parsed.format,
        warnings: parsed.warnings,
        sourceFileName: file.originalname ?? null,
      },
    };
  }
}
