import { mapOperationError } from '../../../../shared/application/errors/map-operation-error';
import { PersistenceErrorPort } from '../../../../shared/application/ports/persistence-error.port';

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { todayDateOnlyLima } from '../../../../shared/domain/utils/peru-date.util';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import {
  CONTABILIDAD_INVENTORY_COST_METHOD_LABELS,
  CONTABILIDAD_INVENTORY_INBOUND_REASONS,
  CONTABILIDAD_INVENTORY_MOVEMENT_STATUS_LABELS,
  CONTABILIDAD_INVENTORY_MOVEMENT_TYPE_LABELS,
  CONTABILIDAD_INVENTORY_OFFSET_TYPE,
  CONTABILIDAD_INVENTORY_OFFSET_TYPE_LABELS,
  CONTABILIDAD_INVENTORY_OPERATION_TYPE_LABELS,
  CONTABILIDAD_INVENTORY_OUTBOUND_REASONS,
  CONTABILIDAD_INVENTORY_REASON_LABELS,
  CONTABILIDAD_INVENTORY_STOCK_TYPE_LABELS,
} from '../../domain/constants/contabilidad-inventory.defaults';
import { contabilidadPeriodLastDay } from '../../domain/constants/contabilidad-period.defaults';
import type {
  AnnulInventoryMovementInput,
  ContabilidadInventoryRepository,
  CreateInventoryItemInput,
  CreateInventoryMovementInput,
  ListInventoryItemsFilters,
  ListInventoryMovementsFilters,
  UpdateInventoryItemInput,
} from '../../domain/repositories/contabilidad-inventory.repository';
import { CONTABILIDAD_INVENTORY_REPOSITORY } from '../../domain/repositories/contabilidad-inventory.repository';
import type { ContabilidadLegalEntityRepository } from '../../domain/repositories/contabilidad-legal-entity.repository';
import { CONTABILIDAD_LEGAL_ENTITY_REPOSITORY } from '../../domain/repositories/contabilidad-legal-entity.repository';
import type { ContabilidadPeriodRepository } from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import { FinancialExportPort } from '../ports/financial-export.port';
import { ContabilidadContextService } from './contabilidad-context.service';
import { financialExportFileName } from './financial-export-filename';

const editableOffsetTypes = [
  CONTABILIDAD_INVENTORY_OFFSET_TYPE.VARIATION,
  CONTABILIDAD_INVENTORY_OFFSET_TYPE.PAYABLE,
];

@Injectable()
export class ContabilidadInventoryOperationsService {
  constructor(
    private readonly persistenceErrors: PersistenceErrorPort,
    private readonly exporter: FinancialExportPort,
    private readonly context: ContabilidadContextService,
    @Inject(CONTABILIDAD_INVENTORY_REPOSITORY)
    private readonly inventory: ContabilidadInventoryRepository,
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    @Inject(CONTABILIDAD_LEGAL_ENTITY_REPOSITORY)
    private readonly legalEntities: ContabilidadLegalEntityRepository,
  ) {}

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (
        e instanceof EntityNotFoundException ||
        e instanceof BadRequestException
      )
        throw e;
      return mapOperationError(e, this.persistenceErrors);
    }
  }

  /** Lectura sin efectos: entidad indicada o la entidad por defecto. */
  private async readLegalEntityId(
    applicationId: string,
    legalEntityId?: string,
  ): Promise<string> {
    if (legalEntityId?.trim()) {
      const entity = await this.legalEntities.findById(
        applicationId,
        legalEntityId.trim(),
      );
      if (!entity)
        throw new EntityNotFoundException(
          'ContabilidadLegalEntity',
          legalEntityId,
        );
      return entity.id;
    }
    const entity = await this.legalEntities.getDefault(applicationId);
    if (!entity)
      throw new BadRequestException(
        'No hay empresa (RUC) configurada para Contabilidad.',
      );
    return entity.id;
  }

  private async requirePeriod(applicationId: string, periodId: string) {
    const period = await this.periods.findPeriodById(applicationId, periodId);
    if (!period)
      throw new EntityNotFoundException('ContabilidadPeriod', periodId);
    return period;
  }

  getCatalog() {
    return {
      movementTypeLabels: CONTABILIDAD_INVENTORY_MOVEMENT_TYPE_LABELS,
      costMethodLabels: CONTABILIDAD_INVENTORY_COST_METHOD_LABELS,
      offsetTypeLabels: Object.fromEntries(
        editableOffsetTypes.map((k) => [
          k,
          CONTABILIDAD_INVENTORY_OFFSET_TYPE_LABELS[k],
        ]),
      ),
      reasonLabels: CONTABILIDAD_INVENTORY_REASON_LABELS,
      inboundReasons: CONTABILIDAD_INVENTORY_INBOUND_REASONS,
      outboundReasons: CONTABILIDAD_INVENTORY_OUTBOUND_REASONS,
      operationTypeLabels: CONTABILIDAD_INVENTORY_OPERATION_TYPE_LABELS,
      stockTypeLabels: CONTABILIDAD_INVENTORY_STOCK_TYPE_LABELS,
      statusLabels: CONTABILIDAD_INVENTORY_MOVEMENT_STATUS_LABELS,
    };
  }

  async listItems(
    applicationSlug: string | undefined,
    filters: ListInventoryItemsFilters,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    return this.run(() => this.inventory.listItems(applicationId, filters));
  }

  async getItem(applicationSlug: string | undefined, id: string) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    return this.run(async () => {
      const item = await this.inventory.getItem(applicationId, id);
      if (!item)
        throw new EntityNotFoundException('ContabilidadInventoryItem', id);
      return item;
    });
  }

  async createItem(
    applicationSlug: string | undefined,
    body: CreateInventoryItemInput,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    if (!body.code?.trim()) throw new BadRequestException('Código obligatorio');
    if (!body.description?.trim())
      throw new BadRequestException('Descripción obligatoria');
    if (!body.accountId)
      throw new BadRequestException('Cuenta de inventario obligatoria');
    const legalEntityId = await this.context.resolveLegalEntityId(
      applicationId,
      body.legalEntityId,
    );
    return this.run(() =>
      this.inventory.createItem(applicationId, { ...body, legalEntityId }),
    );
  }

  async updateItem(
    applicationSlug: string | undefined,
    id: string,
    body: UpdateInventoryItemInput,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    return this.run(() => this.inventory.updateItem(applicationId, id, body));
  }

  async listMovements(
    applicationSlug: string | undefined,
    filters: ListInventoryMovementsFilters,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    return this.run(() => this.inventory.listMovements(applicationId, filters));
  }

  async createMovement(
    applicationSlug: string | undefined,
    body: CreateInventoryMovementInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    if (!body.itemId) throw new BadRequestException('itemId obligatorio');
    if (!body.movementType)
      throw new BadRequestException('movementType obligatorio');
    if (!body.movementDate)
      throw new BadRequestException('movementDate obligatorio');
    return this.run(() =>
      this.inventory.createMovement(applicationId, body, userId),
    );
  }

  async annulMovement(
    applicationSlug: string | undefined,
    id: string,
    body: AnnulInventoryMovementInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    return this.run(() =>
      this.inventory.annulMovement(applicationId, id, body, userId),
    );
  }

  async getKardex(
    applicationSlug: string | undefined,
    itemId: string,
    params: { periodId?: string; dateFrom?: string; dateTo?: string } = {},
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    let { dateFrom, dateTo } = params;
    if (params.periodId?.trim()) {
      const period = await this.requirePeriod(
        applicationId,
        params.periodId.trim(),
      );
      dateFrom = `${period.year}-${String(period.month).padStart(2, '0')}-01`;
      dateTo = contabilidadPeriodLastDay(period.year, period.month);
    }
    return this.run(() =>
      this.inventory.getKardex(applicationId, itemId, { dateFrom, dateTo }),
    );
  }

  private async resolveValuedQuery(
    applicationId: string,
    params: { periodId?: string; legalEntityId?: string; asOf?: string },
  ) {
    if (params.periodId?.trim()) {
      const period = await this.requirePeriod(
        applicationId,
        params.periodId.trim(),
      );
      if (
        params.legalEntityId?.trim() &&
        params.legalEntityId.trim() !== period.legalEntityId
      ) {
        throw new BadRequestException(
          'El periodo seleccionado no pertenece a la empresa (RUC) elegida.',
        );
      }
      return {
        legalEntityId: period.legalEntityId,
        asOf: contabilidadPeriodLastDay(period.year, period.month),
        periodId: period.id,
      };
    }
    return {
      legalEntityId: await this.readLegalEntityId(
        applicationId,
        params.legalEntityId,
      ),
      asOf: params.asOf?.trim() || todayDateOnlyLima(),
      periodId: null,
    };
  }

  async getValuedBalance(
    applicationSlug: string | undefined,
    params: { periodId?: string; legalEntityId?: string; asOf?: string } = {},
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const q = await this.resolveValuedQuery(applicationId, params);
    return this.run(() =>
      this.inventory.getValuedBalance(
        applicationId,
        q.legalEntityId,
        q.asOf,
        q.periodId,
      ),
    );
  }

  async exportValuedBalance(
    applicationSlug: string | undefined,
    params: { periodId?: string; legalEntityId?: string; asOf?: string } = {},
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const data = await this.getValuedBalance(applicationSlug, params);
    return this.run(async () => ({
      buffer: await this.exporter.inventoryExcel('valued-balance', data, {
        ruc: data.ruc,
        legalName: data.legalName,
        periodLabel: data.label,
      }),
      fileName: financialExportFileName(
        'valued-balance',
        {
          ruc: data.ruc,
          scope: 'RANGE',
          dateFrom: data.asOf,
          dateTo: data.asOf,
        },
        'xlsx',
      ).replace(`${data.asOf}-a-${data.asOf}`, `al-${data.asOf}`),
    }));
  }

  async getFormat131(
    applicationSlug: string | undefined,
    periodId?: string,
    itemId?: string,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    if (!periodId?.trim())
      throw new BadRequestException('periodId es obligatorio.');
    return this.run(() =>
      this.inventory.getFormat131(
        applicationId,
        periodId.trim(),
        itemId?.trim() || null,
      ),
    );
  }

  async exportFormat131(
    applicationSlug: string | undefined,
    periodId?: string,
    itemId?: string,
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const data = await this.getFormat131(applicationSlug, periodId, itemId);
    return this.run(async () => ({
      buffer: await this.exporter.inventoryExcel('format-13-1', data, {
        ruc: data.ruc,
        legalName: data.legalName,
        periodLabel: data.periodLabel,
      }),
      fileName: financialExportFileName(
        'format-13-1',
        {
          ruc: data.ruc,
          scope: 'PERIOD',
          dateFrom: contabilidadPeriodLastDay(data.year, data.month),
          dateTo: contabilidadPeriodLastDay(data.year, data.month),
        },
        'xlsx',
      ),
    }));
  }
}
