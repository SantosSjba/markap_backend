import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../../shared/domain/exceptions/domain.exception';
import {
  CONTABILIDAD_AUDIT_ACTION,
  CONTABILIDAD_AUDIT_ENTITY_TYPE,
} from '../../domain/constants/contabilidad-audit.defaults';
import {
  CONTABILIDAD_DEFAULT_COST_CENTERS,
  CONTABILIDAD_MONTH_LABELS,
  CONTABILIDAD_PERIOD_STATUS_LABELS,
  CONTABILIDAD_PERIOD_YEAR_RANGE,
} from '../../domain/constants/contabilidad-period.defaults';
import type {
  ContabilidadPeriodRepository,
  CreateContabilidadCostCenterInput,
  UpdateContabilidadCostCenterInput,
} from '../../domain/repositories/contabilidad-period.repository';
import { CONTABILIDAD_PERIOD_REPOSITORY } from '../../domain/repositories/contabilidad-period.repository';
import { PeriodTransactionPort } from '../ports/period-transaction.port';
import { ContabilidadAuditOperationsService } from './contabilidad-audit-operations.service';
import { ContabilidadClosingOperationsService } from './contabilidad-closing-operations.service';
import { ContabilidadContextService } from './contabilidad-context.service';

const COST_CENTER_CODE = /^[A-Z0-9_-]{2,12}$/;

@Injectable()
export class ContabilidadPeriodOperationsService {
  constructor(
    @Inject(CONTABILIDAD_PERIOD_REPOSITORY)
    private readonly periods: ContabilidadPeriodRepository,
    private readonly context: ContabilidadContextService,
    private readonly audit: ContabilidadAuditOperationsService,
    private readonly closing: ContabilidadClosingOperationsService,
    private readonly transactions: PeriodTransactionPort,
  ) {}

  private validateYear(year: number) {
    if (
      !Number.isInteger(year) ||
      year < CONTABILIDAD_PERIOD_YEAR_RANGE.min ||
      year > CONTABILIDAD_PERIOD_YEAR_RANGE.max
    ) {
      throw new BadRequestException('Año no válido.');
    }
  }

  /**
   * Lista los periodos del año sin crear nada (los años se crean con
   * `POST contabilidad-periods/year` o la configuración inicial).
   */
  async listPeriods(
    applicationSlug: string | undefined,
    year?: number,
    legalEntityId?: string,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    const targetYear = year ?? new Date().getFullYear();
    this.validateYear(targetYear);

    const rows = await this.periods.listPeriods(
      applicationId,
      entityId,
      targetYear,
    );
    return {
      year: targetYear,
      legalEntityId: entityId,
      periods: rows,
      monthLabels: CONTABILIDAD_MONTH_LABELS,
      statusLabels: CONTABILIDAD_PERIOD_STATUS_LABELS,
    };
  }

  /** Crea (explícitamente) los 12 periodos de un año que falten. */
  async createYearPeriods(
    applicationSlug: string | undefined,
    year: number,
    legalEntityId?: string,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const entityId = await this.context.resolveLegalEntityId(
      applicationId,
      legalEntityId,
    );
    this.validateYear(year);
    const rows = await this.createYearPeriodsAudited(
      applicationId,
      entityId,
      year,
      userId ?? null,
    );
    return {
      year,
      legalEntityId: entityId,
      periods: rows,
      monthLabels: CONTABILIDAD_MONTH_LABELS,
      statusLabels: CONTABILIDAD_PERIOD_STATUS_LABELS,
    };
  }

  private createYearPeriodsAudited(
    applicationId: string,
    legalEntityId: string,
    year: number,
    userId: string | null,
  ) {
    return this.transactions.run(async () => {
      const before = await this.periods.listPeriods(
        applicationId,
        legalEntityId,
        year,
      );
      const rows = await this.periods.ensureYearPeriods(
        applicationId,
        legalEntityId,
        year,
      );
      const created = rows.length - before.length;
      if (created > 0) {
        await this.audit.log({
          applicationId,
          legalEntityId,
          entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.PERIOD,
          entityId: null,
          action: CONTABILIDAD_AUDIT_ACTION.PERIODS_CREATE_YEAR,
          userId,
          summary: `Periodos ${year} creados (${created})`,
          payload: { year, created },
        });
      }
      return rows;
    });
  }

  /**
   * Cambio de estado heredado: delega en el cierre y la reapertura dedicados
   * para aplicar el checklist, el orden y el motivo obligatorio.
   */
  async setPeriodStatus(
    applicationSlug: string | undefined,
    id: string,
    status: string,
    userId?: string | null,
    reason?: string,
  ) {
    return this.closing.setStatus(applicationSlug, id, status, {
      reason,
      userId: userId ?? null,
    });
  }

  async listCostCenters(applicationSlug: string | undefined, search?: string) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    return this.periods.listCostCenters(applicationId, search);
  }

  async createCostCenter(
    applicationSlug: string | undefined,
    body: CreateContabilidadCostCenterInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);

    if (!body.code?.trim() || !body.name?.trim()) {
      throw new BadRequestException('Código y nombre son obligatorios.');
    }

    const code = body.code.trim().toUpperCase();
    if (!COST_CENTER_CODE.test(code)) {
      throw new BadRequestException(
        'Código: 2-12 caracteres alfanuméricos, guion o guion bajo.',
      );
    }

    const duplicate = await this.periods.findCostCenterByCode(
      applicationId,
      code,
    );
    if (duplicate)
      throw new BadRequestException(`Ya existe el centro de costo ${code}.`);

    if (body.parentId) {
      const parent = await this.periods.findCostCenterById(
        applicationId,
        body.parentId,
      );
      if (!parent)
        throw new EntityNotFoundException(
          'ContabilidadCostCenter',
          body.parentId,
        );
    }

    return this.transactions.run(async () => {
      const created = await this.periods.createCostCenter(applicationId, {
        code,
        name: body.name.trim(),
        parentId: body.parentId ?? null,
      });
      await this.audit.log({
        applicationId,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.COST_CENTER,
        entityId: created.id,
        action: CONTABILIDAD_AUDIT_ACTION.COST_CENTER_CREATE,
        userId: userId ?? null,
        summary: `Centro de costo ${created.code} — ${created.name}`,
        payload: { code: created.code, name: created.name },
      });
      return created;
    });
  }

  /** Crea los centros de costo por defecto si la aplicación no tiene ninguno. */
  async createDefaultCostCenters(
    applicationSlug: string | undefined,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    return this.transactions.run(async () => {
      const existing = await this.periods.listCostCenters(applicationId);
      if (existing.length) return existing;
      await this.periods.ensureDefaultCostCenters(applicationId);
      await this.audit.log({
        applicationId,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.COST_CENTER,
        entityId: null,
        action: CONTABILIDAD_AUDIT_ACTION.COST_CENTER_CREATE,
        userId: userId ?? null,
        summary: 'Centros de costo por defecto creados',
        payload: {
          codes: CONTABILIDAD_DEFAULT_COST_CENTERS.map((c) => c.code),
        },
      });
      return this.periods.listCostCenters(applicationId);
    });
  }

  async updateCostCenter(
    applicationSlug: string | undefined,
    id: string,
    body: UpdateContabilidadCostCenterInput,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.periods.findCostCenterById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadCostCenter', id);

    if (body.code !== undefined) {
      const code = body.code.trim().toUpperCase();
      if (!COST_CENTER_CODE.test(code)) {
        throw new BadRequestException(
          'Código: 2-12 caracteres alfanuméricos, guion o guion bajo.',
        );
      }
      const duplicate = await this.periods.findCostCenterByCode(
        applicationId,
        code,
      );
      if (duplicate && duplicate.id !== id) {
        throw new BadRequestException(`Ya existe el centro de costo ${code}.`);
      }
      body = { ...body, code };
    }

    if (body.name !== undefined && !body.name.trim()) {
      throw new BadRequestException('El nombre no puede estar vacío.');
    }

    if (body.parentId !== undefined && body.parentId !== null) {
      if (body.parentId === id)
        throw new BadRequestException(
          'Un centro no puede ser padre de sí mismo.',
        );
      const parent = await this.periods.findCostCenterById(
        applicationId,
        body.parentId,
      );
      if (!parent)
        throw new EntityNotFoundException(
          'ContabilidadCostCenter',
          body.parentId,
        );
    }

    return this.transactions.run(async () => {
      const updated = await this.periods.updateCostCenter(applicationId, id, {
        ...body,
        name: body.name?.trim(),
      });
      await this.audit.log({
        applicationId,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.COST_CENTER,
        entityId: id,
        action: CONTABILIDAD_AUDIT_ACTION.COST_CENTER_UPDATE,
        userId: userId ?? null,
        summary: `Centro de costo ${updated.code} actualizado`,
        payload: { before: { ...existing }, after: { ...updated } },
      });
      return updated;
    });
  }

  async deactivateCostCenter(
    applicationSlug: string | undefined,
    id: string,
    userId?: string | null,
  ) {
    const applicationId =
      await this.context.resolveApplicationId(applicationSlug);
    const existing = await this.periods.findCostCenterById(applicationId, id);
    if (!existing)
      throw new EntityNotFoundException('ContabilidadCostCenter', id);

    if (await this.periods.hasCostCenterChildren(applicationId, id)) {
      throw new BadRequestException('Desactive primero los centros hijos.');
    }

    return this.transactions.run(async () => {
      const deactivated = await this.periods.deactivateCostCenter(
        applicationId,
        id,
      );
      await this.audit.log({
        applicationId,
        entityType: CONTABILIDAD_AUDIT_ENTITY_TYPE.COST_CENTER,
        entityId: id,
        action: CONTABILIDAD_AUDIT_ACTION.COST_CENTER_DEACTIVATE,
        userId: userId ?? null,
        summary: `Centro de costo ${deactivated.code} desactivado`,
        payload: { code: deactivated.code },
      });
      return deactivated;
    });
  }
}
