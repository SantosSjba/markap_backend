import { Inject, Injectable } from '@nestjs/common';
import {
  ARQUITECTURA_PROJECT_BUDGET_REPOSITORY,
  type BudgetRowFields,
  type BudgetRowPosition,
  type ArquitecturaProjectBudgetRepository,
  type UpdateBudgetHeaderPayload,
} from '../../../domain/repositories/arquitectura-project-budget.repository';

/**
 * Casos de uso del presupuesto tipo hoja. Toda mutación devuelve la hoja completa recalculada
 * (códigos, subtotales y totales), así el editor no repite reglas de cálculo.
 */

abstract class BudgetUseCase {
  constructor(
    @Inject(ARQUITECTURA_PROJECT_BUDGET_REPOSITORY)
    protected readonly repo: ArquitecturaProjectBudgetRepository,
  ) {}
}

@Injectable()
export class GetArquitecturaProjectBudgetUseCase extends BudgetUseCase {
  execute(projectId: string, applicationSlug = 'arquitectura') {
    return this.repo.getSheet(projectId, applicationSlug);
  }
}

@Injectable()
export class GetArquitecturaProjectSettlementUseCase extends BudgetUseCase {
  execute(projectId: string, applicationSlug = 'arquitectura') {
    return this.repo.getSettlement(projectId, applicationSlug);
  }
}

@Injectable()
export class UpdateArquitecturaBudgetHeaderUseCase extends BudgetUseCase {
  execute(
    projectId: string,
    payload: UpdateBudgetHeaderPayload,
    applicationSlug = 'arquitectura',
  ) {
    return this.repo.updateHeader(projectId, payload, applicationSlug);
  }
}

@Injectable()
export class CreateArquitecturaBudgetRowsUseCase extends BudgetUseCase {
  execute(
    projectId: string,
    position: BudgetRowPosition,
    rows: BudgetRowFields[],
    applicationSlug = 'arquitectura',
  ) {
    return this.repo.createRows(projectId, position, rows, applicationSlug);
  }
}

@Injectable()
export class UpdateArquitecturaBudgetRowUseCase extends BudgetUseCase {
  execute(
    projectId: string,
    rowId: string,
    payload: BudgetRowFields,
    applicationSlug = 'arquitectura',
  ) {
    return this.repo.updateRow(projectId, rowId, payload, applicationSlug);
  }
}

@Injectable()
export class MoveArquitecturaBudgetRowUseCase extends BudgetUseCase {
  execute(
    projectId: string,
    rowId: string,
    target: { parentId: string | null; index: number },
    applicationSlug = 'arquitectura',
  ) {
    return this.repo.moveRow(projectId, rowId, target, applicationSlug);
  }
}

@Injectable()
export class DeleteArquitecturaBudgetRowUseCase extends BudgetUseCase {
  execute(projectId: string, rowId: string, applicationSlug = 'arquitectura') {
    return this.repo.deleteRow(projectId, rowId, applicationSlug);
  }
}

@Injectable()
export class CreateArquitecturaBudgetSupplierPaymentUseCase extends BudgetUseCase {
  execute(
    projectId: string,
    rowId: string,
    payload: { amount: number; paidAt: Date; note?: string | null },
    applicationSlug = 'arquitectura',
  ) {
    return this.repo.addSupplierPayment(
      projectId,
      rowId,
      payload,
      applicationSlug,
    );
  }
}

@Injectable()
export class DeleteArquitecturaBudgetSupplierPaymentUseCase extends BudgetUseCase {
  execute(
    projectId: string,
    paymentId: string,
    applicationSlug = 'arquitectura',
  ) {
    return this.repo.deleteSupplierPayment(
      projectId,
      paymentId,
      applicationSlug,
    );
  }
}

@Injectable()
export class ActivateArquitecturaBudgetVersionUseCase extends BudgetUseCase {
  execute(
    projectId: string,
    budgetId: string,
    applicationSlug = 'arquitectura',
  ) {
    return this.repo.activateVersion(projectId, budgetId, applicationSlug);
  }
}
