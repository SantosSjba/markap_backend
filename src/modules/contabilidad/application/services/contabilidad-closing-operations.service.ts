import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { CONTABILIDAD_PERIOD_STATUS } from '../../domain/constants/contabilidad-period.defaults';
import type {
  ClosePeriodResultDto,
  ContabilidadClosingRepository,
  ReopenPeriodResultDto,
} from '../../domain/repositories/contabilidad-closing.repository';
import { CONTABILIDAD_CLOSING_REPOSITORY } from '../../domain/repositories/contabilidad-closing.repository';
import type { ContabilidadFinancialRepository } from '../../domain/repositories/contabilidad-financial.repository';
import { CONTABILIDAD_FINANCIAL_REPOSITORY } from '../../domain/repositories/contabilidad-financial.repository';
import { ContabilidadContextService } from './contabilidad-context.service';

function toBadRequest(error: unknown, fallback: string): never {
  if (error instanceof BadRequestException) throw error;
  throw new BadRequestException(
    error instanceof Error && error.message ? error.message : fallback,
  );
}

/**
 * Cierre mensual (bloqueo con checklist, sin regularizar), cierre anual en
 * diciembre (destino, 80–89 → 89 → 59 y apertura), reapertura con motivo y
 * diferencia de cambio al cierre. Todas las operaciones se auditan dentro de
 * la misma transacción (ver ContabilidadClosingPrismaRepository).
 */
@Injectable()
export class ContabilidadClosingOperationsService {
  constructor(
    @Inject(CONTABILIDAD_CLOSING_REPOSITORY)
    private readonly closing: ContabilidadClosingRepository,
    @Inject(CONTABILIDAD_FINANCIAL_REPOSITORY)
    private readonly financial: ContabilidadFinancialRepository,
    private readonly context: ContabilidadContextService,
  ) {}

  private requirePeriodId(periodId: string): string {
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    return periodId.trim();
  }

  async getClosingPreview(
    applicationSlug: string | undefined,
    periodId: string,
  ) {
    const id = this.requirePeriodId(periodId);
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    try {
      const preview = await this.closing.getClosingPreview(applicationId, id);
      const [balanceSheet, incomeStatement] = await Promise.all([
        this.financial.getBalanceSheet(applicationId, id),
        this.financial.getIncomeStatement(applicationId, id),
      ]);
      return {
        ...preview,
        balanceSheetPreview: {
          totalAssets: balanceSheet.assets.total,
          totalLiabilities: balanceSheet.liabilities.total,
          totalEquity: balanceSheet.equity.total,
          isBalanced: balanceSheet.isBalanced,
        },
        incomeStatementPreview: { netIncome: incomeStatement.netIncome },
      };
    } catch (error) {
      toBadRequest(error, 'No se pudo obtener la vista previa de cierre.');
    }
  }

  async closePeriod(
    applicationSlug: string | undefined,
    periodId: string,
    options?: { revalueFx?: boolean; userId?: string | null },
  ): Promise<ClosePeriodResultDto> {
    const id = this.requirePeriodId(periodId);
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    try {
      return await this.closing.closePeriod(applicationId, id, {
        revalueFx: options?.revalueFx === true,
        userId: options?.userId ?? null,
      });
    } catch (error) {
      toBadRequest(error, 'No se pudo cerrar el periodo.');
    }
  }

  async reopenPeriod(
    applicationSlug: string | undefined,
    periodId: string,
    reason: string | undefined,
    userId?: string | null,
  ): Promise<ReopenPeriodResultDto> {
    const id = this.requirePeriodId(periodId);
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    try {
      return await this.closing.reopenPeriod(
        applicationId,
        id,
        reason ?? '',
        userId ?? null,
      );
    } catch (error) {
      toBadRequest(error, 'No se pudo reabrir el periodo.');
    }
  }

  /**
   * Camino antiguo `PATCH /contabilidad-periods/:id/status`: aplica las mismas
   * reglas que el cierre y la reapertura dedicados (no las evita).
   */
  async setStatus(
    applicationSlug: string | undefined,
    periodId: string,
    status: string,
    options: { reason?: string; userId?: string | null },
  ) {
    if (status === CONTABILIDAD_PERIOD_STATUS.CLOSED)
      return this.closePeriod(applicationSlug, periodId, {
        userId: options.userId,
      });
    if (status === CONTABILIDAD_PERIOD_STATUS.OPEN)
      return this.reopenPeriod(
        applicationSlug,
        periodId,
        options.reason,
        options.userId,
      );
    throw new BadRequestException('El estado debe ser «abierto» o «cerrado».');
  }

  async previewFxRevaluation(
    applicationSlug: string | undefined,
    periodId: string,
  ) {
    const id = this.requirePeriodId(periodId);
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    try {
      return await this.closing.previewFxRevaluation(applicationId, id);
    } catch (error) {
      toBadRequest(error, 'No se pudo calcular la diferencia de cambio.');
    }
  }

  async postFxRevaluation(
    applicationSlug: string | undefined,
    periodId: string,
    userId?: string | null,
  ) {
    const id = this.requirePeriodId(periodId);
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    try {
      return await this.closing.postFxRevaluation(
        applicationId,
        id,
        userId ?? null,
      );
    } catch (error) {
      toBadRequest(error, 'No se pudo registrar la diferencia de cambio.');
    }
  }
}
